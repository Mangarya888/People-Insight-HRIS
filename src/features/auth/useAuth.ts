import * as React from 'react';
import type { SessionContext, UserRole } from '@/types/domain';

export interface AuthState {
  loading: boolean;
  context: SessionContext | null;
  authNotice: string | null;
  signIn: (
    email: string,
    password: string,
  ) => Promise<{ ok: boolean; error?: string; role?: UserRole }>;
  signOut: () => Promise<void>;
  refreshContext: () => Promise<void>;
  clearNotice: () => void;
}

export const AuthContext = React.createContext<AuthState | undefined>(undefined);

export function useAuth(): AuthState {
  const ctx = React.useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth must be used inside AuthProvider');
  }
  return ctx;
}
