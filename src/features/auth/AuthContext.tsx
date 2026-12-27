import * as React from 'react';
import { AuthContext, type AuthState } from '@/features/auth/useAuth';
import { canAccessAdminPortal } from '@/features/rbac/usePermission';
import { isSupabaseConfigured, supabase } from '@/lib/supabase';
import type {
  CompanySummary,
  MyCompaniesResponse,
  MyPermissionsResponse,
  SessionContext,
} from '@/types/domain';

function isTransientNetworkError(err: unknown): boolean {
  if (!err) return false;
  if (typeof TypeError !== 'undefined' && err instanceof TypeError) {
    return true;
  }
  const rec = err as { message?: unknown; details?: unknown; code?: unknown };
  const msg = [rec.message, rec.details, rec.code]
    .filter((part) => typeof part === 'string')
    .join(' ');
  if (!msg) return false;
  if (
    /jwt|pgrst301|forbidden|unauthorized|unauthenticated|account_inactive|invalid_profile|auth_required/i.test(
      msg,
    )
  ) {
    return false;
  }
  return /failed to fetch|network|fetch failed|load failed|timeout|timed out|abort|econnrefused|econnreset|502|503|504|bad gateway|service unavailable|gateway timeout/i.test(
    msg,
  );
}

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [loading, setLoading] = React.useState(true);
  const [permissionsLoading, setPermissionsLoading] = React.useState(false);
  const [context, setContext] = React.useState<SessionContext | null>(null);
  const [permissions, setPermissions] = React.useState<MyPermissionsResponse | null>(null);
  const [permissionsError, setPermissionsError] = React.useState<string | null>(null);
  const [companies, setCompanies] = React.useState<CompanySummary[]>([]);
  const [activeCompanyId, setActiveCompanyId] = React.useState<string | null>(null);
  const [companySwitchNonce, setCompanySwitchNonce] = React.useState(0);
  const [switchingCompany, setSwitchingCompany] = React.useState(false);
  const switchSeqRef = React.useRef(0);
  const contextRef = React.useRef<SessionContext | null>(null);
  const permissionsRef = React.useRef<MyPermissionsResponse | null>(null);
  const activeCompanyIdRef = React.useRef<string | null>(null);
  const inFlightContextRef = React.useRef<Promise<SessionContext | null> | null>(null);
  const signInCycleRef = React.useRef<{
    resolved: boolean;
    context: SessionContext | null;
  } | null>(null);
  const [authNotice, setAuthNotice] = React.useState<string | null>(null);

  const fetchCompaniesSafe = React.useCallback(async () => {
    if (!supabase || !isSupabaseConfigured) {
      activeCompanyIdRef.current = null;
      setCompanies([]);
      setActiveCompanyId(null);
      return;
    }
    try {
      const { data, error } = await supabase.rpc('get_my_companies');
      if (error || !data) {
        activeCompanyIdRef.current = null;
        setCompanies([]);
        setActiveCompanyId(null);
        return;
      }
      const parsed = data as MyCompaniesResponse;
      const nextActiveCompanyId = parsed.active_company_id ?? null;
      activeCompanyIdRef.current = nextActiveCompanyId;
      setCompanies(parsed.companies ?? []);
      setActiveCompanyId(nextActiveCompanyId);
    } catch {
      activeCompanyIdRef.current = null;
      setCompanies([]);
      setActiveCompanyId(null);
    }
  }, []);

  const fetchPermissionsSafe = React.useCallback(async () => {
    if (!supabase || !isSupabaseConfigured) {
      permissionsRef.current = null;
      setPermissions(null);
      setPermissionsError(null);
      setPermissionsLoading(false);
      return;
    }
    setPermissionsLoading(true);
    try {
      const { data, error } = await supabase.rpc('get_my_permissions');
      if (error || !data) {
        // Additive & backward-compatible if migration 0013 is not applied yet
        permissionsRef.current = null;
        setPermissions(null);
        setPermissionsError(error ? error.message : null);
        return;
      }
      const parsedPerms = data as MyPermissionsResponse;
      permissionsRef.current = parsedPerms;
      setPermissions(parsedPerms);
      setPermissionsError(null);
    } catch (err) {
      permissionsRef.current = null;
      setPermissions(null);
      setPermissionsError(
        err instanceof Error ? err.message : 'Gagal memuat hak akses pengguna.',
      );
    } finally {
      setPermissionsLoading(false);
    }
  }, []);

  const loadSessionContext = React.useCallback(
    async (options?: { force?: boolean }): Promise<SessionContext | null> => {
      const client = supabase;
      if (!client || !isSupabaseConfigured) {
        contextRef.current = null;
        setContext(null);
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
            setLoading(false);
            return null;
          }
          if (!sessionData.session) {
            contextRef.current = null;
            setContext(null);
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

        if (ctxErr || !ctx) {
          await client.auth.signOut();
          contextRef.current = null;
          if (signInCycleRef.current) {
            signInCycleRef.current = { resolved: true, context: null };
          }
          setContext(null);
          setAuthNotice(
            'Profil akun belum tertaut atau sesi tidak valid. Hubungi pengelola akun.',
          );
          setLoading(false);
          return null;
        }

        const parsed = ctx as SessionContext;
        if (parsed.role === 'employee' && parsed.employee_status === 'inactive') {
          await client.auth.signOut();
          contextRef.current = null;
          if (signInCycleRef.current) {
            signInCycleRef.current = { resolved: true, context: null };
          }
          setContext(null);
          setAuthNotice('Akun Anda tidak aktif. Hubungi pengelola akun.');
          setLoading(false);
          return null;
        }

        contextRef.current = parsed;
        if (signInCycleRef.current) {
          signInCycleRef.current = { resolved: true, context: parsed };
        }
        setContext(parsed);
        await Promise.all([fetchPermissionsSafe(), fetchCompaniesSafe()]);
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
    [fetchPermissionsSafe, fetchCompaniesSafe],
  );

  React.useEffect(() => {
    let mounted = true;
    void loadSessionContext();

    if (!supabase) return;

    const { data: subscription } = supabase.auth.onAuthStateChange((event) => {
      if (!mounted) return;
      if (event === 'SIGNED_OUT') {
        contextRef.current = null;
        permissionsRef.current = null;
        activeCompanyIdRef.current = null;
        setContext(null);
        setPermissions(null);
        setPermissionsError(null);
        setCompanies([]);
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
      if (!supabase || !isSupabaseConfigured) {
        return {
          ok: false,
          error:
            'Konfigurasi Supabase belum tersedia di .env.local. Hubungi pemilik proyek.',
        };
      }

      setAuthNotice(null);
      signInCycleRef.current = { resolved: false, context: null };
      try {
        const { error } = await supabase.auth.signInWithPassword({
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
            error: 'Akun Anda tidak aktif atau belum tertaut ke profil yang valid.',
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
    if (supabase) {
      await supabase.auth.signOut();
    }
    contextRef.current = null;
    permissionsRef.current = null;
    activeCompanyIdRef.current = null;
    setContext(null);
    setPermissions(null);
    setPermissionsError(null);
    setCompanies([]);
    setActiveCompanyId(null);
    setAuthNotice(null);
  }, []);

  const switchCompany = React.useCallback(
    async (companyId: string) => {
      if (!supabase || !isSupabaseConfigured) {
        return { ok: false, error: 'Supabase belum dikonfigurasi.' };
      }
      const seq = ++switchSeqRef.current;
      setSwitchingCompany(true);
      try {
        const { error } = await supabase.rpc('switch_active_company', {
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
        await Promise.all([fetchCompaniesSafe(), fetchPermissionsSafe()]);
        if (seq !== switchSeqRef.current) {
          return { ok: false, error: 'Permintaan perpindahan perusahaan tergantikan.' };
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
          setSwitchingCompany(false);
        }
      }
    },
    [fetchCompaniesSafe, fetchPermissionsSafe],
  );

  const refreshContext = React.useCallback(async () => {
    await loadSessionContext({ force: true });
  }, [loadSessionContext]);

  const refreshPermissions = React.useCallback(async () => {
    await fetchPermissionsSafe();
  }, [fetchPermissionsSafe]);

  const clearNotice = React.useCallback(() => setAuthNotice(null), []);

  const value: AuthState = {
    loading,
    permissionsLoading,
    context,
    permissions,
    permissionsError,
    companies,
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
