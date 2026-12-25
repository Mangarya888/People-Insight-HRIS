import * as React from 'react';
import { AuthContext, type AuthState } from '@/features/auth/useAuth';
import { isSupabaseConfigured, supabase } from '@/lib/supabase';
import type {
  CompanySummary,
  MyCompaniesResponse,
  MyPermissionsResponse,
  SessionContext,
} from '@/types/domain';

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
  const [authNotice, setAuthNotice] = React.useState<string | null>(null);

  const fetchCompaniesSafe = React.useCallback(async () => {
    if (!supabase || !isSupabaseConfigured) {
      setCompanies([]);
      setActiveCompanyId(null);
      return;
    }
    try {
      const { data, error } = await supabase.rpc('get_my_companies');
      if (error || !data) {
        setCompanies([]);
        setActiveCompanyId(null);
        return;
      }
      const parsed = data as MyCompaniesResponse;
      setCompanies(parsed.companies ?? []);
      setActiveCompanyId(parsed.active_company_id ?? null);
    } catch {
      setCompanies([]);
      setActiveCompanyId(null);
    }
  }, []);

  const fetchPermissionsSafe = React.useCallback(async () => {
    if (!supabase || !isSupabaseConfigured) {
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
        setPermissions(null);
        setPermissionsError(error ? error.message : null);
        return;
      }
      setPermissions(data as MyPermissionsResponse);
      setPermissionsError(null);
    } catch (err) {
      setPermissions(null);
      setPermissionsError(
        err instanceof Error ? err.message : 'Gagal memuat hak akses pengguna.',
      );
    } finally {
      setPermissionsLoading(false);
    }
  }, []);

  const loadSessionContext = React.useCallback(async () => {
    if (!supabase || !isSupabaseConfigured) {
      setContext(null);
      setLoading(false);
      return null;
    }

    const { data: sessionData, error: sessionErr } = await supabase.auth.getSession();
    if (sessionErr || !sessionData.session) {
      setContext(null);
      setLoading(false);
      return null;
    }

    const { data: ctx, error: ctxErr } = await supabase.rpc('get_my_session_context');
    if (ctxErr || !ctx) {
      await supabase.auth.signOut();
      setContext(null);
      setAuthNotice('Profil akun belum tertaut atau sesi tidak valid. Hubungi pengelola akun.');
      setLoading(false);
      return null;
    }

    const parsed = ctx as SessionContext;
    if (parsed.role === 'employee' && parsed.employee_status === 'inactive') {
      await supabase.auth.signOut();
      setContext(null);
      setAuthNotice('Akun Anda tidak aktif. Hubungi pengelola akun.');
      setLoading(false);
      return null;
    }

    setContext(parsed);
    await Promise.all([fetchPermissionsSafe(), fetchCompaniesSafe()]);
    setLoading(false);
    return parsed;
  }, [fetchPermissionsSafe, fetchCompaniesSafe]);

  React.useEffect(() => {
    let mounted = true;
    void loadSessionContext();

    if (!supabase) return;

    const { data: subscription } = supabase.auth.onAuthStateChange((event) => {
      if (!mounted) return;
      if (event === 'SIGNED_OUT') {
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
      const { error } = await supabase.auth.signInWithPassword({
        email: email.trim(),
        password,
      });

      if (error) {
        // Generic error without leaking whether email exists (AUTH-01)
        return { ok: false, error: 'Email atau kata sandi tidak valid.' };
      }

      const loaded = await loadSessionContext();
      if (!loaded) {
        return {
          ok: false,
          error: 'Akun Anda tidak aktif atau belum tertaut ke profil yang valid.',
        };
      }

      return { ok: true, role: loaded.role };
    },
    [loadSessionContext],
  );

  const signOut = React.useCallback(async () => {
    if (supabase) {
      await supabase.auth.signOut();
    }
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
    await loadSessionContext();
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
