# PeopleInsight Enterprise HRIS — G15-A.5 Frontend Polish Report (`DEF-G15A-09`)

> **Tanggal Eksekusi:** 20 Desember 2026 (~21:50–21:54 WITA)  
> **Lingkungan:** React 19 · TypeScript Strict · Vitest `v3.2.7` · Google Chrome `159.0.8154.112` (`127.0.0.1:9222`)  
> **Status Subtask:** **`CLOSED — PASS MOCKED UNIT TEST & PASS BROWSER E2E`**

---

## 1. Masalah & Perbaikan (`src/lib/format.ts`)

- **Masalah (`DEF-G15A-09`, P3):** `getInitials()` mengambil huruf pertama dari kata pertama dan kata terakhir tanpa membersihkan anotasi dalam tanda kurung seperti `(Demo)`, sehingga nama `Raka Mahendra (Demo)`, `Daniel Lim (Demo)`, dan `Evelyn Tan (Demo)` menghasilkan inisial `R(`, `D(`, dan `E(`.
- **Perbaikan di `src/lib/format.ts`:**
  1. Mempertahankan string input asli (tidak memutasi nama asli karyawan di UI/DB).
  2. Menghapus anotasi dalam tanda kurung/siku (`(...)` dan `[...]`) terlebih dahulu, lalu membersihkan tanda baca di tepi setiap token dengan ekspresi Unicode `^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$`.
  3. Menyediakan fallback aman bila seluruh string berada di dalam kurung (mis. `"(Demo)"` → `"DE"`), bila hanya 1 kata (`"Sukarno"` → `"SU"`, `"A"` → `"A"`), serta bila kosong/hanya tanda baca/`null`/`undefined` (`"PI"`).

---

## 2. Bukti Unit Tests & Regresi Frontend

### A. Unit Test Baru (`tests/unit/format.test.ts` — `PASS MOCKED UNIT TEST`)
Seluruh 15 kasus baru lulus 100%:
- `'Raka Mahendra (Demo)'` → `'RM'` (string asli tetap `'Raka Mahendra (Demo)'`)
- `'Daniel Lim (Demo)'` → `'DL'`
- `'Evelyn Tan (Demo)'` → `'ET'`
- `'Andi (Lead) Pratama'` → `'AP'`
- `'Siti (Demo)'` → `'SI'`
- `'Sukarno'` → `'SU'`, `'A'` → `'A'`
- `'(Demo)'` → `'DE'`
- `''`, `'   '`, `'()'`, `'---'`, `null`, `undefined` → `'PI'`

### B. Regresi Frontend Penuh
| Perintah | Hasil Aktual | Klasifikasi Bukti |
|---|---|---|
| `npm run lint` | `0` error, `0` warning (`exit 0`) | **`PASS STATIC`** |
| `npm run typecheck` | `0` error (`exit 0`) | **`PASS STATIC`** |
| `npm run test` | **`22/22` file, `108/108` tes lulus** (`exit 0`) | **`PASS MOCKED UNIT TEST`** |
| `npm run build` | `tsc -b && vite build` (`13,61s`, `exit 0`) | **`PASS STATIC`** |

---

## 3. Verifikasi Visual Nyata di Chrome `159.0.8154.112` (`PASS BROWSER E2E`)

- Tangkapan layar aktual `scratch/screenshots/g15a5_p9_initials_hq_1440px.png`: avatar `Raka Mahendra (Demo)` pada sidebar, header, dan baris tabel `PI-DUAL` seluruhnya menampilkan **`RM`** (nol `R(`), bersama `AP`, `SR`, `BS`, `DL`.
- Tangkapan layar aktual `scratch/screenshots/g15a5_p9_initials_sg_1440px.png`: avatar `Daniel Lim (Demo)` dan `Evelyn Tan (Demo)` masing-masing menampilkan **`DL`** dan **`ET`** (nol `D(`, nol `E(`), sementara nama lengkap tetap tampil utuh dan isolasi `PI-SG` (`2` karyawan, `0` `PI-DUAL`) tetap terjaga.
