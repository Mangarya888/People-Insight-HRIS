import { mapFriendlyError } from '@/lib/friendlyErrors';
import { invalidateQueryCache } from '@/lib/queryCache';
import { requireSupabaseClient } from '@/lib/supabase';

export type AssignableAccountRole = 'employee' | 'company_admin';
export type EffectiveAccountRole =
  | 'global_super_admin'
  | 'group_admin'
  | 'company_admin'
  | 'employee';

export interface EmployeeAccountStatus {
  email: string;
  is_suspended: boolean;
  banned_until: string | null;
  last_sign_in_at: string | null;
  must_change_password: boolean;
  role: EffectiveAccountRole;
}

export interface ProvisionAccountResult {
  user_id: string;
  email: string;
  temporary_password: string;
  role: AssignableAccountRole;
}

export interface ResetPasswordResult {
  user_id: string;
  email: string;
  temporary_password: string;
}

export interface SetAccountStatusResult {
  user_id: string;
  is_suspended: boolean;
}

export interface UpdateAccountRoleResult {
  user_id: string;
  role: AssignableAccountRole;
}

export function formatEffectiveAccountRole(role: EffectiveAccountRole | undefined): string {
  switch (role) {
    case 'global_super_admin':
      return 'Global Super Admin';
    case 'group_admin':
      return 'Group Admin';
    case 'company_admin':
      return 'Admin Perusahaan';
    case 'employee':
    default:
      return 'Karyawan (ESS)';
  }
}

export function isValidAccountEmail(email: string): boolean {
  const trimmed = email.trim();
  return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(trimmed) && trimmed.length <= 254;
}

async function extractFunctionErrorMessage(error: unknown, fallback: string): Promise<string> {
  if (error && typeof error === 'object' && 'context' in error) {
    const ctx = (error as { context?: unknown }).context;
    if (ctx && typeof ctx === 'object' && 'json' in ctx && typeof ctx.json === 'function') {
      try {
        const readable =
          'clone' in ctx && typeof ctx.clone === 'function'
            ? (ctx.clone() as Response)
            : (ctx as Response);
        const parsed = (await readable.json()) as { error?: unknown; message?: unknown } | null;
        if (parsed && typeof parsed.error === 'string' && parsed.error.trim().length > 0) {
          return parsed.error.trim();
        }
        if (parsed && typeof parsed.message === 'string' && parsed.message.trim().length > 0) {
          return parsed.message.trim();
        }
      } catch {
        // Fall through to generic mapper when response body is not JSON
      }
    }
  }
  return mapFriendlyError(error, fallback);
}

const SESSION_REFRESH_BUFFER_SECONDS = 60;

function isUnauthorizedFunctionError(error: unknown): boolean {
  if (!error || typeof error !== 'object') return false;
  const statusDirect = 'status' in error ? (error as { status?: unknown }).status : undefined;
  if (statusDirect === 401) return true;
  if ('context' in error) {
    const ctx = (error as { context?: unknown }).context;
    if (ctx && typeof ctx === 'object' && 'status' in ctx) {
      if ((ctx as { status?: unknown }).status === 401) return true;
    }
  }
  const message = 'message' in error && typeof (error as { message?: unknown }).message === 'string'
    ? (error as { message: string }).message
    : '';
  return /\b401\b|unauthorized|invalid jwt|kedaluwarsa/i.test(message);
}

async function ensureFreshSessionForEdgeFunction(
  client: ReturnType<typeof requireSupabaseClient>,
): Promise<void> {
  if (typeof client.auth?.getSession !== 'function') return;
  try {
    const { data } = await client.auth.getSession();
    const expiresAt = data?.session?.expires_at;
    if (typeof expiresAt !== 'number') return;
    const nowSec = Math.floor(Date.now() / 1000);
    if (expiresAt - nowSec <= SESSION_REFRESH_BUFFER_SECONDS) {
      if (typeof client.auth?.refreshSession === 'function') {
        await client.auth.refreshSession();
      }
    }
  } catch {
    // Non-fatal: proceed to invoke and let 401 retry handle refresh if needed
  }
}

async function invokeAccountLifecycle<T>(
  body: Record<string, unknown>,
  fallbackError: string,
): Promise<T> {
  const client = requireSupabaseClient();
  if (!client.functions || typeof client.functions.invoke !== 'function') {
    throw new Error('Layanan Edge Function akun belum tersedia.');
  }

  await ensureFreshSessionForEdgeFunction(client);

  let { data, error } = await client.functions.invoke('admin-account-lifecycle', { body });

  if (
    error &&
    isUnauthorizedFunctionError(error) &&
    typeof client.auth?.refreshSession === 'function'
  ) {
    try {
      await client.auth.refreshSession();
    } catch {
      // Proceed to retry once even if refresh throws
    }
    const retryRes = await client.functions.invoke('admin-account-lifecycle', { body });
    data = retryRes.data;
    error = retryRes.error;
  }

  if (error) {
    const msg = await extractFunctionErrorMessage(error, fallbackError);
    throw new Error(msg);
  }

  if (data && typeof data === 'object' && 'error' in data) {
    const errText = (data as { error?: unknown }).error;
    if (typeof errText === 'string' && errText.trim().length > 0) {
      throw new Error(errText.trim());
    }
  }

  return data as T;
}

export async function listEmployeeAccountStatuses(
  companyId: string,
): Promise<Record<string, EmployeeAccountStatus>> {
  const data = await invokeAccountLifecycle<Record<string, EmployeeAccountStatus> | null>(
    {
      action: 'list_account_statuses',
      company_id: companyId,
    },
    'Gagal memuat status akun karyawan.',
  );
  if (!data || typeof data !== 'object') {
    return {};
  }
  return data;
}

export async function provisionEmployeeAccount(input: {
  companyId: string;
  employeeId: string;
  email: string;
  role: AssignableAccountRole;
}): Promise<ProvisionAccountResult> {
  const result = await invokeAccountLifecycle<ProvisionAccountResult>(
    {
      action: 'provision_account',
      company_id: input.companyId,
      employee_id: input.employeeId,
      email: input.email.trim().toLowerCase(),
      role: input.role,
    },
    'Gagal membuat akun login karyawan.',
  );
  invalidateQueryCache(`${input.companyId}:account_statuses`);
  invalidateQueryCache('employees');
  return result;
}

export async function resetEmployeePassword(input: {
  companyId: string;
  employeeId: string;
}): Promise<ResetPasswordResult> {
  const result = await invokeAccountLifecycle<ResetPasswordResult>(
    {
      action: 'reset_password',
      company_id: input.companyId,
      employee_id: input.employeeId,
    },
    'Gagal mereset kata sandi sementara.',
  );
  invalidateQueryCache(`${input.companyId}:account_statuses`);
  return result;
}

export async function setEmployeeAccountStatus(input: {
  companyId: string;
  employeeId: string;
  suspended: boolean;
}): Promise<SetAccountStatusResult> {
  const result = await invokeAccountLifecycle<SetAccountStatusResult>(
    {
      action: 'set_account_status',
      company_id: input.companyId,
      employee_id: input.employeeId,
      suspended: input.suspended,
    },
    'Gagal memperbarui status akses login akun.',
  );
  invalidateQueryCache(`${input.companyId}:account_statuses`);
  return result;
}

export async function updateEmployeeAccountRole(input: {
  companyId: string;
  employeeId: string;
  role: AssignableAccountRole;
}): Promise<UpdateAccountRoleResult> {
  const result = await invokeAccountLifecycle<UpdateAccountRoleResult>(
    {
      action: 'update_account_role',
      company_id: input.companyId,
      employee_id: input.employeeId,
      role: input.role,
    },
    'Gagal memperbarui peran akun.',
  );
  invalidateQueryCache(`${input.companyId}:account_statuses`);
  return result;
}
