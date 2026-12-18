# PeopleInsight — Rancangan Pengembangan HRIS Profesional

> **Status:** Rencana pengembangan; scope HRIS 2.0 disetujui dan dicatat pada PRD v1.1. Rekomendasi untuk pilot organisasi nyata tetap discovery, bukan otorisasi implementasi.
> **Tujuan:** Menyelaraskan kondisi repositori, menuntaskan demo akademik, lalu menyediakan jalur keputusan untuk pilot HRIS nyata dengan target biaya infrastruktur Rp0.
> **Sumber aturan bisnis:** `docs/PRD_PeopleInsight.md`. Dokumen ini tidak mengubah PRD.

## 1. Ringkasan keputusan

Repositori memuat aplikasi React/Vite, migrations `0001`–`0007`, halaman modul HR inti, test, dan dokumentasi release. PRD v1.1 menyetujui HRIS 2.0; implementasi manager/leave-policy sedang diintegrasikan pada branch fitur. Validasi lokal saat ini lulus, sedangkan SQL acceptance untuk migrations 0006–0007, device UAT, visual QA, dan deployment belum terverifikasi. `docs/IMPLEMENTATION_PLAN.md` adalah snapshot historis G0, bukan status terkini.

Rancangan ini menyarankan dua jalur yang tidak dicampur:

1. **Jalur A — selesaikan demo akademik sesuai PRD saat ini.** Prioritasnya bukti deployment, UAT kamera/GPS di HTTPS, pengujian akses database langsung, inspeksi visual, dan dokumentasi status.
2. **Jalur B — discovery untuk pilot organisasi nyata.** Perlu change request dan PRD baru sebelum menambah aturan operasional, data pribadi nyata, payroll regulasi, atau modul tambahan. MVP yang sekarang secara eksplisit membatasi penggunaan ke simulasi akademik lima akun.

“Profesional” berarti alur dapat diandalkan, aman, terukur, mudah dipelihara, dan jujur tentang batasannya; bukan sekadar menambah banyak menu. Rp0 dapat menjadi target untuk demo dan pilot sangat kecil, tetapi tidak menjamin SLA, backup point-in-time, dukungan, kuota tetap, atau kesesuaian payroll produksi.

## 2. Kondisi repo yang menjadi baseline

| Area | Bukti di repo/dokumen | Arti untuk rencana |
|---|---|---|
| Aplikasi inti | `src/features/` mencakup auth, karyawan, ESS, dokumen, absensi, izin, payroll, analytics, dan settings. | Ada vertical slices untuk kebutuhan demo; keberadaan source bukan bukti seluruh alur siap produksi. |
| Database | `supabase/migrations/0001`–`0007` mendeskripsikan 20 tabel aplikasi, RPC, RLS, dan tiga bucket privat. | Source migration bukan bukti migration telah diterapkan atau RLS diuji pada database target. |
| Validasi tercatat | `docs/TEST_REPORT.md` menyimpan hasil historis dan hasil lokal terbaru untuk HRIS 2.0. | SQL/RLS acceptance, visual/device UAT, dan deployment tetap berstatus blocked/unverified sampai ada bukti langsung. |
| Blocker release tercatat | T10/T14 (UAT HP HTTPS), T29 (deploy), T30 (smoke test lima akun), serta VQ-06/VQ-07 (inspeksi visual) masih `BLOCKED` pada `docs/PROGRESS.md` dan `docs/TEST_REPORT.md`. | G6 belum dapat dinyatakan selesai berdasarkan tracker saat ini. |
| Status gate | `docs/PROGRESS.md` menjadi tracker; `docs/IMPLEMENTATION_PLAN.md` ditandai sebagai snapshot historis. | G6 belum selesai; tracker harus membedakan hasil historis dengan validasi terbaru. |
| Scope yang disetujui | Satu perusahaan fiktif, satu kantor, 1 admin + 4 employee, data sintetis, WITA; payroll hanya simulasi; HRIS 2.0 tercakup pada PRD v1.1. | Ini tetap bukan HRIS multi-organisasi atau payroll operasional. |
| Stack dan biaya | React + Vite + strict TypeScript, Supabase Free, Vercel Hobby, tanpa server tambahan/API berbayar. | Pertahankan untuk baseline; cek ulang kuota dan ketentuan provider sebelum setiap deploy karena dapat berubah. |

### Kesimpulan kesiapan

- **Layak sebagai aplikasi/demo HRIS akademik:** struktur fitur dan database sudah tersedia menurut source dan laporan proyek.
- **Belum terbukti siap dipakai organisasi nyata:** tracker masih menyebut release/UAT terhambat; bukti deployment, UAT HP, akses API lintas akun, operasi pemulihan data, dan inspeksi visual terbaru belum lengkap.
- **Bukan payroll produksi:** PRD melarang pajak, BPJS, prorata, transfer bank, dan potongan otomatis. Pertahankan label simulasi sampai ada scope baru dan review ahli.

## 3. Prinsip produk dan batas Rp0

1. Pertahankan Bahasa Indonesia, IDR integer, WITA, design system Forest Green & Warm Ivory, aksesibilitas, privasi, dan hanya data sintetis pada jalur akademik.
2. Tidak ada public signup, service-role key di browser, bucket publik, pelacakan kontinu, atau klaim bahwa GPS/selfie mencegah kecurangan.
3. Mutasi dan otorisasi sensitif tetap ditegakkan server/database; route guard bukan kontrol keamanan.
4. Tidak menambah dependency, layanan berbayar, domain kustom, SMTP berbayar, worker/scheduler berbayar, peta, atau API AI.
5. Catat PASS/FAIL/BLOCKED berdasarkan bukti. Jangan menyebut deploy, test perangkat, audit visual, atau pemenuhan hukum sebagai selesai tanpa hasil aktual.
6. Rp0 bukan jaminan kesiapan produksi. Free tier dapat memiliki kuota, jeda project, batas pemulihan, atau ketentuan penggunaan; gunakan ukuran data kecil dan terima risiko kontinuitas secara eksplisit.
7. Jangan memasukkan identitas/payroll nyata atau meminta kredensial dalam chat. UAT kamera/lokasi nyata hanya setelah izin peserta.

## 4. Urutan kerja yang disarankan

Perkiraan kalender belum ditetapkan karena deadline, kapasitas tim, pemilik deploy, dan target pengguna belum dikonfirmasi. Pindah tahap berdasarkan exit criteria, bukan tanggal.

### Tahap 0 — Rekonsiliasi sumber dan baseline

**Tujuan:** menghilangkan status yang saling bertentangan tanpa mengubah fitur.

- Cocokkan `AGENTS.md`, PRD, `IMPLEMENTATION_PLAN.md`, `PROGRESS.md`, `TEST_REPORT.md`, migrations, serta branch/repo aktif.
- Catat commit/revisi yang menjadi baseline, status aktual tiap gate, pemilik keputusan, dan bukti yang tersedia.
- Scope HRIS 2.0 telah disetujui dan dicatat pada PRD v1.1; integrasi branch fitur dan push branch juga telah diminta pengguna.
- Status G6 tetap `IN PROGRESS`; validasi lokal terbaru tercatat pada `docs/PROGRESS.md` dan `docs/TEST_REPORT.md`. Database dev/test ada menurut pengguna, tetapi koneksi/tooling tidak tersedia pada sesi ini.

**Exit:** Rekonsiliasi dokumen awal dilakukan pada integrasi ini. SQL/RLS, deploy, perangkat, dan visual checks tetap memiliki blocker dengan status dan bukti yang dibedakan.

### Tahap 1 — Tutup G6 untuk demo akademik (scope PRD sekarang)

**Requirement acuan:** T02–T04, T10–T14, T28–T30, UX-01–UX-12, VQ-01–VQ-08, NFR-01–NFR-10.

1. Jalankan lint, typecheck, unit test, build dan scan secret pada revisi terkini; simpan output aktual.
2. Jalankan SQL/RLS acceptance terhadap anon, admin, employee A/B dan akun nonaktif. Verifikasi akses langsung REST/RPC/Storage, bukan hanya route guard. Skrip SQL yang ada tidak otomatis membuktikan tes telah dieksekusi.
3. Pemilik melakukan deploy dari akun yang memenuhi aturan free-tier; verifikasi environment frontend hanya berisi URL dan publishable/anon key.
4. Uji lima akun demo dan deep link HTTPS. Lakukan check-in/out di HP sungguhan pada hari kerja dan di lokasi yang diizinkan. Izin kamera/lokasi harus eksplisit.
5. Periksa screenshot aktual di 1440, 1280, 768, 390, dan 360 px, termasuk empty/loading/error, keyboard, fokus, contrast, dan data sintetis.
6. Rekonsiliasi KPI/CSV dengan SQL fixture; verifikasi ulang freshness ETL, retry, signed URL, formula CSV, serta status payroll immutable.
7. Lengkapi prosedur pemulihan/retensi demo dan cleanup data/file paling lambat sesuai batas PRD.

**Exit:** blocker T10/T14/T29/T30 dan VQ/UX memiliki hasil aktual PASS atau tetap BLOCKED dengan owner dan alasan; tidak ada klaim “production-ready”. Deployment dan akses akun dilakukan pemilik, bukan agent yang meminta rahasia.

### Tahap 2 — Discovery untuk HRIS organisasi nyata (belum disetujui)

Jangan langsung menambah fitur. Kumpulkan keputusan berikut dan tulis ke change request PRD:

- Target organisasi, sektor, jumlah karyawan/lokasi, pola kerja, browser/perangkat, dan siapa admin/approver.
- Kebutuhan multi-lokasi, shift, hari libur, lembur, koreksi absensi, kerja jarak jauh, kalender dan approval.
- Kebijakan cuti: jenis, saldo, carry-over, bukti, hari kerja, pembatalan, delegasi dan aturan overlap.
- Siklus hidup karyawan: rekrutmen, onboarding, kontrak, perubahan jabatan/departemen, mutasi, offboarding dan retensi.
- Data pribadi minimum yang benar-benar diperlukan, dasar/persetujuan pemrosesan, hak akses, retensi/penghapusan, dan prosedur insiden.
- Apakah payroll tetap simulasi atau akan benar-benar dipakai; jika nyata, aturan yang berlaku, pemilik perhitungan, akuntansi, persetujuan legal/pajak/payroll dan batas tanggung jawab.
- Kebutuhan ketersediaan, backup/restore, audit log, support, recovery, volume dan pertumbuhan—dibandingkan dengan batas layanan Rp0.

**Exit:** ada target pengguna dan skenario nyata tervalidasi, prioritas MoSCoW, aturan bisnis tertulis, risiko/biaya diterima, dan perubahan PRD disetujui. Sampai saat itu, jangan mengubah MVP menjadi sistem multi-tenant atau payroll legal.

### Tahap 3 — Hardening operasional untuk pilot kecil (baru setelah Tahap 2)

Kandidat scope yang perlu ditinjau terhadap PRD dan arsitektur sebelum menjadi requirement:

- **Riwayat HR yang benar:** perubahan jabatan/departemen/atasan efektif tanggal tertentu, offboarding/reaktivasi, dan snapshot histori yang konsisten.
- **Kalender kerja:** kantor/lokasi, shift, hari libur, toleransi, perubahan jadwal dan definisi “hari kerja” yang eksplisit.
- **Penyelesaian exception:** alur koreksi absensi dengan alasan, bukti, approval, audit trail append-only, dan aturan yang mencegah perubahan periode payroll final.
- **Leave policy:** kuota dan akrual hanya jika organisasi menetapkan definisinya; approval, delegasi, pembatalan, dan rekonsiliasi dengan payroll tidak boleh diasumsikan.
- **Audit & akses:** least privilege, administrasi akun, log perubahan sensitif, review akses berkala, dan direct API authorization regression suite.
- **Data governance:** tujuan pengumpulan, consent notice, klasifikasi, minimisasi, retensi, penghapusan, dan penanganan permintaan subjek data; review hukum/privasi sebelum data nyata.
- **Reliability:** rencana backup/restore yang benar-benar tersedia pada plan Rp0, uji pemulihan, ekspor aman, status provider, prosedur saat project tidur/kuota penuh, serta fallback demo yang tidak mengarang transaksi.
- **Operability:** runbook, error messaging, migration/rollback strategy, deployment checklist, owner/support responsibility dan bukti versioned release.

**Exit:** pilot terbatas disetujui pemilik, seluruh requirement baru memiliki acceptance test, pemulihan dan batas layanan diuji/didokumentasikan, serta risiko residual diterima. Jika free-tier tidak memenuhi target kontinuitas/backup, scope pilot harus menerima keterbatasan atau tidak memakai data nyata—bukan upgrade diam-diam.

### Tahap 4 — Modul HR tambahan (pilih berdasarkan kebutuhan, bukan kelengkapan menu)

| Prioritas kandidat | Fitur | Prasyarat |
|---|---|---|
| Tinggi bila dibutuhkan | Onboarding checklist, kontrak/dokumen ber-versi, pengumuman internal | Alur pemilik, kontrol akses, retensi dan data minimum ditetapkan. |
| Menengah | Rekrutmen/ATS, cuti berkuota, expense/claims, inventaris aset | Pemilik proses dan acceptance criteria; jangan simpan data kandidat lebih dari yang diperlukan. |
| Menengah/opsional | Performance review, tujuan, learning/training | Definisi kompetensi dan governance; hindari skor otomatis/leaderboard. |
| Tidak masuk baseline | Multi-tenant, integrasi bank, payroll otomatis, face recognition/liveness, GPS anti-spoof, AI HR | Scope, dasar hukum, keamanan, biaya, dan risiko baru; perlu keputusan dan desain tersendiri. |

Setiap modul baru harus menjawab kebutuhan pengguna dan menghindari pengumpulan data yang tidak perlu. Tidak perlu mengimplementasikan seluruh kandidat untuk menyebut hasilnya HRIS yang profesional.

### Tahap 5 — Payroll nyata (jalur terpisah, bukan kelanjutan otomatis G4)

G4 sekarang adalah simulasi akademik. Payroll nyata memerlukan aturan upah, pajak/potongan, BPJS, kalender pembayaran, perubahan retroaktif, koreksi, slip resmi, rekonsiliasi akuntansi, akses sangat terbatas, audit, dan review pihak yang kompeten. Kebutuhan ini tidak boleh diturunkan dari formula simulasi yang ada. Pertahankan watermark `SIMULASI` dan larangan transaksi bank sampai scope legal/operasional, proses verifikasi, serta pemilik risiko disepakati. Jangan menjanjikan kepatuhan hanya karena angka terhitung.

## 5. Requirement map dan kandidat perubahan teknis

| Area / requirement saat ini | Status acuan | Kandidat file/artefak jika disetujui kemudian |
|---|---|---|
| G0–G6, T01–T30, UX/VQ | PRD + `PROGRESS.md` + `TEST_REPORT.md` | `AGENTS.md`, `docs/IMPLEMENTATION_PLAN.md`, `docs/PROGRESS.md`, `docs/TEST_REPORT.md`, `docs/DEPLOYMENT.md`; rekonsiliasi dokumen saja lebih dulu. |
| Auth, master, ESS, dokumen | AUTH-01–05, EMP-01–04, ESS-01–04, DOC-01–04 | `src/features/auth`, `employees`, `ess`, `documents`; migrations G1/G2; SQL direct-access tests. |
| Attendance, leave | ATT-01–08, LEAVE-01–05 | `src/features/attendance`, `leaves`, `settings`; migration G3; concurrency, device UAT, exception workflow baru hanya jika diputuskan. |
| Payroll simulasi | PAY-01–07 | `src/features/payroll`; migration G4; perubahan payroll legal memerlukan requirement dan migration baru, bukan mengubah arti simulasi diam-diam. |
| ETL, analytics, report | M08–M09, DATA-01–06 | `src/features/analytics`, data management, migration G5, fixture/reconciliation tests. |
| Kebutuhan production baru | Belum ada requirement ID yang disetujui | Buat change request dan ID requirement baru sebelum menentukan source file, schema, RPC, atau migration. |

Roadmap ini tidak mengotorisasi perluasan scope pilot/produksi. Integrasi HRIS 2.0 pada scope akademik telah disetujui dan dicatat pada PRD v1.1; pekerjaan di luar scope tersebut memerlukan change request tersendiri.

## 6. Definition of Ready untuk setiap gate berikutnya

Gate baru baru boleh dimulai jika:

- Baseline branch dan status dokumen sudah disepakati, dan working tree diperiksa agar perubahan lain tidak tertimpa.
- PRD requirement ID, hasil yang diharapkan, actor/role, data yang dipakai, dan aturan bisnis edge-case tertulis.
- Batas biaya Rp0, risiko provider, kebutuhan data sintetis/izin UAT, serta target hosting disepakati.
- Planned files, migration, perubahan role/RLS/RPC/Storage, dan dependensi gate terdahulu dipetakan.
- Acceptance tests unit + SQL/RLS langsung + E2E/UAT yang sesuai sudah didefinisikan.
- Perubahan UI menyertakan viewport/screenshots yang harus direview; hasil visual dicatat PASS/FAIL/BLOCKED.
- Aksi cloud yang memerlukan pemilik, kredensial, data nyata atau penghapusan ditangani sebagai langkah manual dengan persetujuan; rahasia tidak diminta di chat.

## 7. Risiko dan keputusan yang masih terbuka

| Risiko / keputusan | Dampak | Usulan |
|---|---|---|
| Status G0 vs G6 tidak konsisten | Agent/tim bisa mengerjakan gate yang salah atau menyatakan selesai tanpa bukti. | Putuskan status aktual; sinkronkan dokumen sebelum coding. |
| UAT HTTPS dan visual belum terbukti selesai | Kamera/GPS, layout riil dan deploy belum dapat diandalkan untuk demo. | Tutup blocker G6 dengan pemilik dan perangkat nyata. |
| “Full HRIS” belum didefinisikan | Scope membesar tanpa aturan cuti, shift, approvals, payroll, atau retensi. | Discovery + change request; jangan menambah modul atas asumsi. |
| Free tier dan kuota berubah | Project dapat tidur, storage/DB/transfer terbatas, pemulihan/uptime mungkin tidak cukup. | Verifikasi harga/ketentuan aktual; ukur usage; jangan mengklaim SLA atau memasukkan data nyata jika risiko tak diterima. |
| Data nyata dan payroll | Privasi, hukum, kerugian finansial, dan kewajiban operasional meningkat. | Review ahli dan keputusan pemilik sebelum mengaktifkan; baseline tetap sintetis dan simulasi. |
| Bukti tes RLS/API | Unit test route guard atau keberadaan SQL script bukan bukti akses database langsung lulus. | Jalankan skenario anon/A/B/inactive/admin melalui API/DB dan catat hasil. |

## 8. Rekomendasi tahap berikutnya

Rekomendasi: **mulai dari Tahap 0 dan Tahap 1—menyelaraskan status repo lalu menuntaskan G6 akademik**, bukan langsung membangun modul “lengkap”. Setelah demo stabil, lakukan discovery Tahap 2 untuk memutuskan apakah PeopleInsight tetap proyek akademik atau berkembang menjadi pilot organisasi. Perubahan ke payroll nyata, multi-lokasi, atau penggunaan data karyawan nyata harus melalui persetujuan dan revisi PRD terlebih dahulu.
