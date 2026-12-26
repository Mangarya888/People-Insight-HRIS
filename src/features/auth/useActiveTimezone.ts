import * as React from 'react';
import { AuthContext } from '@/features/auth/authContextObject';

/**
 * Resolves the active company timezone cleanly without throwing outside AuthProvider
 * and without depending on mocked `useAuth` modules in unit tests.
 */
export function useActiveTimezone(explicitTimeZone?: string): string {
  const ctx = React.useContext(AuthContext);
  if (explicitTimeZone) return explicitTimeZone;
  const activeCompany = (ctx?.companies ?? []).find((c) => c.id === ctx?.activeCompanyId);
  return activeCompany?.timezone ?? 'Asia/Makassar';
}
