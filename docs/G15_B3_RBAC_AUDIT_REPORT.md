# G15-B.3 — Audit RBAC Enterprise

- **Tanggal:** 2026-12-21
- **Lingkungan:** Lokal terisolasi (`127.0.0.1:54321` / `127.0.0.1:54322`, PostgreSQL `17.12`, Docker `desktop-linux`, `linked_project = false`)
- **Migrasi:** `0001`–`0029` (khususnya `0029_g15b3_rbac_delegation_approval_hardening.sql`)
- **Anggaran Infrastruktur:** Rp0

## Kelas Bukti
- **PASS STATIC:** Review RLS, RPC `SECURITY DEFINER`, `search_path = ''`, `REVOKE/GRANT`, `npm run lint`, `npm run typecheck`.
- **PASS MOCKED UNIT TEST:** `25/25` file, `121/121` test Vitest (`g13c-rbac.test.tsx`, `g15b3-rbac-delegation-approval.test.tsx`, dll.).
- **PASS LIVE DATABASE:** `21/21` skrip SQL acceptance (`g15b3_rbac_delegation_approval_acceptance.sql`).
- **PASS AUTHENTICATED:** `35/35` pengujian 8 persona JWT + `ANON_KEY` (tanpa `service_role`).
- **PASS BROWSER E2E:** `J4`, `J5`, `J12`, `VQ_RBAC` pada Chrome `159.0.8154.112` (`1440/1280/768/390px`).
- **PERFORMANCE BENCHMARK:** `EXPLAIN (ANALYZE, BUFFERS)` sebelum/sesudah migrasi `0029`.

## Ringkasan Audit & Remediasi
1. **`DEF-G15B3-01` (P0 — CLOSED):** `admin_assign_user_role` sebelumnya memungkinkan pembajakan URA lintas perusahaan saat `p_id IS NOT NULL`, belum menegakkan *no-permission-expansion* bagi non-`super_admin`, serta mengosongkan `company_id` pada `rbac_audit_logs`. Diperbaiki di migrasi `0029`.
2. **`DEF-G15B3-08` (P1 — CLOSED):** `rbacSchemas.ts` & `RbacAssignmentDelegationPanels.tsx` sebelumnya menonaktifkan scope `company` (warisan pra-G14), dan `admin_list_rbac_overview` mengembalikan `scope_type` mentah. Diaktifkan scope `company` serta ditambahkan `scope_label` terbaca manusia dari 4 `LEFT JOIN`.
3. **`DEF-G15B3-10` (P2 — CLOSED):** `admin_list_rbac_overview` menghitung assignment/delegasi nonaktif pada `summary`, dan RLS `role_permissions_select_auth` belum mengizinkan admin ber-scope perusahaan. Diperbaiki di migrasi `0029`.
4. **`DEF-G15B3-15` (P2 — CLOSED):** `ProtectedRoute.tsx` me-remount halaman saat `refreshPermissions()` dijalankan di background (`permissionsLoading=true`), menghilangkan tab aktif dan notifikasi pada `AdminRbacPage`. Diperbaiki menjadi `if (loading || (permissionsLoading && !permissions))`.

## Matriks Scope & Otorisasi
- Global (`super_admin`), Perusahaan (`company_admin`), Unit Bisnis (`business_unit`), Departemen (`department`), Cabang (`branch`).
- Legacy admin fallback tetap aktif secara terisolasi pada perusahaan aktif (`active_company_id`).
- Anti-self-elevation dan anti-permission-expansion terverifikasi di PostgreSQL dan UI.

## Benchmark (`EXPLAIN (ANALYZE, BUFFERS)`)
- `has_operational_permission`: `2.841 ms` → `1.644 ms` (**-42.1%**).
- `admin_list_rbac_overview(100)`: `5.156 ms` → `5.212 ms` (kini mencakup 4 join label scope + filter aktif akurat).

> Catatan: Pengujian dilakukan sepenuhnya pada lingkungan lokal; belum membuktikan kesiapan produksi sebelum migrasi & UAT staging/cloud disetujui pemilik.
