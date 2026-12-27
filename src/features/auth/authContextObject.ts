import * as React from 'react';
import type {
  CompanySummary,
  MyPermissionsResponse,
  SessionContext,
  UserRole,
} from '@/types/domain';

export interface AuthState {
  loading: boolean;
  permissionsLoading?: boolean;
  context: SessionContext | null;
  permissions?: MyPermissionsResponse | null;
  permissionsError?: string | null;
  companies?: CompanySummary[];
  companiesLoaded?: boolean;
  membershipRevoked?: boolean;
  activeCompanyId?: string | null;
  companySwitchNonce?: number;
  switchingCompany?: boolean;
  authNotice: string | null;
  signIn: (
    email: string,
    password: string,
  ) => Promise<{
    ok: boolean;
    error?: string;
    role?: UserRole;
    hasAdminPortalAccess?: boolean;
  }>;
  signOut: () => Promise<void>;
  refreshContext: () => Promise<void>;
  refreshPermissions?: () => Promise<void>;
  switchCompany?: (companyId: string) => Promise<{ ok: boolean; error?: string }>;
  clearNotice: () => void;
}

export const AuthContext = React.createContext<AuthState | undefined>(undefined);
