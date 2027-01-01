import * as React from 'react';
import { AuthContext, type AuthState } from '@/features/auth/useAuth';
import { canAccessAdminPortal } from '@/features/rbac/usePermission';
import {
  clearAllQueryCache,
  setQueryCacheActiveCompany,
} from '@/lib/queryCache';
import { isSupabaseConfigured, requireSupabaseClient } from '@/lib/supabase';
import type {
  CompanySummary,
  MyCompaniesResponse,
  MyPermissionsResponse,
  SessionContext,
} from '@/types/domain';

export const SUSPENDED_ACCOUNT_NOTICE =
  'Akun Anda sedang ditangguhkan oleh admin. Hubungi HR untuk informasi lebih lanjut.';

function extractErrorText(err: unknown): string {
  if (!err) return '';
  if (typeof err === 'string') return err;
  const rec = err as { message?: unknown; details?: unknown; code?: unknown };
  return [rec.message, rec.details, rec.code]
    .filter((part) => typeof part === 'string')
    .join(' ');
}

function isSuspendedError(err: unknown): boolean {
  return /account_suspended/i.test(extractErrorText(err));
}

function isTransientNetworkError(err: unknown): boolean {
  if (!err) return false;
  if (typeof TypeError !== 'undefined' && err instanceof TypeError) {
    return true;
  }
  const msg = extractErrorText(err);
  if (!msg) return false;
  if (
    /jwt|pgrst301|forbidden|unauthorized|unauthenticated|account_inactive|account_suspended|invalid_profile|auth_required/i.test(
      msg,
    )
  ) {
    return false;
  }
  return /failed to fetch|network|fetch failed|load failed|timeout|timed out|abort|econnrefused|econnreset|502|503|504|bad gateway|service unavailable|gateway timeout/i.test(
    msg,
  );
}

function getSupabaseClientOrNull() {
  if (!isSupabaseConfigured) return null;
  try {
    return requireSupabaseClient();
  } catch {
    return null;
  }
}

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [loading, setLoading] = React.useState(true);
  const [permissionsLoading, setPermissionsLoading] = React.useState(false);
  const [context, setContext] = React.useState<SessionContext | null>(null);
  const [permissions, setPermissions] = React.useState<MyPermissionsResponse | null>(null);
  const [permissionsError, setPermissionsError] = React.useState<string | null>(null);
  const [companies, setCompanies] = React.useState<CompanySummary[]>([]);
  const [companiesLoaded, setCompaniesLoaded] = React.useState(false);
  const [activeCompanyId, setActiveCompanyId] = React.useState<string | null>(null);
  const [companySwitchNonce, setCompanySwitchNonce] = React.useState(0);
  const [switchingCompany, setSwitchingCompany] = React.useState(false);
  const switchSeqRef = React.useRef(0);
  const contextRef = React.useRef<SessionContext | null>(null);
  const permissionsRef = React.useRef<MyPermissionsResponse | null>(null);
  const activeCompanyIdRef = React.useRef<string | null>(null);
  const companiesLoadedRef = React.useRef(false);
  const lastAuthErrorRef = React.useRef<string | null>(null);
  const inFlightContextRef = React.useRef<Promise<SessionContext | null> | null>(null);
  const signInCycleRef = React.useRef<{
    resolved: boolean;
    context: SessionContext | null;
  } | null>(null);
  const [authNotice, setAuthNotice] = React.useState<string | null>(null);

  const clearSessionState = React.useCallback((notice: string | null) => {
    clearAllQueryCache();
    contextRef.current = null;
    permissionsRef.current = null;
    activeCompanyIdRef.current = null;
    companiesLoadedRef.current = false;
    lastAuthErrorRef.current = notice;
    setContext(null);
    setPermissions(null);
    setPermissionsError(null);
    setCompanies([]);
    setCompaniesLoaded(false);
    setActiveCompanyId(null);
    setAuthNotice(notice);
  }, []);

  const fetchCompaniesSafe = React.useCallback(async () => {
    const client = getSupabaseClientOrNull();
    if (!client) {
      activeCompanyIdRef.current = null;
      companiesLoadedRef.current = false;
      setCompanies([]);
      setCompaniesLoaded(false);
      setActiveCompanyId(null);
      return;
    }
    try {
      const { data, error } = await client.rpc('get_my_companies');
      if (error || !data) {
        activeCompanyIdRef.current = null;
        companiesLoadedRef.current = false;
        setCompanies([]);
        setCompaniesLoaded(false);
        setActiveCompanyId(null);
        return;
      }
      const parsed = data as MyCompaniesResponse;
      const nextActiveCompanyId = parsed.active_company_id ?? null;
      setQueryCacheActiveCompany(nextActiveCompanyId);
      activeCompanyIdRef.current = nextActiveCompanyId;
      companiesLoadedRef.current = true;
      setCompanies(parsed.companies ?? []);
      setCompaniesLoaded(true);
      setActiveCompanyId(nextActiveCompanyId);
    } catch {
      activeCompanyIdRef.current = null;
      companiesLoadedRef.current = false;
      setCompanies([]);
      setCompaniesLoaded(false);
      setActiveCompanyId(null);
    }
  }, []);

  const fetchPermissionsSafe = React.useCallback(
    async (options?: { manageLoading?: boolean }): Promise<MyPermissionsResponse | null> => {
      const manageLoading = options?.manageLoading ?? true;
      const client = getSupabaseClientOrNull();
      if (!client) {
        permissionsRef.current = null;
        setPermissions(null);
        setPermissionsError(null);
        if (manageLoading) setPermissionsLoading(false);
        return null;
      }
      if (manageLoading) setPermissionsLoading(true);
      try {
        const { data, error } = await client.rpc('get_my_permissions');
        if (error || !data) {
          // Additive & backward-compatible if migration 0013 is not applied yet
          permissionsRef.current = null;
          setPermissions(null);
          setPermissionsError(error ? error.message : null);
          return null;
        }
        const parsedPerms = data as MyPermissionsResponse;
        permissionsRef.current = parsedPerms;
        setPermissions(parsedPerms);
        setPermissionsError(null);
        return parsedPerms;
      } catch (err) {
        permissionsRef.current = null;
        setPermissions(null);
        setPermissionsError(
          err instanceof Error ? err.message : 'Gagal memuat hak akses pengguna.',
        );
        return null;
      } finally {
        if (manageLoading) setPermissionsLoading(false);
      }
    },
    [],
  );

  const loadSessionContext = React.useCallback(
    async (options?: { force?: boolean }): Promise<SessionContext | null> => {
      const client = getSupabaseClientOrNull();
      if (!client) {
        contextRef.current = null;
        setContext(null);
        setPermissionsLoading(false);
        setLoading(false);
        return null;
      }

      if (!options?.force && inFlightContextRef.current) {
        return inFlightContextRef.current;
      }

      const run = (async (): Promise<SessionContext | null> => {
        try {
          const { data: sessionData, error: sessionErr } = await client.auth.getSession();
          if (sessionErr) {
            if (isTransientNetworkError(sessionErr) && contextRef.current) {
              setLoading(false);
              return contextRef.current;
            }
            contextRef.current = null;
            setContext(null);
            setPermissionsLoading(false);
            setLoading(false);
            return null;
          }
          if (!sessionData.session) {
            contextRef.current = null;
            setContext(null);
            setPermissionsLoading(false);
            setLoading(false);
            return null;
          }
        } catch (err) {
          if (isTransientNetworkError(err) && contextRef.current) {
            setLoading(false);
            return contextRef.current;
          }
          contextRef.current = null;
          setContext(null);
          setPermissionsLoading(false);
          setLoading(false);
          return null;
        }

        let ctx: unknown = null;
        let ctxErr: unknown = null;
        try {
          const res = await client.rpc('get_my_session_context');
          ctx = res.data;
          ctxErr = res.error;
        } catch (err) {
          ctxErr = err;
        }

        if (ctxErr && isTransientNetworkError(ctxErr)) {
          setLoading(false);
          if (contextRef.current) {
            return contextRef.current;
          }
          setAuthNotice('Gangguan jaringan saat memuat sesi. Periksa koneksi lalu coba lagi.');
          return null;
        }

        if (ctxErr && isSuspendedError(ctxErr)) {
          await client.auth.signOut();
          if (signInCycleRef.current) {
            signInCycleRef.current = { resolved: true, context: null };
          }
          clearSessionState(SUSPENDED_ACCOUNT_NOTICE);
          setPermissionsLoading(false);
          setLoading(false);
          return null;
        }

        if (ctxErr || !ctx) {
          await client.auth.signOut();
          if (signInCycleRef.current) {
            signInCycleRef.current = { resolved: true, context: null };
          }
          clearSessionState(
            'Profil akun belum tertaut atau sesi tidak valid. Hubungi pengelola akun.',
          );
          setPermissionsLoading(false);
          setLoading(false);
          return null;
        }

        const parsed = ctx as SessionContext;
        if (contextRef.current && contextRef.current.user_id !== parsed.user_id) {
          clearAllQueryCache();
        }
        if (parsed.role === 'employee' && parsed.employee_status === 'inactive') {
          await client.auth.signOut();
          if (signInCycleRef.current) {
            signInCycleRef.current = { resolved: true, context: null };
          }
          clearSessionState('Akun Anda tidak aktif. Hubungi pengelola akun.');
          setPermissionsLoading(false);
          setLoading(false);
          return null;
        }

        // Wait for BOTH permissions and active companies to resolve before exposing hydrated
        // context & clearing permissionsLoading (prevents AUD-P1-06 hydration race).
        setPermissionsLoading(true);
        const [loadedPerms] = await Promise.all([
          fetchPermissionsSafe({ manageLoading: false }),
          fetchCompaniesSafe(),
        ]);

        if (loadedPerms?.is_suspended === true) {
          await client.auth.signOut();
          if (signInCycleRef.current) {
            signInCycleRef.current = { resolved: true, context: null };
          }
          clearSessionState(SUSPENDED_ACCOUNT_NOTICE);
          setPermissionsLoading(false);
          setLoading(false);
          return null;
        }

        lastAuthErrorRef.current = null;
        contextRef.current = parsed;
        if (signInCycleRef.current) {
          signInCycleRef.current = { resolved: true, context: parsed };
        }
        setContext(parsed);
        setPermissionsLoading(false);
        setLoading(false);
        return parsed;
      })();

      inFlightContextRef.current = run;
      try {
        return await run;
      } finally {
        if (inFlightContextRef.current === run) {
          inFlightContextRef.current = null;
        }
      }
    },
    [clearSessionState, fetchPermissionsSafe, fetchCompaniesSafe],
  );

  React.useEffect(() => {
    let mounted = true;
    void loadSessionContext();

    const client = getSupabaseClientOrNull();
    if (!client) return;

    const { data: subscription } = client.auth.onAuthStateChange((event) => {
      if (!mounted) return;
      if (event === 'SIGNED_OUT') {
        clearAllQueryCache();
        contextRef.current = null;
        permissionsRef.current = null;
        activeCompanyIdRef.current = null;
        companiesLoadedRef.current = false;
        setContext(null);
        setPermissions(null);
        setPermissionsError(null);
        setCompanies([]);
        setCompaniesLoaded(false);
        setActiveCompanyId(null);
        setPermissionsLoading(false);
        setLoading(false);
      } else if (event === 'SIGNED_IN' || event === 'TOKEN_REFRESHED') {
        void loadSessionContext();
      }
    });

    return () => {
      mounted = false;
      subscription.subscription.unsubscribe();
    };
  }, [loadSessionContext]);

  const signIn = React.useCallback(
    async (email: string, password: string) => {
      const client = getSupabaseClientOrNull();
      if (!client) {
        return {
          ok: false,
          error:
            'Konfigurasi Supabase belum tersedia di .env.local. Hubungi pemilik proyek.',
        };
      }

      lastAuthErrorRef.current = null;
      setAuthNotice(null);
      signInCycleRef.current = { resolved: false, context: null };
      try {
        const { error } = await client.auth.signInWithPassword({
          email: email.trim(),
          password,
        });

        if (error) {
          // Generic error without leaking whether email exists (AUTH-01)
          return { ok: false, error: 'Email atau kata sandi tidak valid.' };
        }

        const loaded = inFlightContextRef.current
          ? await inFlightContextRef.current
          : signInCycleRef.current?.resolved
            ? signInCycleRef.current.context
            : await loadSessionContext();

        if (!loaded) {
          return {
            ok: false,
            error:
              lastAuthErrorRef.current ??
              'Akun Anda tidak aktif atau belum tertaut ke profil yang valid.',
          };
        }

        const hasAdminPortalAccess = canAccessAdminPortal(
          permissionsRef.current,
          loaded.role,
          activeCompanyIdRef.current,
        );

        return { ok: true, role: loaded.role, hasAdminPortalAccess };
      } finally {
        signInCycleRef.current = null;
      }
    },
    [loadSessionContext],
  );

  const signOut = React.useCallback(async () => {
    clearAllQueryCache();
    const client = getSupabaseClientOrNull();
    if (client) {
      await client.auth.signOut();
    }
    clearSessionState(null);
  }, [clearSessionState]);

  const switchCompany = React.useCallback(
    async (companyId: string) => {
      const client = getSupabaseClientOrNull();
      if (!client) {
        return { ok: false, error: 'Supabase belum dikonfigurasi.' };
      }
      const seq = ++switchSeqRef.current;
      setSwitchingCompany(true);
      setPermissionsLoading(true);
      try {
        const { error } = await client.rpc('switch_active_company', {
          p_company_id: companyId,
        });
        // Discard stale response if another switch started after this one
        if (seq !== switchSeqRef.current) {
          return { ok: false, error: 'Permintaan perpindahan perusahaan tergantikan.' };
        }
        if (error) {
          // Refresh authorized companies in case target company was deactivated or membership revoked (F11)
          void fetchCompaniesSafe();
          return { ok: false, error: error.message };
        }
        const [, loadedPerms] = await Promise.all([
          fetchCompaniesSafe(),
          fetchPermissionsSafe({ manageLoading: false }),
        ]);
        if (seq !== switchSeqRef.current) {
          return { ok: false, error: 'Permintaan perpindahan perusahaan tergantikan.' };
        }
        if (loadedPerms?.is_suspended === true) {
          await client.auth.signOut();
          clearSessionState(SUSPENDED_ACCOUNT_NOTICE);
          return { ok: false, error: SUSPENDED_ACCOUNT_NOTICE };
        }
        setCompanySwitchNonce((n) => n + 1);
        return { ok: true };
      } catch (err) {
        return {
          ok: false,
          error: err instanceof Error ? err.message : 'Gagal berpindah perusahaan.',
        };
      } finally {
        if (seq === switchSeqRef.current) {
          setPermissionsLoading(false);
          setSwitchingCompany(false);
        }
      }
    },
    [clearSessionState, fetchCompaniesSafe, fetchPermissionsSafe],
  );

  const refreshContext = React.useCallback(async () => {
    await loadSessionContext({ force: true });
  }, [loadSessionContext]);

  const refreshPermissions = React.useCallback(async () => {
    const loadedPerms = await fetchPermissionsSafe({ manageLoading: true });
    if (loadedPerms?.is_suspended === true) {
      const client = getSupabaseClientOrNull();
      if (client) {
        await client.auth.signOut();
      }
      clearSessionState(SUSPENDED_ACCOUNT_NOTICE);
    }
  }, [clearSessionState, fetchPermissionsSafe]);

  const clearNotice = React.useCallback(() => setAuthNotice(null), []);

  const isGlobalSuperAdmin = React.useMemo(
    () =>
      Boolean(
        permissions?.roles?.some(
          (r) => r.role_code === 'super_admin' && r.scope_type === 'global',
        ),
      ),
    [permissions],
  );

  const membershipRevoked = Boolean(
    context && companiesLoaded && companies.length === 0 && !isGlobalSuperAdmin,
  );

  const value: AuthState = {
    loading,
    permissionsLoading,
    context,
    permissions,
    permissionsError,
    companies,
    companiesLoaded,
    membershipRevoked,
    activeCompanyId,
    companySwitchNonce,
    switchingCompany,
    authNotice,
    signIn,
    signOut,
    refreshContext,
    refreshPermissions,
    switchCompany,
    clearNotice,
  };

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}
