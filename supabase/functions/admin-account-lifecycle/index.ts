import 'jsr:@supabase/functions-js/edge-runtime.d.ts';
import { createClient, type SupabaseClient } from 'npm:@supabase/supabase-js@2';

type AssignableRole = 'employee' | 'company_admin';
type EffectiveRole = 'global_super_admin' | 'group_admin' | 'company_admin' | 'employee';
type CallerTier = 'global_super_admin' | 'group_admin' | 'company_admin';

interface AccountStatusEntry {
  email: string;
  is_suspended: boolean;
  banned_until: string | null;
  last_sign_in_at: string | null;
  must_change_password: boolean;
  role: EffectiveRole;
}

interface RequestBody {
  action?: unknown;
  company_id?: unknown;
  employee_id?: unknown;
  email?: unknown;
  role?: unknown;
  suspended?: unknown;
}

interface CompanyRow {
  id: string;
  group_id: string;
  is_active: boolean;
}

interface EmployeeRow {
  id: string;
  company_id: string;
  profile_id: string | null;
  full_name: string;
  status: string;
}

interface MembershipRow {
  id: string;
  profile_id: string;
  company_id: string;
  membership_role: string;
  is_default: boolean;
  is_active: boolean;
  revoked_at: string | null;
}

interface RoleRow {
  id: string;
  code: string;
  is_active: boolean;
}

interface RoleAssignmentRow {
  id: string;
  profile_id: string;
  role_id: string;
  scope_type: string;
  scope_id: string | null;
  effective_from: string;
  effective_to: string | null;
  is_active: boolean;
}

const DEFAULT_PI_HQ_COMPANY_ID = '00000000-0000-4000-8000-000000000010';
const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const VERCEL_PREVIEW_ORIGIN_REGEX = /^https:\/\/people-?insight(?:-[a-z0-9-]+)?\.vercel\.app$/i;

const STATIC_ALLOWED_ORIGINS = new Set<string>([
  'https://peopleinsight.vercel.app',
  'http://localhost:5173',
  'http://127.0.0.1:5173',
]);

// Strong 12-char temporary password alphabets (excludes ambiguous 0/O/l/I/1)
const UPPER_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
const LOWER_CHARS = 'abcdefghijkmnopqrstuvwxyz';
const DIGIT_CHARS = '23456789';
const SYMBOL_CHARS = '!@#$%&*';
const ALL_PASSWORD_CHARS = `${UPPER_CHARS}${LOWER_CHARS}${DIGIT_CHARS}${SYMBOL_CHARS}`;

function getConfiguredAllowedOrigins(): Set<string> {
  const raw = Deno.env.get('ALLOWED_ORIGINS') ?? '';
  const origins = new Set<string>();
  for (const part of raw.split(',')) {
    const trimmed = part.trim();
    if (trimmed && trimmed !== '*') {
      origins.add(trimmed);
    }
  }
  return origins;
}

function isAllowedOrigin(origin: string | null): origin is string {
  if (!origin) return false;
  if (STATIC_ALLOWED_ORIGINS.has(origin)) return true;
  if (getConfiguredAllowedOrigins().has(origin)) return true;
  return VERCEL_PREVIEW_ORIGIN_REGEX.test(origin);
}

function isUserBanned(bannedUntil: unknown, nowMs = Date.now()): boolean {
  if (typeof bannedUntil !== 'string' || bannedUntil.trim().length === 0) {
    return false;
  }
  const parsedMs = Date.parse(bannedUntil);
  return Number.isFinite(parsedMs) && parsedMs > nowMs;
}

function buildCorsHeaders(req: Request): Record<string, string> {
  const origin = req.headers.get('Origin');
  const headers: Record<string, string> = {
    Vary: 'Origin',
    'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    'Access-Control-Max-Age': '86400',
  };
  if (isAllowedOrigin(origin)) {
    headers['Access-Control-Allow-Origin'] = origin;
  }
  return headers;
}

function jsonResponse(
  req: Request,
  status: number,
  body: Record<string, unknown>,
): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      ...buildCorsHeaders(req),
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
    },
  });
}

function secureRandomIndex(maxExclusive: number): number {
  const maxValid = Math.floor(0x1_0000_0000 / maxExclusive) * maxExclusive;
  const buf = new Uint32Array(1);
  while (true) {
    crypto.getRandomValues(buf);
    const val = buf[0];
    if (val < maxValid) {
      return val % maxExclusive;
    }
  }
}

function generateTemporaryPassword(length = 12): string {
  const chars: string[] = [
    UPPER_CHARS[secureRandomIndex(UPPER_CHARS.length)],
    LOWER_CHARS[secureRandomIndex(LOWER_CHARS.length)],
    DIGIT_CHARS[secureRandomIndex(DIGIT_CHARS.length)],
    SYMBOL_CHARS[secureRandomIndex(SYMBOL_CHARS.length)],
  ];
  while (chars.length < length) {
    chars.push(ALL_PASSWORD_CHARS[secureRandomIndex(ALL_PASSWORD_CHARS.length)]);
  }
  // Unbiased Fisher-Yates shuffle
  for (let i = chars.length - 1; i > 0; i -= 1) {
    const j = secureRandomIndex(i + 1);
    const tmp = chars[i];
    chars[i] = chars[j];
    chars[j] = tmp;
  }
  return chars.join('');
}

function getTodayWitaISO(): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Makassar',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(new Date());
  const y = parts.find((p) => p.type === 'year')?.value ?? '2026';
  const m = parts.find((p) => p.type === 'month')?.value ?? '01';
  const d = parts.find((p) => p.type === 'day')?.value ?? '01';
  return `${y}-${m}-${d}`;
}

function isAssignmentEffectiveOn(row: RoleAssignmentRow, todayIso: string): boolean {
  if (!row.is_active) return false;
  if (row.effective_from > todayIso) return false;
  if (row.effective_to !== null && row.effective_to < todayIso) return false;
  return true;
}

function parseUuid(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  return UUID_REGEX.test(trimmed) ? trimmed : null;
}

function parseAssignableRole(value: unknown): AssignableRole | null {
  if (value === 'employee' || value === 'company_admin') {
    return value;
  }
  return null;
}

async function getRoleMap(supabaseAdmin: SupabaseClient): Promise<Map<string, RoleRow>> {
  const { data, error } = await supabaseAdmin
    .from('roles')
    .select('id, code, is_active')
    .eq('is_active', true);
  if (error) {
    throw new Error('Gagal memuat katalog peran RBAC.');
  }
  const map = new Map<string, RoleRow>();
  for (const row of (data ?? []) as RoleRow[]) {
    map.set(row.code, row);
  }
  return map;
}

async function getActiveCompany(
  supabaseAdmin: SupabaseClient,
  companyId: string,
): Promise<CompanyRow | null> {
  const { data, error } = await supabaseAdmin
    .from('companies')
    .select('id, group_id, is_active')
    .eq('id', companyId)
    .maybeSingle();
  if (error || !data) return null;
  const company = data as CompanyRow;
  return company.is_active ? company : null;
}

async function resolveProfileEffectiveRole(
  supabaseAdmin: SupabaseClient,
  profileId: string,
  company: CompanyRow,
  roleMap: Map<string, RoleRow>,
  todayIso: string,
): Promise<EffectiveRole> {
  const superAdminRoleId = roleMap.get('super_admin')?.id ?? null;
  const companyAdminRoleId = roleMap.get('company_admin')?.id ?? null;

  const [assignRes, memRes, groupCosRes] = await Promise.all([
    supabaseAdmin
      .from('user_role_assignments')
      .select('id, profile_id, role_id, scope_type, scope_id, effective_from, effective_to, is_active')
      .eq('profile_id', profileId)
      .eq('is_active', true),
    supabaseAdmin
      .from('user_company_memberships')
      .select('id, profile_id, company_id, membership_role, is_default, is_active, revoked_at')
      .eq('profile_id', profileId)
      .eq('is_active', true)
      .is('revoked_at', null),
    supabaseAdmin
      .from('companies')
      .select('id')
      .eq('group_id', company.group_id)
      .eq('is_active', true),
  ]);

  const activeAssignments = ((assignRes.data ?? []) as RoleAssignmentRow[]).filter((a) =>
    isAssignmentEffectiveOn(a, todayIso),
  );
  const activeMemberships = (memRes.data ?? []) as MembershipRow[];
  const sameGroupCompanyIds = new Set<string>(
    ((groupCosRes.data ?? []) as Array<{ id: string }>).map((c) => c.id),
  );

  // 1. Global Super Admin
  if (
    superAdminRoleId &&
    activeAssignments.some((a) => a.role_id === superAdminRoleId && a.scope_type === 'global')
  ) {
    return 'global_super_admin';
  }

  // 2. Group Admin on any active company in the same group
  if (
    activeMemberships.some(
      (m) => m.membership_role === 'group_admin' && sameGroupCompanyIds.has(m.company_id),
    )
  ) {
    return 'group_admin';
  }

  // 3. Company Admin on target company (direct membership or company-scoped RBAC assignment)
  const targetMembership = activeMemberships.find((m) => m.company_id === company.id) ?? null;
  const hasCompanyAdminRbac = Boolean(
    companyAdminRoleId &&
      activeAssignments.some(
        (a) =>
          a.role_id === companyAdminRoleId &&
          a.scope_type === 'company' &&
          a.scope_id === company.id,
      ),
  );
  if (targetMembership?.membership_role === 'company_admin' || (targetMembership && hasCompanyAdminRbac)) {
    return 'company_admin';
  }

  return 'employee';
}

async function verifyCallerAdminTier(
  supabaseAdmin: SupabaseClient,
  callerId: string,
  company: CompanyRow,
  roleMap: Map<string, RoleRow>,
  todayIso: string,
): Promise<CallerTier | null> {
  const { data: profileData, error: profileErr } = await supabaseAdmin
    .from('profiles')
    .select('id, role')
    .eq('id', callerId)
    .maybeSingle();

  if (profileErr || !profileData) return null;
  const profile = profileData as { id: string; role: string };

  // If caller is an employee-linked profile, they must be an active employee
  if (profile.role === 'employee') {
    const { data: callerEmp } = await supabaseAdmin
      .from('employees')
      .select('id, status')
      .eq('profile_id', callerId)
      .maybeSingle();
    if (!callerEmp || (callerEmp as { status: string }).status !== 'active') {
      return null;
    }
  }

  const effectiveRole = await resolveProfileEffectiveRole(
    supabaseAdmin,
    callerId,
    company,
    roleMap,
    todayIso,
  );
  if (
    effectiveRole === 'global_super_admin' ||
    effectiveRole === 'group_admin' ||
    effectiveRole === 'company_admin'
  ) {
    return effectiveRole;
  }

  // Legacy single-company admin fallback strictly capped to default PI-HQ
  if (profile.role === 'admin' && company.id === DEFAULT_PI_HQ_COMPANY_ID) {
    const [anyAssignRes, anyMemRes] = await Promise.all([
      supabaseAdmin
        .from('user_role_assignments')
        .select('id')
        .eq('profile_id', callerId)
        .limit(1),
      supabaseAdmin
        .from('user_company_memberships')
        .select('id')
        .eq('profile_id', callerId)
        .limit(1),
    ]);
    const hasAssign = (anyAssignRes.data ?? []).length > 0;
    const hasMem = (anyMemRes.data ?? []).length > 0;
    if (!hasAssign && !hasMem) {
      return 'company_admin';
    }
  }

  return null;
}

async function hasProtectedElevatedPrivilege(
  supabaseAdmin: SupabaseClient,
  profileId: string,
  roleMap: Map<string, RoleRow>,
  todayIso: string,
): Promise<boolean> {
  const superAdminRoleId = roleMap.get('super_admin')?.id ?? null;

  const [assignRes, memRes] = await Promise.all([
    superAdminRoleId
      ? supabaseAdmin
          .from('user_role_assignments')
          .select('id, profile_id, role_id, scope_type, scope_id, effective_from, effective_to, is_active')
          .eq('profile_id', profileId)
          .eq('role_id', superAdminRoleId)
          .eq('scope_type', 'global')
          .eq('is_active', true)
      : Promise.resolve({ data: [] as RoleAssignmentRow[], error: null }),
    supabaseAdmin
      .from('user_company_memberships')
      .select('id')
      .eq('profile_id', profileId)
      .eq('membership_role', 'group_admin')
      .eq('is_active', true)
      .is('revoked_at', null)
      .limit(1),
  ]);

  const isSuperAdmin = ((assignRes.data ?? []) as RoleAssignmentRow[]).some((a) =>
    isAssignmentEffectiveOn(a, todayIso),
  );
  const isGroupAdmin = (memRes.data ?? []).length > 0;
  return isSuperAdmin || isGroupAdmin;
}

async function syncCompanyMembershipAndRbacRole(
  supabaseAdmin: SupabaseClient,
  input: {
    profileId: string;
    companyId: string;
    role: AssignableRole;
    actorId: string;
    roleMap: Map<string, RoleRow>;
    todayIso: string;
  },
): Promise<void> {
  const { profileId, companyId, role, actorId, roleMap, todayIso } = input;
  const companyAdminRole = roleMap.get('company_admin');
  const employeeSelfRole = roleMap.get('employee_self');
  if (!companyAdminRole || !employeeSelfRole) {
    throw new Error('Katalog peran RBAC (company_admin/employee_self) belum tersedia.');
  }

  // 1. Check existing memberships to preserve default company flag cleanly
  const { data: existingMems, error: memFetchErr } = await supabaseAdmin
    .from('user_company_memberships')
    .select('id, company_id, is_default')
    .eq('profile_id', profileId);
  if (memFetchErr) {
    throw new Error('Gagal membaca keanggotaan perusahaan target.');
  }
  const existingList = (existingMems ?? []) as Array<{
    id: string;
    company_id: string;
    is_default: boolean;
  }>;
  const currentForCompany = existingList.find((m) => m.company_id === companyId);
  const hasAnyDefault = existingList.some((m) => m.is_default);
  const isDefault = currentForCompany ? currentForCompany.is_default : !hasAnyDefault;

  const targetMembershipRole = role === 'company_admin' ? 'company_admin' : 'member';

  const { error: upsertMemErr } = await supabaseAdmin
    .from('user_company_memberships')
    .upsert(
      {
        profile_id: profileId,
        company_id: companyId,
        membership_role: targetMembershipRole,
        is_default: isDefault,
        is_active: true,
        revoked_at: null,
        revoke_reason: null,
        created_by: actorId,
      },
      { onConflict: 'profile_id,company_id' },
    );
  if (upsertMemErr) {
    throw new Error('Gagal menyinkronkan keanggotaan perusahaan.');
  }

  // 2. Sync company-scoped RBAC role assignments without violating ura_no_duplicate_overlap
  const { data: scopedAssignments, error: scopedErr } = await supabaseAdmin
    .from('user_role_assignments')
    .select('id, profile_id, role_id, scope_type, scope_id, effective_from, effective_to, is_active')
    .eq('profile_id', profileId)
    .eq('scope_type', 'company')
    .eq('scope_id', companyId)
    .eq('is_active', true);
  if (scopedErr) {
    throw new Error('Gagal membaca penugasan peran RBAC target.');
  }

  const activeScoped = (scopedAssignments ?? []) as RoleAssignmentRow[];

  if (role === 'company_admin') {
    const alreadyHasCompanyAdmin = activeScoped.some(
      (a) => a.role_id === companyAdminRole.id && isAssignmentEffectiveOn(a, todayIso),
    );
    if (!alreadyHasCompanyAdmin) {
      // Deactivate any future/overlapping company_admin rows on the same scope before inserting
      const staleCompanyAdminIds = activeScoped
        .filter((a) => a.role_id === companyAdminRole.id)
        .map((a) => a.id);
      if (staleCompanyAdminIds.length > 0) {
        const { error: deactErr } = await supabaseAdmin
          .from('user_role_assignments')
          .update({ is_active: false })
          .in('id', staleCompanyAdminIds);
        if (deactErr) {
          throw new Error('Gagal memperbarui penugasan peran company_admin.');
        }
      }

      const { error: insertErr } = await supabaseAdmin
        .from('user_role_assignments')
        .insert({
          profile_id: profileId,
          role_id: companyAdminRole.id,
          scope_type: 'company',
          scope_id: companyId,
          company_id: companyId,
          effective_from: todayIso,
          effective_to: null,
          assigned_by: actorId,
          note: 'Sinkronisasi peran via admin-account-lifecycle',
          is_active: true,
        });
      if (insertErr) {
        throw new Error('Gagal menyimpan peran Admin Perusahaan.');
      }
    }
  } else {
    // Demote to employee: deactivate company-scoped company_admin assignments on target company
    const companyAdminIds = activeScoped
      .filter((a) => a.role_id === companyAdminRole.id)
      .map((a) => a.id);
    if (companyAdminIds.length > 0) {
      const { error: revokeErr } = await supabaseAdmin
        .from('user_role_assignments')
        .update({ is_active: false })
        .in('id', companyAdminIds);
      if (revokeErr) {
        throw new Error('Gagal mencabut peran Admin Perusahaan.');
      }
    }

    // Ensure active employee_self assignment exists on target company
    const alreadyHasEmployeeSelf = activeScoped.some(
      (a) => a.role_id === employeeSelfRole.id && isAssignmentEffectiveOn(a, todayIso),
    );
    if (!alreadyHasEmployeeSelf) {
      const staleSelfIds = activeScoped
        .filter((a) => a.role_id === employeeSelfRole.id)
        .map((a) => a.id);
      if (staleSelfIds.length > 0) {
        await supabaseAdmin
          .from('user_role_assignments')
          .update({ is_active: false })
          .in('id', staleSelfIds);
      }

      const { error: insertSelfErr } = await supabaseAdmin
        .from('user_role_assignments')
        .insert({
          profile_id: profileId,
          role_id: employeeSelfRole.id,
          scope_type: 'company',
          scope_id: companyId,
          company_id: companyId,
          effective_from: todayIso,
          effective_to: null,
          assigned_by: actorId,
          note: 'Sinkronisasi peran via admin-account-lifecycle',
          is_active: true,
        });
      if (insertSelfErr) {
        throw new Error('Gagal menyimpan peran Karyawan.');
      }
    }
  }
}

async function rollbackProvisionedUser(
  supabaseAdmin: SupabaseClient,
  newUserId: string,
  employeeId: string,
): Promise<void> {
  // Clean up ON DELETE RESTRICT references in reverse dependency order before deleting Auth user
  await supabaseAdmin.from('user_role_assignments').delete().eq('profile_id', newUserId);
  await supabaseAdmin
    .from('employees')
    .update({ profile_id: null })
    .eq('id', employeeId)
    .eq('profile_id', newUserId);
  await supabaseAdmin.from('user_company_memberships').delete().eq('profile_id', newUserId);
  await supabaseAdmin.from('profiles').delete().eq('id', newUserId);
  await supabaseAdmin.auth.admin.deleteUser(newUserId);
}

async function handleListAccountStatuses(
  req: Request,
  supabaseAdmin: SupabaseClient,
  company: CompanyRow,
  roleMap: Map<string, RoleRow>,
  todayIso: string,
): Promise<Response> {
  const { data: empRows, error: empErr } = await supabaseAdmin
    .from('employees')
    .select('profile_id')
    .eq('company_id', company.id)
    .not('profile_id', 'is', null);

  if (empErr) {
    return jsonResponse(req, 500, { error: 'Gagal memuat daftar akun karyawan perusahaan.' });
  }

  const userIds = Array.from(
    new Set(
      ((empRows ?? []) as Array<{ profile_id: string | null }>)
        .map((r) => r.profile_id)
        .filter((id): id is string => Boolean(id)),
    ),
  );

  if (userIds.length === 0) {
    return jsonResponse(req, 200, {});
  }

  const statuses: Record<string, AccountStatusEntry> = {};
  const nowMs = Date.now();
  const BATCH_SIZE = 5;

  for (let i = 0; i < userIds.length; i += BATCH_SIZE) {
    const chunk = userIds.slice(i, i + BATCH_SIZE);
    const results = await Promise.all(
      chunk.map(async (uid) => {
        const [authRes, effectiveRole] = await Promise.all([
          supabaseAdmin.auth.admin.getUserById(uid),
          resolveProfileEffectiveRole(supabaseAdmin, uid, company, roleMap, todayIso),
        ]);
        if (authRes.error || !authRes.data.user) {
          return null;
        }
        const authUser = authRes.data.user;
        const bannedUntil =
          typeof authUser.banned_until === 'string' && authUser.banned_until.length > 0
            ? authUser.banned_until
            : null;
        const isSuspended = Boolean(bannedUntil && Date.parse(bannedUntil) > nowMs);
        const meta = (authUser.user_metadata ?? {}) as Record<string, unknown>;

        return {
          uid,
          entry: {
            email: authUser.email ?? '',
            is_suspended: isSuspended,
            banned_until: bannedUntil,
            last_sign_in_at: authUser.last_sign_in_at ?? null,
            must_change_password: meta.must_change_password === true,
            role: effectiveRole,
          } satisfies AccountStatusEntry,
        };
      }),
    );

    for (const item of results) {
      if (item) {
        statuses[item.uid] = item.entry;
      }
    }
  }

  return jsonResponse(req, 200, statuses);
}

async function handleProvisionAccount(
  req: Request,
  supabaseAdmin: SupabaseClient,
  callerId: string,
  company: CompanyRow,
  body: RequestBody,
  roleMap: Map<string, RoleRow>,
  todayIso: string,
): Promise<Response> {
  const employeeId = parseUuid(body.employee_id);
  if (!employeeId) {
    return jsonResponse(req, 400, { error: 'Parameter employee_id tidak valid.' });
  }

  const rawEmail = typeof body.email === 'string' ? body.email.trim().toLowerCase() : '';
  if (!EMAIL_REGEX.test(rawEmail) || rawEmail.length > 254) {
    return jsonResponse(req, 400, { error: 'Format alamat email tidak valid.' });
  }

  const role = parseAssignableRole(body.role);
  if (!role) {
    return jsonResponse(req, 400, {
      error: "Peran target hanya diperbolehkan 'employee' atau 'company_admin'.",
    });
  }

  const { data: empData, error: empErr } = await supabaseAdmin
    .from('employees')
    .select('id, company_id, profile_id, full_name, status')
    .eq('id', employeeId)
    .eq('company_id', company.id)
    .maybeSingle();

  if (empErr || !empData) {
    return jsonResponse(req, 404, { error: 'Karyawan tidak ditemukan pada perusahaan ini.' });
  }
  const employee = empData as EmployeeRow;

  if (employee.profile_id) {
    return jsonResponse(req, 409, { error: 'Karyawan ini sudah memiliki akun login.' });
  }
  if (employee.status !== 'active') {
    return jsonResponse(req, 400, {
      error: 'Hanya karyawan berstatus aktif yang dapat dibuatkan akun login.',
    });
  }

  const temporaryPassword = generateTemporaryPassword(12);

  const { data: createdData, error: createErr } = await supabaseAdmin.auth.admin.createUser({
    email: rawEmail,
    password: temporaryPassword,
    email_confirm: true,
    user_metadata: {
      full_name: employee.full_name,
      must_change_password: true,
    },
  });

  if (createErr || !createdData.user) {
    const errMsg = (createErr?.message ?? '').toLowerCase();
    if (
      errMsg.includes('already been registered') ||
      errMsg.includes('already registered') ||
      errMsg.includes('already exists') ||
      errMsg.includes('duplicate') ||
      errMsg.includes('email_exists')
    ) {
      return jsonResponse(req, 409, { error: 'Email sudah digunakan oleh akun lain.' });
    }
    return jsonResponse(req, 400, {
      error: 'Gagal membuat akun login pada layanan autentikasi.',
    });
  }

  const newUserId = createdData.user.id;

  try {
    // 1. Ensure profile exists with employee role & active company set (keeps ESS + payroll eligible)
    const { error: profErr } = await supabaseAdmin.from('profiles').upsert(
      {
        id: newUserId,
        role: 'employee',
        active_company_id: company.id,
      },
      { onConflict: 'id' },
    );
    if (profErr) {
      throw new Error('Gagal menyinkronkan profil pengguna.');
    }

    // 2. Sync company membership & company-scoped RBAC role BEFORE/WITH employee link
    await syncCompanyMembershipAndRbacRole(supabaseAdmin, {
      profileId: newUserId,
      companyId: company.id,
      role,
      actorId: callerId,
      roleMap,
      todayIso,
    });

    // 3. Atomically link employees.profile_id only if still null (anti-race condition)
    const { data: linkedRows, error: linkErr } = await supabaseAdmin
      .from('employees')
      .update({ profile_id: newUserId })
      .eq('id', employee.id)
      .eq('company_id', company.id)
      .is('profile_id', null)
      .select('id');

    if (linkErr || !linkedRows || linkedRows.length === 0) {
      await rollbackProvisionedUser(supabaseAdmin, newUserId, employee.id);
      return jsonResponse(req, 409, { error: 'Karyawan ini sudah memiliki akun login.' });
    }
  } catch (syncErr) {
    await rollbackProvisionedUser(supabaseAdmin, newUserId, employee.id);
    const message =
      syncErr instanceof Error ? syncErr.message : 'Gagal menyinkronkan data akun ke database.';
    return jsonResponse(req, 500, { error: message });
  }

  return jsonResponse(req, 200, {
    user_id: newUserId,
    email: rawEmail,
    temporary_password: temporaryPassword,
    role,
  });
}

async function resolveTargetEmployeeAccount(
  supabaseAdmin: SupabaseClient,
  companyId: string,
  employeeId: string,
): Promise<{ employee: EmployeeRow; targetUserId: string } | { status: number; error: string }> {
  const { data, error } = await supabaseAdmin
    .from('employees')
    .select('id, company_id, profile_id, full_name, status')
    .eq('id', employeeId)
    .eq('company_id', companyId)
    .maybeSingle();

  if (error || !data) {
    return { status: 404, error: 'Karyawan tidak ditemukan pada perusahaan ini.' };
  }
  const employee = data as EmployeeRow;
  if (!employee.profile_id) {
    return { status: 400, error: 'Karyawan ini belum memiliki akun login.' };
  }
  return { employee, targetUserId: employee.profile_id };
}

async function handleResetPassword(
  req: Request,
  supabaseAdmin: SupabaseClient,
  callerId: string,
  callerTier: CallerTier,
  company: CompanyRow,
  body: RequestBody,
  roleMap: Map<string, RoleRow>,
  todayIso: string,
): Promise<Response> {
  const employeeId = parseUuid(body.employee_id);
  if (!employeeId) {
    return jsonResponse(req, 400, { error: 'Parameter employee_id tidak valid.' });
  }

  const resolved = await resolveTargetEmployeeAccount(supabaseAdmin, company.id, employeeId);
  if ('error' in resolved) {
    return jsonResponse(req, resolved.status, { error: resolved.error });
  }

  const { targetUserId } = resolved;
  if (targetUserId === callerId) {
    return jsonResponse(req, 403, {
      error:
        'Untuk mencegah penguncian akun sendiri, Anda tidak dapat mereset kata sandi akun Anda sendiri melalui menu ini.',
    });
  }

  if (callerTier === 'company_admin' || callerTier === 'group_admin') {
    const elevated = await hasProtectedElevatedPrivilege(
      supabaseAdmin,
      targetUserId,
      roleMap,
      todayIso,
    );
    if (elevated) {
      return jsonResponse(req, 403, {
        error:
          callerTier === 'group_admin'
            ? 'Admin Grup tidak diperbolehkan mereset kata sandi akun Global Super Admin atau sesama Admin Grup.'
            : 'Admin Perusahaan tidak diperbolehkan mereset kata sandi akun Group/Super Admin.',
      });
    }
  }

  const { data: existingAuth, error: getErr } =
    await supabaseAdmin.auth.admin.getUserById(targetUserId);
  if (getErr || !existingAuth.user) {
    return jsonResponse(req, 404, { error: 'Akun autentikasi karyawan tidak ditemukan.' });
  }

  const temporaryPassword = generateTemporaryPassword(12);
  const existingMeta = (existingAuth.user.user_metadata ?? {}) as Record<string, unknown>;

  const { error: updErr } = await supabaseAdmin.auth.admin.updateUserById(targetUserId, {
    password: temporaryPassword,
    user_metadata: {
      ...existingMeta,
      must_change_password: true,
    },
  });

  if (updErr) {
    return jsonResponse(req, 500, { error: 'Gagal memperbarui kata sandi sementara.' });
  }

  return jsonResponse(req, 200, {
    user_id: targetUserId,
    email: existingAuth.user.email ?? '',
    temporary_password: temporaryPassword,
  });
}

async function handleSetAccountStatus(
  req: Request,
  supabaseAdmin: SupabaseClient,
  callerId: string,
  callerTier: CallerTier,
  company: CompanyRow,
  body: RequestBody,
  roleMap: Map<string, RoleRow>,
  todayIso: string,
): Promise<Response> {
  const employeeId = parseUuid(body.employee_id);
  if (!employeeId) {
    return jsonResponse(req, 400, { error: 'Parameter employee_id tidak valid.' });
  }
  if (typeof body.suspended !== 'boolean') {
    return jsonResponse(req, 400, { error: 'Parameter suspended harus berupa boolean.' });
  }

  const resolved = await resolveTargetEmployeeAccount(supabaseAdmin, company.id, employeeId);
  if ('error' in resolved) {
    return jsonResponse(req, resolved.status, { error: resolved.error });
  }

  const { targetUserId } = resolved;
  if (targetUserId === callerId) {
    return jsonResponse(req, 403, {
      error:
        'Untuk mencegah penguncian akun sendiri, Anda tidak dapat menangguhkan akun Anda sendiri.',
    });
  }

  if (callerTier === 'company_admin' || callerTier === 'group_admin') {
    const elevated = await hasProtectedElevatedPrivilege(
      supabaseAdmin,
      targetUserId,
      roleMap,
      todayIso,
    );
    if (elevated) {
      return jsonResponse(req, 403, {
        error:
          callerTier === 'group_admin'
            ? 'Admin Grup tidak diperbolehkan mengubah status akun Global Super Admin atau sesama Admin Grup.'
            : 'Admin Perusahaan tidak diperbolehkan mengubah status akun Group/Super Admin.',
      });
    }
  }

  const suspended = body.suspended;
  const { error: updErr } = await supabaseAdmin.auth.admin.updateUserById(targetUserId, {
    ban_duration: suspended ? '876000h' : 'none',
  });

  if (updErr) {
    return jsonResponse(req, 500, { error: 'Gagal memperbarui status penangguhan akun.' });
  }

  let sessionsRevoked = 0;
  if (suspended) {
    // Note: supabaseAdmin.auth.admin.signOut(jwt, 'global') requires the target's JWT
    // (not user_id). Revoke all active auth.sessions & auth.refresh_tokens globally via
    // service_role-only RPC so active sessions & refresh tokens are invalidated immediately.
    const { data: revokedCount, error: revokeErr } = await supabaseAdmin.rpc(
      'internal_revoke_user_sessions',
      { p_user_id: targetUserId },
    );
    if (revokeErr) {
      return jsonResponse(req, 500, {
        error: 'Akun ditangguhkan, namun gagal mencabut seluruh sesi aktif secara global.',
      });
    }
    sessionsRevoked = typeof revokedCount === 'number' ? revokedCount : 0;
  }

  return jsonResponse(req, 200, {
    user_id: targetUserId,
    is_suspended: suspended,
    sessions_revoked: sessionsRevoked,
  });
}

async function handleUpdateAccountRole(
  req: Request,
  supabaseAdmin: SupabaseClient,
  callerId: string,
  company: CompanyRow,
  body: RequestBody,
  roleMap: Map<string, RoleRow>,
  todayIso: string,
): Promise<Response> {
  const employeeId = parseUuid(body.employee_id);
  if (!employeeId) {
    return jsonResponse(req, 400, { error: 'Parameter employee_id tidak valid.' });
  }

  const role = parseAssignableRole(body.role);
  if (!role) {
    return jsonResponse(req, 400, {
      error: "Peran target hanya diperbolehkan 'employee' atau 'company_admin'.",
    });
  }

  const resolved = await resolveTargetEmployeeAccount(supabaseAdmin, company.id, employeeId);
  if ('error' in resolved) {
    return jsonResponse(req, resolved.status, { error: resolved.error });
  }

  const { targetUserId } = resolved;
  if (targetUserId === callerId) {
    return jsonResponse(req, 403, {
      error:
        'Untuk mencegah penguncian akun sendiri, Anda tidak dapat mengubah peran akun Anda sendiri melalui menu ini.',
    });
  }

  // Never overwrite or downgrade global_super_admin or group_admin accounts
  const isProtectedElevated = await hasProtectedElevatedPrivilege(
    supabaseAdmin,
    targetUserId,
    roleMap,
    todayIso,
  );
  if (isProtectedElevated) {
    return jsonResponse(req, 403, {
      error:
        'Akun dengan peran Global Super Admin atau Group Admin tidak dapat diubah melalui endpoint ini.',
    });
  }

  try {
    await syncCompanyMembershipAndRbacRole(supabaseAdmin, {
      profileId: targetUserId,
      companyId: company.id,
      role,
      actorId: callerId,
      roleMap,
      todayIso,
    });

    await supabaseAdmin
      .from('profiles')
      .update({ active_company_id: company.id })
      .eq('id', targetUserId)
      .is('active_company_id', null);
  } catch (syncErr) {
    const message =
      syncErr instanceof Error ? syncErr.message : 'Gagal menyinkronkan perubahan peran akun.';
    return jsonResponse(req, 500, { error: message });
  }

  return jsonResponse(req, 200, {
    user_id: targetUserId,
    role,
  });
}

Deno.serve(async (req: Request): Promise<Response> => {
  // 1. CORS preflight
  if (req.method === 'OPTIONS') {
    return new Response(null, {
      status: 204,
      headers: buildCorsHeaders(req),
    });
  }

  if (req.method !== 'POST') {
    return jsonResponse(req, 405, { error: 'Metode HTTP tidak didukung. Gunakan POST.' });
  }

  const supabaseUrl = Deno.env.get('SUPABASE_URL');
  const supabaseAnonKey = Deno.env.get('SUPABASE_ANON_KEY');
  const supabaseServiceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');

  if (!supabaseUrl || !supabaseAnonKey || !supabaseServiceRoleKey) {
    return jsonResponse(req, 500, { error: 'Konfigurasi lingkungan Edge Function belum lengkap.' });
  }

  // 2. Mandatory Zero-Trust Bearer JWT verification
  const authHeader = req.headers.get('Authorization') ?? '';
  const bearerMatch = /^Bearer\s+(.+)$/i.exec(authHeader.trim());
  const token = bearerMatch?.[1]?.trim() ?? '';
  if (!token) {
    return jsonResponse(req, 401, { error: 'Autentikasi diperlukan (Bearer token tidak ditemukan).' });
  }

  const supabaseUser = createClient(supabaseUrl, supabaseAnonKey, {
    global: {
      headers: {
        Authorization: authHeader,
      },
    },
    auth: {
      persistSession: false,
      autoRefreshToken: false,
    },
  });

  const { data: userData, error: authErr } = await supabaseUser.auth.getUser(token);
  if (authErr || !userData.user) {
    return jsonResponse(req, 401, { error: 'Sesi login tidak valid atau telah kedaluwarsa.' });
  }
  if (isUserBanned(userData.user.banned_until)) {
    return jsonResponse(req, 403, {
      code: 'ACCOUNT_SUSPENDED',
      error: 'Akun Anda sedang ditangguhkan oleh admin. Hubungi HR untuk informasi lebih lanjut.',
    });
  }
  const callerId = userData.user.id;

  // 3. Parse request JSON payload
  let body: RequestBody;
  try {
    const parsed: unknown = await req.json();
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return jsonResponse(req, 400, { error: 'Payload JSON tidak valid.' });
    }
    body = parsed as RequestBody;
  } catch {
    return jsonResponse(req, 400, { error: 'Format body JSON tidak valid.' });
  }

  const action = typeof body.action === 'string' ? body.action.trim() : '';
  const companyId = parseUuid(body.company_id);
  if (!companyId) {
    return jsonResponse(req, 400, { error: 'Parameter company_id wajib berupa UUID yang valid.' });
  }

  const supabaseAdmin = createClient(supabaseUrl, supabaseServiceRoleKey, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
    },
  });

  try {
    const [adminCallerRes, company, roleMap] = await Promise.all([
      supabaseAdmin.auth.admin.getUserById(callerId),
      getActiveCompany(supabaseAdmin, companyId),
      getRoleMap(supabaseAdmin),
    ]);
    if (adminCallerRes.error || !adminCallerRes.data.user) {
      return jsonResponse(req, 401, {
        error: 'Sesi login tidak valid atau telah kedaluwarsa.',
      });
    }
    if (isUserBanned(adminCallerRes.data.user.banned_until)) {
      return jsonResponse(req, 403, {
        code: 'ACCOUNT_SUSPENDED',
        error: 'Akun Anda sedang ditangguhkan oleh admin. Hubungi HR untuk informasi lebih lanjut.',
      });
    }
    if (!company) {
      return jsonResponse(req, 404, { error: 'Perusahaan tidak ditemukan atau tidak aktif.' });
    }

    const todayIso = getTodayWitaISO();

    const callerTier = await verifyCallerAdminTier(
      supabaseAdmin,
      callerId,
      company,
      roleMap,
      todayIso,
    );
    if (!callerTier) {
      return jsonResponse(req, 403, {
        error: 'Anda tidak memiliki hak akses Admin aktif untuk mengelola akun pada perusahaan ini.',
      });
    }

    switch (action) {
      case 'list_account_statuses':
        return await handleListAccountStatuses(req, supabaseAdmin, company, roleMap, todayIso);
      case 'provision_account':
        return await handleProvisionAccount(
          req,
          supabaseAdmin,
          callerId,
          company,
          body,
          roleMap,
          todayIso,
        );
      case 'reset_password':
        return await handleResetPassword(
          req,
          supabaseAdmin,
          callerId,
          callerTier,
          company,
          body,
          roleMap,
          todayIso,
        );
      case 'set_account_status':
        return await handleSetAccountStatus(
          req,
          supabaseAdmin,
          callerId,
          callerTier,
          company,
          body,
          roleMap,
          todayIso,
        );
      case 'update_account_role':
        return await handleUpdateAccountRole(
          req,
          supabaseAdmin,
          callerId,
          company,
          body,
          roleMap,
          todayIso,
        );
      default:
        return jsonResponse(req, 400, {
          error: 'Aksi tidak dikenali. Gunakan salah satu dari 5 aksi lifecycle akun.',
        });
    }
  } catch {
    return jsonResponse(req, 500, {
      error: 'Terjadi kesalahan internal saat memproses permintaan akun.',
    });
  }
});
