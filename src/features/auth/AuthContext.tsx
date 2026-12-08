import * as React from 'react';
import { isSupabaseConfigured, supabase } from '@/lib/supabase';
import type { SessionContext, UserRole } from '@/types/domain';

interface AuthState {
  loading: boolean;
  context: SessionContext | null;
  authNotice: string | null;
  signIn: (email: string, password: string) => Promise<{ ok: boolean; error?: string; role?: UserRole }>;
  signOut: () => Promise<void>;
  refreshContext: () => Promise<void>;
  clearNotice: () => void;
}

const AuthContext = React.createContext<AuthState | undefined>(undefined);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [loading, setLoading] = React.useState(true);
  const [context, setContext] = React.useState<SessionContext | null>(null);
  const [authNotice, setAuthNotice] = React.useState<string | null>(null);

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
    setLoading(false);
    return parsed;
  }, []);

  React.useEffect(() => {
    let mounted = true;
    void loadSessionContext();

    if (!supabase) return;

    const { data: subscription } = supabase.auth.onAuthStateChange((event) => {
      if (!mounted) return;
      if (event === 'SIGNED_OUT') {
        setContext(null);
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
    setAuthNotice(null);
  }, []);

  const refreshContext = React.useCallback(async () => {
    await loadSessionContext();
  }, [loadSessionContext]);

  const clearNotice = React.useCallback(() => setAuthNotice(null), []);

  const value: AuthState = {
    loading,
    context,
    authNotice,
    signIn,
    signOut,
    refreshContext,
    clearNotice,
  };

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const ctx = React.useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth must be used inside AuthProvider');
  }
  return ctx;
}
