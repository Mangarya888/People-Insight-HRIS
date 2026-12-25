/**
 * PeopleInsight — Idempotent Local Demo User Provisioning Script (AUTH-02 / DEF-G9.3-17)
 * --------------------------------------------------------------------------------------
 * HANYA dijalankan secara lokal oleh pemilik proyek.
 * Jangan pernah menyimpan SUPABASE_SERVICE_ROLE_KEY atau password di Git/Vite.
 *
 * Fitur pasca-G9.3H (kompatibel migrasi 0001-0023):
 *   1. Idempoten: memeriksa user Auth yang sudah terdaftar sebelum createUser.
 *   2. Mengatur profiles.role ('admin' vs 'employee') dan active_company_id = PI-HQ (jika NULL).
 *   3. Membuat user_company_memberships pada default PI-HQ ('00000000-0000-4000-8000-000000000010')
 *      sehingga 4 akun employee langsung muncul pada dropdown /admin/employees
 *      (admin_list_provisioned_profiles) tanpa melanggar isolasi multi-company (0019/0020).
 *      Menggunakan ignoreDuplicates agar revokasi manual atau peran yang ditingkatkan tidak tertimpa.
 *   4. Opsional: set DEMO_AUTO_LINK_EMPLOYEES=true untuk menautkan DEMO_EMP1..4 ke PI-001..PI-004
 *      secara idempoten (hanya jika employees.profile_id masih NULL).
 *
 * Contoh penggunaan di PowerShell lokal:
 *   $env:SUPABASE_URL="http://127.0.0.1:54321"
 *   $env:SUPABASE_SERVICE_ROLE_KEY="<local-service-role-key>"
 *   $env:DEMO_ADMIN_EMAIL="admin@perusahaan-demo.id"
 *   $env:DEMO_ADMIN_PASSWORD="<password-unik>"
 *   ... (DEMO_EMP1..4_EMAIL & DEMO_EMP1..4_PASSWORD)
 *   node scripts/provision_demo_users.mjs
 */

import { createClient } from '@supabase/supabase-js';

const PI_HQ_COMPANY_ID = '00000000-0000-4000-8000-000000000010';
const url = process.env.SUPABASE_URL;
const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
const autoLinkEmployees =
  String(process.env.DEMO_AUTO_LINK_EMPLOYEES ?? 'false').toLowerCase() === 'true';

if (!url || !serviceRoleKey) {
  console.error(
    'Error: SUPABASE_URL dan SUPABASE_SERVICE_ROLE_KEY wajib diset di environment lokal.',
  );
  process.exit(1);
}

const accounts = [
  {
    role: 'admin',
    membershipRole: 'company_admin',
    employeeCode: null,
    email: process.env.DEMO_ADMIN_EMAIL?.trim(),
    password: process.env.DEMO_ADMIN_PASSWORD,
  },
  {
    role: 'employee',
    membershipRole: 'member',
    employeeCode: 'PI-001',
    email: process.env.DEMO_EMP1_EMAIL?.trim(),
    password: process.env.DEMO_EMP1_PASSWORD,
  },
  {
    role: 'employee',
    membershipRole: 'member',
    employeeCode: 'PI-002',
    email: process.env.DEMO_EMP2_EMAIL?.trim(),
    password: process.env.DEMO_EMP2_PASSWORD,
  },
  {
    role: 'employee',
    membershipRole: 'member',
    employeeCode: 'PI-003',
    email: process.env.DEMO_EMP3_EMAIL?.trim(),
    password: process.env.DEMO_EMP3_PASSWORD,
  },
  {
    role: 'employee',
    membershipRole: 'member',
    employeeCode: 'PI-004',
    email: process.env.DEMO_EMP4_EMAIL?.trim(),
    password: process.env.DEMO_EMP4_PASSWORD,
  },
];

const missing = accounts.filter((a) => !a.email || !a.password);
if (missing.length > 0) {
  console.error(
    'Error: Set DEMO_ADMIN_EMAIL/PASSWORD dan DEMO_EMP1..4_EMAIL/PASSWORD di environment lokal.',
  );
  process.exit(1);
}

const supabase = createClient(url, serviceRoleKey, {
  auth: { autoRefreshToken: false, persistSession: false },
});

// Verify PI-HQ exists before provisioning memberships
const { data: hqCompany, error: hqErr } = await supabase
  .from('companies')
  .select('id, code')
  .eq('id', PI_HQ_COMPANY_ID)
  .maybeSingle();

if (hqErr || !hqCompany) {
  console.error(
    'Error: Perusahaan default PI-HQ belum ditemukan. Pastikan migrasi 0001-0023 sudah diterapkan.',
    hqErr?.message ?? '',
  );
  process.exit(1);
}

// Fetch existing Auth users for idempotent reconciliation
const existingByEmail = new Map();
let page = 1;
while (true) {
  const { data: listData, error: listErr } = await supabase.auth.admin.listUsers({
    page,
    perPage: 200,
  });
  if (listErr) {
    console.error('Gagal membaca daftar user Auth:', listErr.message);
    process.exit(1);
  }
  const users = listData?.users ?? [];
  for (const u of users) {
    if (u.email) existingByEmail.set(u.email.toLowerCase(), u);
  }
  if (users.length < 200) break;
  page += 1;
}

let failedCount = 0;

for (const acc of accounts) {
  const emailKey = acc.email.toLowerCase();
  let user = existingByEmail.get(emailKey);
  let statusLabel = 'existing';

  if (!user) {
    const { data, error } = await supabase.auth.admin.createUser({
      email: acc.email,
      password: acc.password,
      email_confirm: true,
    });

    if (error || !data.user) {
      console.error(`Gagal membuat ${acc.email}:`, error?.message ?? 'unknown error');
      failedCount += 1;
      continue;
    }
    user = data.user;
    statusLabel = 'created';
  }

  // Ensure profile exists and role is synchronized
  const { error: profileUpsertErr } = await supabase.from('profiles').upsert(
    {
      id: user.id,
      role: acc.role,
    },
    { onConflict: 'id' },
  );
  if (profileUpsertErr) {
    console.error(`Gagal menyinkronkan profil untuk ${acc.email}:`, profileUpsertErr.message);
    failedCount += 1;
    continue;
  }

  // Provision PI-HQ company membership idempotently (ignoreDuplicates preserves manual revocations/upgrades)
  const { error: memErr } = await supabase.from('user_company_memberships').upsert(
    {
      profile_id: user.id,
      company_id: PI_HQ_COMPANY_ID,
      membership_role: acc.membershipRole,
      is_default: true,
      is_active: true,
    },
    { onConflict: 'profile_id,company_id', ignoreDuplicates: true },
  );
  if (memErr) {
    console.error(`Gagal membuat keanggotaan PI-HQ untuk ${acc.email}:`, memErr.message);
    failedCount += 1;
    continue;
  }

  // Set default active_company_id = PI-HQ ONLY when currently NULL
  const { error: activeCoErr } = await supabase
    .from('profiles')
    .update({ active_company_id: PI_HQ_COMPANY_ID })
    .eq('id', user.id)
    .is('active_company_id', null);
  if (activeCoErr) {
    console.error(`Gagal menyetel active_company_id untuk ${acc.email}:`, activeCoErr.message);
    failedCount += 1;
    continue;
  }

  // Optional idempotent auto-linking for automated local E2E (only when profile_id IS NULL)
  let linkNote = '';
  if (autoLinkEmployees && acc.employeeCode) {
    const { data: linkedEmp, error: linkErr } = await supabase
      .from('employees')
      .update({ profile_id: user.id })
      .eq('company_id', PI_HQ_COMPANY_ID)
      .eq('employee_code', acc.employeeCode)
      .is('profile_id', null)
      .select('employee_code')
      .maybeSingle();

    if (linkErr) {
      console.error(`Gagal menautkan ${acc.email} ke ${acc.employeeCode}:`, linkErr.message);
      failedCount += 1;
      continue;
    }
    linkNote = linkedEmp ? ` [linked -> ${linkedEmp.employee_code}]` : ` [${acc.employeeCode} already linked/absent]`;
  }

  console.log(
    `OK (${statusLabel}, ${acc.role}, PI-HQ:${acc.membershipRole}): ${acc.email} -> ${user.id}${linkNote}`,
  );
}

if (failedCount > 0) {
  console.error(`Selesai dengan ${failedCount} kegagalan.`);
  process.exit(1);
}
console.log('Seluruh 5 akun demo berhasil diprovision secara idempoten pada PI-HQ.');
