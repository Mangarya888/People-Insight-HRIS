/**
 * PeopleInsight — Local Demo User Provisioning Script (AUTH-02)
 * -------------------------------------------------------------
 * HANYA dijalankan secara lokal oleh pemilik proyek.
 * Jangan pernah menyimpan SUPABASE_SERVICE_ROLE_KEY atau password di Git/Vite.
 *
 * Contoh penggunaan di PowerShell lokal:
 *   $env:SUPABASE_URL="https://xxxx.supabase.co"
 *   $env:SUPABASE_SERVICE_ROLE_KEY="eyJ..."
 *   $env:DEMO_ADMIN_EMAIL="admin@perusahaan-demo.id"
 *   $env:DEMO_ADMIN_PASSWORD="<password-unik>"
 *   ... (atau lihat daftar env di bawah)
 *   node scripts/provision_demo_users.mjs
 */

import { createClient } from '@supabase/supabase-js';

const url = process.env.SUPABASE_URL;
const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;

if (!url || !serviceRoleKey) {
  console.error('Error: SUPABASE_URL dan SUPABASE_SERVICE_ROLE_KEY wajib diset di environment lokal.');
  process.exit(1);
}

const accounts = [
  {
    role: 'admin',
    email: process.env.DEMO_ADMIN_EMAIL,
    password: process.env.DEMO_ADMIN_PASSWORD,
  },
  {
    role: 'employee',
    email: process.env.DEMO_EMP1_EMAIL,
    password: process.env.DEMO_EMP1_PASSWORD,
  },
  {
    role: 'employee',
    email: process.env.DEMO_EMP2_EMAIL,
    password: process.env.DEMO_EMP2_PASSWORD,
  },
  {
    role: 'employee',
    email: process.env.DEMO_EMP3_EMAIL,
    password: process.env.DEMO_EMP3_PASSWORD,
  },
  {
    role: 'employee',
    email: process.env.DEMO_EMP4_EMAIL,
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

for (const acc of accounts) {
  const { data, error } = await supabase.auth.admin.createUser({
    email: acc.email,
    password: acc.password,
    email_confirm: true,
  });

  if (error) {
    console.error(`Gagal membuat ${acc.email}:`, error.message);
    continue;
  }

  if (acc.role === 'admin' && data.user) {
    const { error: roleErr } = await supabase
      .from('profiles')
      .update({ role: 'admin' })
      .eq('id', data.user.id);

    if (roleErr) {
      console.error(`Gagal set role admin untuk ${acc.email}:`, roleErr.message);
      continue;
    }
  }

  console.log(`Berhasil provision (${acc.role}): ${acc.email} -> ${data.user?.id}`);
}
