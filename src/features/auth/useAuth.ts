import * as React from 'react';
import { AuthContext, type AuthState } from '@/features/auth/authContextObject';

export { AuthContext, type AuthState };

export function useAuth(): AuthState {
  const ctx = React.useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth must be used inside AuthProvider');
  }
  return ctx;
}
