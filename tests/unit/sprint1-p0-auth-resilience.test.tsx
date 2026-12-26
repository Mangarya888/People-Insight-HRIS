import * as React from 'react';
import { act, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AuthProvider } from '@/features/auth/AuthContext';
import { useAuth } from '@/features/auth/useAuth';
import type { SessionContext } from '@/types/domain';

type AuthChangeCallback = (event: string, session?: unknown) => void;

const mockRpc = vi.fn();
const mockGetSession = vi.fn();
const mockSignInWithPassword = vi.fn();
const mockSignOut = vi.fn();
let authListeners: AuthChangeCallback[] = [];

vi.mock('@/lib/supabase', () => { const mocked = {
  isSupabaseConfigured: true,
  supabase: {
    rpc: (...args: unknown[]) => mockRpc(...args),
    auth: {
      getSession: (...args: unknown[]) => mockGetSession(...args),
      signInWithPassword: (...args: unknown[]) => mockSignInWithPassword(...args),
      signOut: (...args: unknown[]) => mockSignOut(...args),
      onAuthStateChange: (cb: AuthChangeCallback) => {
        authListeners.push(cb);
        return {
          data: {
            subscription: {
              unsubscribe: () => {
                authListeners = authListeners.filter((fn) => fn !== cb);
              },
            },
          },
        };
      },
    },
  },
}; return { ...mocked, requireSupabaseClient: () => mocked.supabase }; });

const ACTIVE_CONTEXT: SessionContext = {
  user_id: 'user-admin-1',
  role: 'admin',
  employee_id: 'emp-admin-1',
  employee_code: 'PI-000',
  full_name: 'Admin Utama',
  employee_status: 'active',
  department_name: 'SDM',
};

function AuthProbe({ onReady }: { onReady?: (api: ReturnType<typeof useAuth>) => void }) {
  const auth = useAuth();
  React.useEffect(() => {
    onReady?.(auth);
  }, [auth, onReady]);

  return (
    <div>
      <span data-testid="auth-user">{auth.context?.full_name ?? 'SIGNED_OUT'}</span>
      <span data-testid="auth-loading">{auth.loading ? 'loading' : 'idle'}</span>
    </div>
  );
}

describe('Sprint 1 — [CODE-P0-4] Auth TOKEN_REFRESHED Network Resilience & Login Deduplication', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    authListeners = [];
    mockSignOut.mockResolvedValue({ error: null });
  });

  it('(a) does NOT call signOut() or clear active session when TOKEN_REFRESHED hits a transient network error', async () => {
    let sessionCallMode: 'ok' | 'network_error' = 'ok';

    mockGetSession.mockResolvedValue({
      data: { session: { access_token: 'tok-initial', user: { id: 'user-admin-1' } } },
      error: null,
    });

    mockRpc.mockImplementation(async (fnName: string) => {
      if (fnName === 'get_my_session_context') {
        if (sessionCallMode === 'network_error') {
          return {
            data: null,
            error: {
              message: 'TypeError: Failed to fetch',
              details: 'Network request failed',
              hint: '',
              code: '',
            },
          };
        }
        return { data: ACTIVE_CONTEXT, error: null };
      }
      if (fnName === 'get_my_permissions') {
        return { data: { permissions: [] }, error: null };
      }
      if (fnName === 'get_my_companies') {
        return { data: { companies: [], active_company_id: null }, error: null };
      }
      return { data: null, error: null };
    });

    render(
      <AuthProvider>
        <AuthProbe />
      </AuthProvider>,
    );

    await waitFor(() => {
      expect(screen.getByTestId('auth-user')).toHaveTextContent('Admin Utama');
    });

    // Simulate background TOKEN_REFRESHED encountering temporary network outage
    sessionCallMode = 'network_error';
    await act(async () => {
      for (const listener of authListeners) {
        listener('TOKEN_REFRESHED', { access_token: 'tok-refreshed' });
      }
      await new Promise((r) => setTimeout(r, 30));
    });

    expect(mockSignOut).not.toHaveBeenCalled();
    expect(screen.getByTestId('auth-user')).toHaveTextContent('Admin Utama');
  });

  it('(b) deduplicates concurrent loadSessionContext() calls so signIn() + SIGNED_IN invokes get_my_session_context exactly once', async () => {
    let activeSession: { access_token: string; user: { id: string } } | null = null;

    mockGetSession.mockImplementation(async () => ({
      data: { session: activeSession },
      error: null,
    }));

    mockRpc.mockImplementation(async (fnName: string) => {
      if (fnName === 'get_my_session_context') {
        await new Promise((r) => setTimeout(r, 20));
        return { data: ACTIVE_CONTEXT, error: null };
      }
      if (fnName === 'get_my_permissions') {
        return { data: { permissions: [] }, error: null };
      }
      if (fnName === 'get_my_companies') {
        return { data: { companies: [], active_company_id: null }, error: null };
      }
      return { data: null, error: null };
    });

    mockSignInWithPassword.mockImplementation(async () => {
      activeSession = { access_token: 'tok-login-1', user: { id: 'user-admin-1' } };
      for (const listener of authListeners) {
        listener('SIGNED_IN', activeSession);
      }
      return { data: { session: activeSession }, error: null };
    });

    let latestAuth: ReturnType<typeof useAuth> | null = null;
    render(
      <AuthProvider>
        <AuthProbe
          onReady={(api) => {
            latestAuth = api;
          }}
        />
      </AuthProvider>,
    );

    await waitFor(() => {
      expect(screen.getByTestId('auth-loading')).toHaveTextContent('idle');
    });

    expect(
      mockRpc.mock.calls.filter(([fn]) => fn === 'get_my_session_context').length,
    ).toBe(0);

    let loginRes: { ok: boolean; role?: string } | undefined;
    await act(async () => {
      loginRes = await latestAuth!.signIn('admin@peopleinsight.demo', 'Synthetic123!');
    });

    expect(loginRes?.ok).toBe(true);
    const contextRpcCalls = mockRpc.mock.calls.filter(
      ([fn]) => fn === 'get_my_session_context',
    );
    expect(contextRpcCalls.length).toBe(1);
  });

  it('(c) still invokes signOut() when TOKEN_REFRESHED encounters an actual auth/profile invalidation error', async () => {
    let sessionCallMode: 'ok' | 'forbidden' = 'ok';

    mockGetSession.mockResolvedValue({
      data: { session: { access_token: 'tok-valid', user: { id: 'user-admin-1' } } },
      error: null,
    });

    mockRpc.mockImplementation(async (fnName: string) => {
      if (fnName === 'get_my_session_context') {
        if (sessionCallMode === 'forbidden') {
          return {
            data: null,
            error: {
              message: 'FORBIDDEN: Profile unlinked',
              details: '',
              hint: '',
              code: 'P0001',
            },
          };
        }
        return { data: ACTIVE_CONTEXT, error: null };
      }
      return { data: null, error: null };
    });

    render(
      <AuthProvider>
        <AuthProbe />
      </AuthProvider>,
    );

    await waitFor(() => {
      expect(screen.getByTestId('auth-user')).toHaveTextContent('Admin Utama');
    });

    sessionCallMode = 'forbidden';
    await act(async () => {
      for (const listener of authListeners) {
        listener('TOKEN_REFRESHED', { access_token: 'tok-revoked' });
      }
      await new Promise((r) => setTimeout(r, 30));
    });

    expect(mockSignOut).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId('auth-user')).toHaveTextContent('SIGNED_OUT');
  });
});
