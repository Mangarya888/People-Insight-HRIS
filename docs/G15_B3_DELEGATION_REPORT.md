# G15-B.3 — Laporan Manajemen Delegasi

- **Tanggal:** 2026-12-21
- **Lingkungan:** Lokal terisolasi (`127.0.0.1:54321` / `127.0.0.1:54322`)
- **Migrasi:** `0029_g15b3_rbac_delegation_approval_hardening.sql`

## Kemampuan yang Diverifikasi
- Pembuatan delegasi (`manage_permission_delegation`) dengan validasi batas tanggal, scope (`global`, `company`, `business_unit`, `department`, `branch`), dan alasan wajib.
- Pembaruan delegasi (`update_permission_delegation`) — UI `Ubah Delegasi Sementara` di `/admin/access-control`.
- Pencabutan delegasi (`admin_revoke_permission_delegation`) dengan kunci kanonik `rbac_delegation:<id>`, audit `company_id`, dan notifikasi.
- Pemblokiran re-delegation chain, anti-self-approval, dan pemblokiran lintas perusahaan.
- Invalidasi otomatis saat keanggotaan perusahaan delegator dicabut (`user_company_memberships` check pada `profile_has_direct_permission`).
- Pencatatan `acted_via_delegation_id` dan `on_behalf_of_profile_id` pada `approval_step_decisions`.

## Defect Terkait (CLOSED)
- **`DEF-G15B3-02` (P0):** Pengecekan keanggotaan aktif delegator, validasi scope departemen delegasi pada `can_profile_act_on_approval_step`, dukungan delegasi untuk `hr`/`finance`/`specific_role`, serta RPC & UI `update_permission_delegation`.
- **`DEF-G15B3-04` (P0):** Serialisasi `admin_revoke_permission_delegation` vs `process_approval_action` menggunakan advisory lock `rbac_delegation:<id>` + `FOR SHARE`.
- **`DEF-G15B3-15` (P2):** Perbaikan unmount `AdminRbacPage` saat `refreshPermissions()`.

## Bukti Aktual
- **PASS LIVE DATABASE:** `g15b3_rbac_delegation_approval_acceptance.sql` (21/21 SQL acceptance PASS).
- **PASS AUTHENTICATED:** `35/35` pengujian persona termasuk delegasi valid, kedaluwarsa, dicabut, dan lintas perusahaan.
- **PASS CONCURRENCY (`C5`):** `b3_c5_revoke` memegang lock `rbac_delegation:<id>` (`1030ms`), `b3_c5_approve` menunggu dan ditolak `FORBIDDEN` (`660ms`), status akhir tetap `pending`.
- **PASS BROWSER E2E (`J4`, `J5`):**
  - `J4_DELEGATED_APPROVE`: `acted_via_delegation_id IS NOT NULL` (`count=1`), badge `Via Delegasi`, `Lihat linimasa`, dan `[Delegasi] Disetujui via delegasi J4`.
  - `J5_REVOKE_EFFECT`: setelah dicabut di UI, `P6` langsung melihat `Enterprise Inbox (0)`.
