# PeopleInsight Enterprise HRIS — G15-A.2 Frontend Remediation Report

> **Tanggal Eksekusi:** 20 Desember 2026 (~21:15–21:25 WITA)  
> **Lingkungan:** React 19 · Vite · TypeScript Strict · Vitest `v3.2.7` · Supabase Lokal (`http://127.0.0.1:54321`)  
> **Status Subtask G15-A.2:** **`CLOSED — PASS MOCKED UNIT TEST, PASS AUTHENTICATED & PASS BROWSER E2E`** (`DEF-G15A-05` & temuan terkait `DEF-G15A-06` tertutup 100%).

---

## 1. Masalah yang Diselesaikan

1. **`DEF-G15A-05` (P3 — Multi-Company Employee Listing & Cache Isolation):**
   - `listEmployees()` di `src/features/employees/employeeService.ts` tidak memfilter `.eq('company_id', activeCompanyId)`. Akibatnya, ketika Dual-Company Admin (`P9`, `PI-DUAL`) beralih ke `PI-SG`, baris miliknya sendiri di `PI-HQ` ikut tampil melalui policy self-RLS (`profile_id = auth.uid()`).
   - Selain itu, `<Outlet />` di `src/features/auth/ProtectedRoute.tsx` belum di-key berdasarkan `activeCompanyId` + `companySwitchNonce`, sehingga state lokal halaman yang menjadi induk `<AppShell>` berisiko menyimpan cache perusahaan sebelumnya saat berpindah perusahaan.
2. **`DEF-G15A-06` (P1 Frontend — Terungkap saat Browser E2E terhadap PostgREST Live):**
   - Audit 14 query embed PostgREST di `src/features/*Service.ts` menemukan tepat 2 query gagal `HTTP 300 PGRST201` (*more than one relationship was found for `employees` and `departments`*): `employeeService.ts:33` (`listEmployees`) dan `essService.ts:19` (`getMyProfile`), akibat FK kedua `departments_head_employee_id_fkey` dari migrasi `0012`.

---

## 2. Daftar Perubahan Kode Frontend (Nol Perubahan Backend/RLS)

| Berkas | Perubahan | Alasan |
|---|---|---|
| `src/types/domain.ts` | Menambahkan `company_id?: string;` pada interface `Employee`. | Menyelaraskan tipe dengan proyeksi kolom `company_id`. |
| `src/features/employees/employeeService.ts` | Mengubah `listEmployees(companyId?: string \| null)` untuk menyertakan `company_id`, menerapkan `.eq('company_id', normalizedCompanyId)` bila tersedia, serta disambiguasi `department:departments!employees_department_id_fkey(id, code, name)`. | Menutup `DEF-G15A-05` & `DEF-G15A-06` tanpa memutus panggilan self-access tanpa argumen. |
| `src/features/ess/essService.ts` | Disambiguasi `department:departments!employees_department_id_fkey(id, code, name)` pada `getMyProfile()`. | Menutup `DEF-G15A-06` pada halaman `/employee/profile`. |
| `src/features/auth/ProtectedRoute.tsx` | Menambahkan `key={`${activeCompanyId ?? 'default'}-${companySwitchNonce ?? 0}`}` pada `<Outlet />`. | Menjamin unmount/remount bersih seluruh halaman saat berpindah perusahaan sehingga nol cache perusahaan sebelumnya tertinggal. |
| 7 Halaman Pemanggil `listEmployees()` (`AdminEmployeesPage.tsx`, `AdminDashboardPage.tsx`, `AdminDataPage.tsx`, `AdminLeaveManagementPage.tsx`, `AdminOrganizationPage.tsx`, `AdminPayrollPage.tsx`, `AdminSchedulingPage.tsx`) | Mengambil `activeCompanyId` dari `useAuth()`, meneruskan `listEmployees(activeCompanyId)`, memasukkan `activeCompanyId` ke dependency array `useCallback`/`useEffect`, dan membersihkan pilihan karyawan lama saat data diperbarui. | Menyelaraskan seluruh 7 pemanggil `listEmployees()` di repository tanpa regresi. |
| `tests/unit/g15a2-employee-company-isolation.test.tsx` | Suite uji unit baru (6 kasus uji). | Mengunci regresi `DEF-G15A-05`, `DEF-G15A-06`, dan pembersihan cache UI. |

---

## 3. Hasil Pengujian

### A. Unit Tests (`PASS MOCKED UNIT TEST`)
Suite baru `tests/unit/g15a2-employee-company-isolation.test.tsx` (**`6/6 PASS`**):
1. **PI-HQ:** memverifikasi `.eq('company_id', PI_HQ_ID)` + embed `!employees_department_id_fkey` dan hanya mengembalikan karyawan `PI-HQ`.
2. **PI-SG:** memverifikasi `.eq('company_id', PI_SG_ID)` dan hanya mengembalikan karyawan `PI-SG`.
3. **Dual-Company Admin di `PI-SG`:** mensimulasikan backend self-RLS yang mengembalikan baris `PI-DUAL` bersama `PI-SG`; `listEmployees(PI_SG_ID)` menyaring keluar `PI-DUAL` secara deterministik.
4. **Employee Self-Access:** memverifikasi `listEmployees(PI_HQ_ID)` dan panggilan tanpa argumen `listEmployees()` tetap mempertahankan akses mandiri karyawan.
5. **Empty Result:** mengembalikan `[]` secara bersih bila perusahaan aktif tidak memiliki karyawan.
6. **Company Switching UI (`AdminEmployeesPage` + `ProtectedRoute`):** berpindah `PI-HQ` → `PI-SG` menghapus seluruh data `PI-HQ` dan `PI-DUAL` dari `<main>` dan hanya menampilkan `SG-ADM` & `SG-001`.

### B. Regresi Frontend Penuh (`PASS STATIC` / `PASS MOCKED UNIT TEST`)
- `npm run lint`: **`0` error (`PASS STATIC`)**
- `npm run typecheck`: **`0` error (`PASS STATIC`)**
- `npm run test`: **`22/22` file / `107/107` tes lulus (`PASS MOCKED UNIT TEST`)**
- `npm run build`: **`0` error (`built in 12,27s`, `PASS STATIC`)**

### C. Verifikasi Live PostgREST & Browser Nyata (`PASS AUTHENTICATED` & `PASS BROWSER E2E`)
- Audit 14/14 query embed PostgREST terhadap `http://127.0.0.1:54321`: **`14/14 HTTP 200`** (`employeeService.listEmployees` & `essService.getMyProfile` kini `OK 200`).
- Live Chrome 159 (`P9` Dual-Company Switcher di `/admin/employees`): saat `PI-HQ` tampil `5` karyawan (`PI-001`..`004`, `PI-DUAL`); setelah beralih ke `PI-SG` tampil tepat `2` karyawan (`SG-001`, `SG-ADM`), **`0` baris `PI-HQ`, `0` baris `PI-DUAL`**.
