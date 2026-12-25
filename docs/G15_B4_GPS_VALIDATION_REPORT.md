# G15-B.4 — GPS & Office Validation Report (M06)

- **Milestone:** G15-B.4 (Batch 2 & Batch 4)
- **Lingkungan:** Lokal terisolasi; seluruh koordinat bersifat **sintetis kantor uji** (tidak ada koordinat pribadi sungguhan).
- **Status Kesiapan Produksi:** **Belum production-ready / belum dideploy**.
- **Migrasi:** [0031_g15b4_attendance_shift_reconciliation_hardening.sql](file:///c:/Users/angga/Downloads/PTI/PeopleInsight/supabase/migrations/0031_g15b4_attendance_shift_reconciliation_hardening.sql)

## 1. Spesifikasi Validasi Server-Side (`validate_attendance_gps`)

Signature: `public.validate_attendance_gps(p_company_id uuid, p_office_id uuid, p_lat double precision, p_lng double precision, p_accuracy_m double precision) RETURNS jsonb` (`SECURITY DEFINER`, `SET search_path = ''`).

Urutan validasi PostgreSQL:
1. Rentang koordinat sah: `-90 <= lat <= 90`, `-180 <= lng <= 180` (selain itu `VALIDATION_FAILED`).
2. Akurasi GPS minimum: `0 <= accuracy_m <= 50` meter (selain itu `GPS_INACCURATE`).
3. Lokasi kantor ada (`OFFICE_NOT_FOUND`), `company_id` cocok (`CROSS_COMPANY_FORBIDDEN`), dan `is_active = true` (`OFFICE_INACTIVE`).
4. Jarak Haversine server-side (`public.haversine_distance_m`) wajib `<= office_locations.radius_m` (selain itu `OUTSIDE_RADIUS` disertai jarak aktual).

Lokasi kantor uji sintetis yang digunakan:
- `PI-HQ` (`Kantor Pusat Demo (Makassar)`): `-5.147665, 119.432731`, radius `100m`.
- `PI-SG` (`Office Singapore E2E`): `1.352083, 103.819836`, radius `150m`.

## 2. Bukti Verifikasi

| Kategori | Uji | Status | Hasil Aktual |
|---|---|---|---|
| SQL Acceptance (`0031`) | `T03_GPS_VALID_INSIDE_RADIUS` | **PASS** | `distance_m=0.00`, `radius_m=100`, `valid=true` |
| SQL Acceptance (`0031`) | `T04_GPS_OUTSIDE_RADIUS_REJECTED` | **PASS** | `OUTSIDE_RADIUS: Jarak 7847.0m melebihi radius kantor 100m.` |
| SQL Acceptance (`0031`) | `T05_GPS_INACCURATE_REJECTED` | **PASS** | `GPS_INACCURATE: Akurasi GPS melebihi batas maksimum 50m.` (`85.0m`) |
| SQL Acceptance (`0031`) | `T06_GPS_CROSS_COMPANY_OFFICE_REJECTED` | **PASS** | `CROSS_COMPANY_FORBIDDEN: Lokasi kantor berada di perusahaan berbeda.` |
| SQL Acceptance (`0031`) | `T07_GPS_INVALID_COORD_REJECTED` | **PASS** | `VALIDATION_FAILED: Koordinat lokasi tidak valid.` (`lat=999`) |
| Authenticated API (`ANON_KEY` + JWT) | `B2-SEC-04` (`P4` pakai `office_id` `PI-SG` di `PI-HQ`) | **PASS** | HTTP `400` (`CROSS_COMPANY_FORBIDDEN`) |
| Authenticated API (`ANON_KEY` + JWT) | `B2-SEC-09` (`P9` dual-company lintas `office_id`) | **PASS** | HTTP `400` (`CROSS_COMPANY_FORBIDDEN`) |
| Browser E2E (Batch 4) | `J4_GPS_REJECTION` (`-5.10, 119.48` sintetis) | **PASS** | HTTP `400` (`OUTSIDE_RADIUS`), `0` attendance valid terbuat |

> Catatan: Sesuai batasan PRD, GPS browser dan foto selfie bukan sistem anti-fraud/biometrik penuh. Tidak ada bypass produksi untuk lokasi atau waktu.
