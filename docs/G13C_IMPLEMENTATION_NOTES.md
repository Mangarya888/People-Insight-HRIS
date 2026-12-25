# G13C Implementation Notes — Advanced RBAC & Scope-Based Delegation

## 1. Ketergantungan Migrasi
- `0013_g13c_advanced_rbac.sql` bergantung pada baseline `0001`–`0006` (`profiles`, `employees`, `departments`, `today_wita()`, `is_admin()`, `is_active_employee()`, `set_updated_at()`) dan entitas organisasi G13B `0012` (`business_units`, `branches`, `departments.parent_department_id`).
- Menggunakan `btree_gist` (`CREATE EXTENSION IF NOT EXISTS btree_gist;`) untuk constraint anti-overlap `ura_no_duplicate_overlap` pada `user_role_assignments`.

## 2. Model Resolusi Izin & Legacy Admin Compatibility Fallback
- Kolom `profiles.role IN ('admin', 'employee')` serta rute dasar `ProtectedRoute` dan fungsi `is_admin()` untuk G1–G8/G13B dipertahankan penuh.
- Fungsi `profile_has_direct_permission()` mengevaluasi apakah seorang admin (`profiles.role = 'admin'`) telah memiliki baris eksplisit di `user_role_assignments`:
  - **Jika belum memiliki baris sama sekali:** Akun admin tersebut tetap memegang fallback `super_admin` (`max_rank = 100`) untuk seluruh izin terdaftar agar tidak terkunci keluar saat transisi.
  - **Jika sudah memiliki minimal 1 baris di `user_role_assignments`:** Akses dievaluasi murni berdasarkan assignment aktif dan tanggal efektifnya.
  - **Akun `employee` (`profiles.role = 'employee'`):** Tidak pernah memperoleh legacy admin fallback, dan selalu diwajibkan berstatus `active` di tabel `employees`.
- **Jalur Migrasi Legacy Admin ke RBAC Eksplisit:** Pemilik cukup membuka `/admin/access-control` → tab `Penugasan Role`, menetapkan role `super_admin` (scope `global`) pada akun admin utama terlebih dahulu sebelum menambahkan/mengatur assignment lain agar transisi berjalan mulus tanpa kehilangan akses.

## 3. Aturan Resolusi & Pewarisan Scope (`rbac_scope_covers`)
Karena `scope_id` bersifat polimorfik, `validate_rbac_scope(scope_type, scope_id)` memvalidasi referensi secara eksplisit di server terhadap tabel target:
- `global`: `scope_id` wajib `NULL`. Mencakup seluruh `global`, `company`, `business_unit`, `department`, dan `branch`.
- `company`: kontrak cadangan untuk aktivasi Multi-Company di masa depan (`to_regclass('public.companies') IS NULL` menolak assignment/delegasi baru saat ini tanpa merusak constraint enum tabel).
- `business_unit`: wajib merujuk baris valid di `business_units`. Mencakup unit bisnis tersebut dan seluruh departemen (serta sub-departemennya) yang tertaut ke `business_unit_id` tersebut; **tidak** otomatis memberikan akses ke cabang lain yang tidak tertaut.
- `department`: wajib merujuk baris valid di `departments`. Mencakup departemen tersebut dan seluruh sub-departemen turunannya via `WITH RECURSIVE`; **tidak** otomatis memberikan izin pada scope `branch`.
- `branch`: wajib merujuk baris valid di `branches`. Hanya mencakup cabang tersebut; **tidak** otomatis memberikan izin pada scope `department`.

## 4. Arsitektur Keamanan Delegasi & Audit Log
- `manage_permission_delegation` memeriksa langsung menggunakan `profile_has_direct_permission` (yang mengabaikan `permission_delegations`) sehingga:
  - Penerima delegasi tidak dapat mendelegasikan ulang izin delegasi (*no re-delegation*).
  - Delegator tidak dapat mendelegasikan izin atau scope yang melebihi hak langsungnya (*no permission expansion*).
  - Izin sensitif (`is_sensitive_delegation = true` seperti `access_control.manage`) ditolak kecuali diberi otorisasi eksplisit oleh otoritas tertinggi (`actor_max_rbac_rank = 100` dengan `p_allow_sensitive_delegation = true`).
  - Delegasi kedaluwarsa (`valid_until < now()`) atau dicabut (`revoked_at IS NOT NULL`) langsung tidak berlaku di `has_permission()`.
- `rbac_audit_logs` bersifat append-only dengan trigger `BEFORE UPDATE OR DELETE`. Catatan: pada PostgreSQL tanpa ekstensi otonom (`dblink`), pelanggaran otorisasi yang melempar `RAISE EXCEPTION` membatalkan transaksi secara atomik sehingga penolakan eskalasi dilempar aman sebagai `FORBIDDEN` ke pemanggil tanpa menulis baris transaksi yang gagal ke tabel audit.

## 5. Integrasi Frontend & Catatan Transisi RPC Lama
- `AuthContext.tsx` memanggil `get_my_permissions()` secara aditif dan aman (non-blocking bila migrasi `0013` belum dipasang di DB target), sementara `usePermission(permissionCode, scope)` menyediakan evaluasi informasional untuk UI.
- Sesuai aturan kompatibilitas G13C, RPC operasional G1–G8 & G13B (`admin_upsert_employee`, `review_leave_request`, `finalize_payroll`, `admin_assign_employee`, dll.) tetap mempertahankan signature dan kontrak `is_admin()` eksisting tanpa dimodifikasi diam-diam; pengalihan penuh RPC tersebut ke `has_permission()` dapat dilakukan terkontrol pada fase G13D / Multi-Company.
