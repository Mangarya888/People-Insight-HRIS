# AGENTS.md — PeopleInsight HRIS

## Source of Truth & Project Context
- Current production baseline: **PeopleInsight HRIS v3.1.0** (`React + Vite + strict TypeScript`, `Tailwind CSS`, `Recharts`, `jsPDF`, `Supabase Auth / PostgreSQL / private Storage / Deno Edge Functions`, `Vercel Hobby`).
- Read relevant specifications in `docs/` (`docs/PRD_PeopleInsight.md`, `docs/UI_UX.md`, and recent audit/spec docs) before editing code. Never invent missing business rules or silently change architecture.
- Maintain zero-budget infrastructure (`Rp0` paid add-ons, no extra servers, no metered AI calls, no paid SMTP or custom domains).

## Mandatory Engineering & Quality Gates
- **Wajib lolos `npm run check` sebelum setiap commit:** Jalankan `npm run check` (`npm run typecheck && npm run lint && npm test && npm run build`) dan pastikan lulus 100% (`0` error TypeScript, `0` error/warning ESLint, seluruh suite Vitest PASS, dan entry JS bundle `< 500 kB`). Jangan pernah mengubah ekspektasi test untuk menyembunyikan bug, dan jangan mengklaim lulus jika belum benar-benar dijalankan.
- **Zero `any` & Zero `console.log`:**
  - Dilarang menggunakan tipe `any` (baik eksplisit maupun implisit) pada kode TypeScript; gunakan tipe domain ketat, `unknown` dengan type guard, atau validasi `zod`.
  - Dilarang meninggalkan `console.log` (atau debug logging) di `src/` maupun `supabase/functions/`.
  - Dilarang memakai `window.alert()`, `window.confirm()`, `dangerouslySetInnerHTML`, atau `<iframe>` untuk pratinjau PDF (gunakan modal `<Modal>` aksesibel & pratinjau HTML responsif).
- **Commit Git kecil & atomik per fitur:**
  - Pecah pekerjaan menjadi commit kecil yang fokus pada **1 fitur atau 1 perbaikan** per commit menggunakan format Conventional Commits (mis. `feat(...)`, `fix(...)`, `refactor(...)`, `docs(...)`, `chore(...)`).
  - Jangan mencampur perubahan lintas modul yang tidak berkaitan dalam satu commit, jangan timpa pekerjaan lain, dan **jangan jalankan `git push`** kecuali diminta secara eksplisit oleh pengguna.

## Database, Supabase & Security Rules (Non-Negotiable)
- **100% RLS pada setiap tabel `public.*`:** Setiap tabel baru di migrasi Supabase wajib menjalankan `ALTER TABLE public.<nama_tabel> ENABLE ROW LEVEL SECURITY;` lengkap dengan policy akses yang memvalidasi `company_id` / kepemilikan / peran. Dilarang privileged direct write dari browser.
- **`SET search_path = ''` pada fungsi `SECURITY DEFINER`:** Setiap fungsi `SECURITY DEFINER` baru atau yang diperbarui di migrasi Supabase wajib menyertakan `SET search_path = ''` (dengan referensi skema eksplisit `public.*` / `auth.*`), melakukan `REVOKE ALL ON FUNCTION ... FROM PUBLIC, anon`, dan `GRANT EXECUTE ... TO authenticated` secara ketat serta validasi RBAC + `company_id` di sisi server.
- **Migrasi aditif & aman:** Jangan pernah mengubah file migrasi yang sudah diterapkan (`0001`–`0044`), jangan pernah `DROP` data/tabel historis atau mereset database remote tanpa persetujuan eksplisit pengguna.
- **Zero Secret Leak:** Public signup tetap nonaktif. Jangan pernah menanamkan `service_role` key, JWT, token, atau password di frontend, `VITE_*` env vars, Git, log, atau chat. `.env.example` hanya boleh berisi placeholder. Tidak ada bucket Storage publik (hanya signed URL berumur pendek).

## Operational & Domain Integrity
- **Multi-entity & Timezone/Currency:** Validasi absensi berbasis timestamp server & geofence pada zona waktu perusahaan aktif (`WIB`/`WITA`/`WIT`/`SGT`), unik per karyawan/hari kerja, dan pisahkan pelaporan multi-mata uang (`IDR` vs `SGD`) secara tegas.
- **Payroll:** Simulasi penggajian integer-safe dengan kunci status `Draft -> Final -> Paid` immutable; tidak ada transfer bank riil atau auto-deduct terselubung.
- **Dashboard & BI:** Semua metrik wajib bersumber dari query DB nyata atau fixture uji berlabel jelas; dilarang menyajikan angka mock sebagai data live.

## UI/UX & Anti-Slop Design Quality (Mandatory)
- Pertahankan palet **Prussian & Celadon** melalui CSS custom properties di `src/styles/index.css` (`0` hardcoded hex di `src/components/**/*.tsx`, `src/features/**/*.tsx`, dan `src/app/layouts/**/*.tsx`), tipografi self-hosted (`Plus Jakarta Sans` & `IBM Plex Mono`), dan ikon Lucide SVG (`0` emoji UI).
- Hindari pola AI-slop: gradien/glass dekoratif berlebihan, kartu bersarang, pil/badge berlebihan, filler copy, tombol inert, atau modul baru di luar kebutuhan operasional.
- Seluruh UI berbahasa Indonesia yang jelas, responsif (`0` horizontal overflow pada `1280×800`, `1366×768`, dan mobile ESS `390×844`), dan aksesibel. Laporkan status verifikasi (`PASS`/`FAIL`/`BLOCKED`) secara jujur berbasis bukti aktual.
