# PeopleInsight — UI/UX Design Specification

> Versi 1.1 | Concept A — Forest Green & Warm Ivory | 8 Desember 2026
> Status: arah visual dan palet dipilih pengguna; spesifikasi UI HRIS 2.0 ditambahkan pada 18 Desember 2026. Inspeksi screenshot/rendered UI tetap belum diverifikasi; lihat `docs/PROGRESS.md`.
> Pendamping `docs/PRD_PeopleInsight.md` dan `AGENTS.md`. PRD mengatur fungsionalitas, keamanan, dan aturan bisnis; dokumen ini mengatur pengalaman pengguna. Jika konflik, PRD menang dan laporkan konflik sebelum implementasi.

## 1. Design brief

PeopleInsight adalah HRIS untuk satu perusahaan fiktif, lima akun (1 HR/admin, 4 employee), biaya infrastruktur Rp0. UI Bahasa Indonesia, IDR, WITA. HR desktop-first untuk mengelola informasi; employee mobile-first untuk melakukan tugas harian. Satu design system, bukan dua aplikasi berbeda. Referensi arah visual: SaaS minimalis modern, ritme grid dan whitespace, tabel rapi, Forest Green & Warm Ivory, tanpa menyalin merek atau layout secara identik.

Prinsip: (1) satu primary action per area, (2) informasi penting dulu, (3) konsistensi status dan format, (4) tidak ada data palsu yang tampak live, (5) privasi default, (6) aksesibilitas, (7) komponen reusable, (8) tidak ada dependensi berbayar. Hindari gradient dekoratif, glassmorphism, hero besar dalam aplikasi, animasi berlebihan, emoji sebagai ikon, tabel dengan terlalu banyak kolom, dan cards yang tidak berfungsi. Light mode saja untuk MVP. Tidak ada marketing landing page, chatbot, notifikasi baru, peta eksternal, atau feature di luar PRD.

## 2. Design tokens

Palet resmi yang dipilih pengguna: Forest Green & Warm Ivory. Forest adalah warna brand dan sidebar; ivory adalah canvas yang hangat; moss untuk aksi; sage untuk aksen data; putih untuk area kerja. Jangan membuat seluruh layar hijau. Theme light dengan sidebar gelap, bukan dark mode. Gunakan CSS custom properties / Tailwind theme yang terpusat; komponen shadcn/ui harus mengikuti token semantik, bukan warna bawaan per halaman.

| Token | Nilai | Pemakaian |
|---|---|---|
| background | #F7F6F0 | Warm ivory; canvas aplikasi |
| surface / card / popover | #FFFFFF | Area kerja, tabel, dialog, topbar |
| foreground | #1C3829 | Teks utama, judul, angka |
| muted-foreground | #59675D | Teks sekunder yang terbaca pada ivory/putih |
| border | #E0E3D8 | Divider dan outline dekoratif |
| input-border | #748375 | Batas kontrol input yang membutuhkan keterlihatan |
| primary | #426B4D | Moss green; CTA, link utama |
| primary-hover | #34583F | Hover/pressed tombol utama |
| primary-foreground | #FFFFFF | Teks CTA |
| primary-subtle | #E5EDDA | Selected state di area terang |
| secondary | #EFEEE7 | Permukaan netral hangat |
| accent / sage | #A3B881 | Aksen chart, logo pada sidebar; bukan teks pada putih |
| focus-ring | #426B4D | Focus indicator pada permukaan terang |
| sidebar | #1C3829 | Deep forest; sidebar HR desktop/drawer |
| sidebar-foreground | #D8E3D5 | Teks menu biasa |
| sidebar-muted | #A6B9A6 | Group label dan keterangan |
| sidebar-active | #426B4D | Menu aktif, teks putih |
| sidebar-hover | #2C4837 | Hover menu nonaktif |
| sidebar-focus | #C5D5A5 | Focus indicator di sidebar |
| success-accent | #15803D | Aksen nonteks |
| success-text / bg | #166534 / #ECFDF5 | Hadir, disetujui, terverifikasi |
| warning-accent | #B45309 | Aksen nonteks |
| warning-text / bg | #92400E / #FFFBEB | Menunggu, keterlambatan |
| danger-text / bg | #B91C1C / #FEF2F2 | Error, penolakan |
| destructive | #B91C1C | Tombol destructive |
| neutral-text / bg | #4D5B50 / #EFEEE7 | Status netral |
| info-text / bg | #344D65 / #EDF2F6 | Informasi, payroll final |
| chart-1 | #426B4D | Seri utama |
| chart-2 | #A3B881 | Seri pembanding nonteks |
| chart-3 | #56758C | Seri kategori tambahan |
| chart-4 | #B45309 | Keterlambatan/perhatian |
| chart-5 | #B91C1C | Alpa/error bila relevan |
| chart-6 | #748375 | Seri netral |

**Peran warna:** canvas dan surface mendominasi area konten; forest hanya pada navigasi/brand; moss untuk tindakan utama dan grafik utama; sage untuk aksen terbatas. Jangan memakai fill sage untuk teks putih, jangan menggunakan warna brand sebagai tanda keberhasilan tanpa label, dan jangan memberi warna berbeda pada setiap KPI. Status error tetap merah, warning amber, success hijau semantik. Tidak ada gradient, neon, warna ungu/biru sebagai primary, atau tema acak per halaman. Aksen slate-blue yang diredam hanya untuk membedakan seri data/info.

**Pemeriksaan kontras awal (rasio warna solid, bukan audit website):** putih pada moss 6.10:1; forest pada ivory 11.78:1; muted pada ivory 5.51:1; sidebar-foreground pada forest 9.63:1; moss pada selected light 5.07:1; putih pada primary-hover 8.03:1. Teks normal target 4.5:1, teks besar 3:1, focus/komponen penting 3:1 terhadap latar terkait; uji kombinasi aktual. Status selalu punya label tekstual, bukan hanya warna. Border dekoratif tidak dijadikan satu-satunya indikator interaksi. Jangan menurunkan opacity teks aktif sehingga kontras gagal.

### 2.0.1 Contoh CSS contract

Contoh berikut adalah sumber token warna dasar; gunakan format yang kompatibel dengan versi Tailwind/shadcn di repo (jangan mengganti versi library hanya untuk menyalin snippet). Jika mapping shadcn memakai OKLCH/HSL, konversi token yang sama dan jangan mengubah makna warna. Token status/chart tambahan mengikuti tabel di atas.

```css
:root {
  --background: #F7F6F0;
  --foreground: #1C3829;
  --card: #FFFFFF;
  --card-foreground: #1C3829;
  --popover: #FFFFFF;
  --popover-foreground: #1C3829;
  --primary: #426B4D;
  --primary-foreground: #FFFFFF;
  --primary-hover: #34583F;
  --secondary: #EFEEE7;
  --secondary-foreground: #1C3829;
  --muted: #EFEEE7;
  --muted-foreground: #59675D;
  --accent: #E5EDDA;
  --accent-foreground: #1C3829;
  --brand-sage: #A3B881;
  --destructive: #B91C1C;
  --destructive-foreground: #FFFFFF;
  --border: #E0E3D8;
  --input: #748375;
  --ring: #426B4D;
  --radius: 0.5rem;
  --sidebar: #1C3829;
  --sidebar-foreground: #D8E3D5;
  --sidebar-primary: #426B4D;
  --sidebar-primary-foreground: #FFFFFF;
  --sidebar-accent: #2C4837;
  --sidebar-accent-foreground: #D8E3D5;
  --sidebar-border: #365442;
  --sidebar-ring: #C5D5A5;
  --sidebar-muted: #A6B9A6;
  --chart-1: #426B4D;
  --chart-2: #A3B881;
  --chart-3: #56758C;
  --chart-4: #B45309;
  --chart-5: #B91C1C;
  --chart-6: #748375;
}
```

Mapping `--accent` adalah selected surface, bukan aksen brand sage. Gunakan `--brand-sage` untuk aksen sage. Tidak menambah theme switcher.

### 2.1 Tipografi

Font Inter (OFL, self-host melalui paket gratis bila digunakan, sertakan lisensi) dengan fallback system-ui, sans-serif. Tidak wajib memanggil Google Fonts. Body 14px desktop / 16px mobile untuk form (hindari iOS auto-zoom); line-height 1.5. H1 28/36 desktop, 24/32 mobile, weight 600–700. H2 20/28 weight 600; H3 16/24 weight 600; helper 12–13/18–20; metric 28–32/36–40 weight 600, tabular-nums. Jangan memakai uppercase panjang. Heading semantic h1 satu per route, h2 untuk section.

### 2.2 Spacing, shapes, motion

Grid spacing 4,8,12,16,20,24,32,40,48 px. Page gutter 24–32 desktop, 16 mobile. Card padding 20–24 desktop, 16 mobile. Gap cards 16–24. Radius input/button 8px, card 8–12px, dialog 12px, status chip 4–6px. Pill hanya untuk bentuk yang benar-benar bermakna seperti avatar bundar; jangan jadikan seluruh kontrol berbentuk kapsul. Shadow hanya popover/dialog atau separation halus; card umumnya border 1px. Icons Lucide 16px inline, 20px navigation, 24px main action; icon-only button wajib aria-label. Motion 150–200ms opacity/background; hormati prefers-reduced-motion. Touch target 44x44 min. Tidak menggunakan custom font/icon berbayar.

### 2.3 Format lokal

Tanggal display `8 Des 2026` atau `Selasa, 8 Desember 2026`; waktu `08.00 WITA`; nilai IDR `Rp4.000.000`, tanpa pecahan; persen lokal `94,0%` bila perlu, `N/A` untuk denominator nol; angka 0 hanya jika benar-benar nol; missing field `—` dengan label. Tanggal input ISO YYYY-MM-DD, display lokal. Gunakan formatter terpusat dan zona Asia/Makassar, jangan mengandalkan timezone browser. Untuk tanggal calendar-only hindari konversi UTC yang menggeser hari. Waktu transaksi berasal dari server. Jangan menampilkan NIK penuh di list/dashboard/CSV. Label navigasi dan aksi Indonesia; istilah Payroll/ETL boleh dengan penjelasan singkat.

## 3. Layout dan responsive behavior

### 3.1 Desktop shell (>=1024px)

Sidebar lebar 248px, fixed/sticky full height dengan scroll internal jika menu panjang. Sidebar forest solid #1C3829; logo wordmark PeopleInsight (ikon Lucide UsersRound sage + teks putih), kelompok navigasi, role label, user menu di bawah. Tidak membuat logo bitmap atau brand baru tanpa persetujuan. Topbar 64px berisi breadcrumb, judul konteks bila perlu, avatar inisial + menu profil/logout. Jangan menambah search global atau bell yang inert. Main canvas #F7F6F0, max content 1440px, padding 24px pada 1024–1279, 32px >=1280. Grid 12 kolom, gap 20–24px. Page header: judul, deskripsi ringkas, action kanan. Tabel width 100%, kolom prioritas, scroll internal jika sempit. Sidebar desktop employee memakai menu yang sama dengan mobile, bukan menu admin.

### 3.2 Tablet (768–1023px)

Admin sidebar menjadi Sheet/drawer dari tombol menu topbar, tutup setelah navigasi, focus kembali ke trigger. KPI 2 kolom, chart 1–2 kolom jika cukup ruang, form 1–2 kolom. Employee tetap memakai mobile nav sampai 1024. Tidak memaksa sidebar desktop pada tablet.

### 3.3 Mobile (360–767px)

Employee topbar 56–64px, bottom nav 4 item: Beranda, Absensi, Izin, Profil. Safe area iOS: padding-bottom env(safe-area-inset-bottom), page bottom padding setidaknya tinggi nav + 16px. Gaji dapat diakses melalui shortcut dashboard dan menu Profil; pengaturan melalui Profil. Route payroll/settings tetap punya jalan kembali. Card 1 kolom atau KPI 2 jika muat. Tabel employee menjadi list cards atau internal horizontal scroll sesuai data. CTA full-width pada flow penting; sticky CTA hanya bila tidak menutupi keyboard/bottom nav. Saat kamera/modal aktif, sembunyikan navigasi bila perlu, selalu ada tombol kembali/batal. Admin mobile menggunakan drawer + tabel scroll internal, bukan bottom nav employee. Tidak ada horizontal overflow seluruh halaman. Uji 360,390,768,1280,1440px. Keyboard tidak boleh menutupi field/CTA.

## 4. Information architecture & navigation

Route mengikuti PRD; jangan membuat route baru hanya karena variasi wireframe. Tab menggunakan query param yang di-whitelist atau state yang konsisten, tidak menentukan role dari URL. Root redirect berdasarkan sesi/role; unauthorized -> /403; invalid -> not found. Direct refresh route harus berfungsi.

| Group | Label admin | Route | Icon Lucide |
|---|---|---|---|
| Utama | Ringkasan | /admin/dashboard | LayoutDashboard |
| SDM | Karyawan (tab Departemen) | /admin/employees | UsersRound |
| SDM | Absensi | /admin/attendance | Clock |
| SDM | Pengajuan izin | /admin/leaves | CalendarDays |
| SDM | Kebijakan & saldo cuti | /admin/leave-management | CalendarRange |
| SDM | Dokumen | /admin/documents | FolderLock |
| Keuangan | Payroll | /admin/payroll | Wallet |
| Data | Analitik | /admin/analytics | ChartNoAxesCombined |
| Data | Manajemen data | /admin/data | Database |
| Sistem | Pengaturan | /admin/settings | Settings |

| Label employee | Route | Entry |
|---|---|---|
| Beranda | /employee/dashboard | Bottom nav / sidebar |
| Absensi | /employee/attendance | Bottom nav; tab Riwayat |
| Izin | /employee/leaves | Bottom nav; tab Ajukan/Riwayat; tab Persetujuan Tim untuk manager |
| Profil | /employee/profile | Bottom nav; tab Dokumen |
| Gaji & slip | /employee/payroll | Beranda shortcut, Profil, desktop sidebar |
| Pengaturan | /employee/settings | Profil/user menu |

Gunakan active route dengan icon + teks, background sidebar-active dan teks putih di sidebar gelap; primary-subtle dan teks forest pada mobile/area terang; aria-current=page. Page title/breadcrumb tidak mengandung data sensitif. Hak akses mengikuti PRD M01 dan RLS; menyembunyikan menu bukan mekanisme security.

## 5. Shared component contract

Gunakan shadcn/ui dan komponen React reusable; nama indikatif, bukan wajib menyalin library baru. Pisahkan data fetching/formatting dari presentation. Props loading/error/empty/disabled harus tersedia sesuai fungsi.

| Component | Contract |
|---|---|
| AppShell, Sidebar, Header, MobileNav | Role-aware, active route, keyboard focus, logout actual |
| PageHeader | Title, description, breadcrumb optional, satu primary action |
| Button | primary, outline, ghost, destructive; idle/loading/disabled; icon optional |
| FormField | Label, required marker, hint, inline error, aria-describedby, focus invalid |
| StatusChip | Label semantic + warna dan icon optional, mapping terpusat |
| MetricCard | Label, value, unit, denominator/context, optional comparison hanya bila valid |
| DataTable | Search, filter, sorting yang berguna, page size default 10/20, accessible header, row actions; no fake pagination |
| FilterBar | Date range, select, search, apply/clear; ekspor mengikuti filter diterapkan |
| ChartCard | Judul, unit, range, legend, tooltip, tabel alternatif, loading/empty/stale |
| EmptyState / ErrorState | Pesan spesifik + CTA relevan jika diizinkan |
| ConfirmDialog | Jelaskan dampak, cancel default, confirm loading, focus trap dan restore |
| FileUpload | Type/size, progress, cancel/retry jika memungkinkan, private file preview |
| CameraCapture | Permission states, live preview, retake, cleanup tracks, no file-picker absensi |
| LocationCheck | Jarak, akurasi, radius, valid/invalid, retry; bukan peta wajib |
| FreshnessBanner | Timestamp ETL, range coverage, stale reason, refresh admin |
| SensitivePreview | Signed URL singkat, fallback error/retry, clear on close/logout |
| PayrollBreakdown | Snapshot atau draft jelas; formula breakdown, readonly computed values |
| Toast / InlineAlert | Success hanya respons server; error penting persist inline, aria-live |

Status mapping: aktif/hadir/disetujui/terverifikasi/dibayar => hijau; menunggu/terlambat/belum lengkap => amber; ditolak/alpa/error => merah; nonaktif/dibatalkan/draft/belum dibayar => netral; final => info slate-blue. `present` dan `late/incomplete` dipisah sebagai flag, bukan menggandakan orang/hari. Gunakan label `Belum check-in` bukan `Alpa` sebelum jam pulang menurut PRD. File pending dan leave pending tidak sama dengan attendance pending; label kontekstual.

## 6. Screen specifications — public & shared

### UI-01 Login (/login; AUTH-01–05)
Desktop dua panel 40/60: panel brand forest solid dengan wordmark, tagline satu baris dan deskripsi fungsi singkat, tanpa ilustrasi dekoratif; panel form ivory dengan form max 420px tanpa kartu bersarang. Mobile satu kolom, wordmark kecil, form dengan alignment kiri dan ruang cukup, tanpa panel dekorasi. Isi: logo, judul "Masuk ke PeopleInsight", keterangan akun demo, email, password, show/hide password, CTA Masuk, bantuan "Hubungi pengelola akun jika lupa kata sandi". Tidak ada signup publik, login Google, fake forgot-password email, atau role switcher. Loading disable submit; error generik kredensial, session expired, inactive, profil belum tertaut. Redirect sesuai role server. Password autocomplete current-password; jangan tampilkan kredensial contoh nyata di UI. Route 403 dan 404: judul, keterangan, kembali ke dashboard atau login, tanpa detail server. Session check skeleton sebelum render private content.

## 7. Screen specifications — HR/Admin

### UI-02 Ringkasan (/admin/dashboard; M02/M05/M06/M08)
Header "Ringkasan" + tanggal WITA; shortcut Analitik atau Refresh data sesuai freshness. 4 KPI: karyawan aktif, hadir hari ini, izin disetujui hari ini, pengajuan menunggu. Hadir/izin harus berasal dari query sesuai definisi; jangan hitung tidak hadir sebagai alpa sebelum jam pulang. Jika metrik dari ETL belum lengkap, label stale/N/A. Grid row berikut: tren kehadiran (8/12) dan distribusi status (4/12); tampilkan range. Section bawah: pengajuan pending dan ringkasan absensi terbaru, bukan feed audit baru. Link ke halaman terkait. Jika belum ada transaksi, empty state dengan instruksi relevan; jangan tampilkan grafik hardcode. Data sintetis yang sudah disimpan boleh ditampilkan dengan label global "Mode simulasi".

Wireframe 1440 (schematic):
```
┌────────────┬─────────────────────────────────────────────┐
│PeopleInsight│ Ringkasan                     HR Admin ▾   │
│            ├─────────────────────────────────────────────┤
│ Ringkasan  │ Ringkasan SDM                   8 Des WITA │
│ Karyawan   │ [Karyawan] [Hadir] [Izin] [Menunggu]        │
│ Absensi    │ [Freshness / rentang / refresh bila perlu] │
│ Izin       │ [Tren kehadiran          ][Status hadir]   │
│ Dokumen    │ [Pengajuan menunggu      ][Absensi terbaru]│
│ Payroll    │                                             │
│ Analitik   │                                             │
│ Data       │                                             │
│ Pengaturan │                                             │
└────────────┴─────────────────────────────────────────────┘
```

### UI-03 Karyawan (/admin/employees; EMP-01–05)
Tab Karyawan / Departemen. Header CTA Tambah karyawan. Search nama/kode, filter departemen/status, clear. Table: kode, nama + avatar inisial, departemen, jabatan, jenis, status, menu detail/edit/nonaktifkan; detail menampilkan master dan personal dengan NIK masked default, dokumen melalui halaman khusus. Form Sheet desktop/dialog full-screen mobile: kode, nama, departemen, jabatan, tanggal bergabung, jenis, status, akun yang telah diprovision bila tersedia, dan atasan langsung opsional yang aktif/tertaut. Tampilkan validasi server untuk self-manager/siklus; jangan izinkan client memanipulasi relasi hierarki. Tidak ada pembuatan akun Auth dari frontend. Departemen: nama/kode/status, create/edit/deactivate. Nonaktifkan dialog menjelaskan akses bisnis berhenti dan histori dipertahankan. No delete hard. Import CSV link ke Manajemen data. Invalid code/department/date inline. Setelah save query invalidate dan tampilkan hasil aktual.

### UI-04 Absensi HR (/admin/attendance; ATT-06)
Filter tanggal/rentang dan departemen; default hari ini WITA. Ringkasan count yang berasal dari data benar. Table tanggal, karyawan, dept, masuk, pulang, status, telat menit, detail. Detail drawer menampilkan foto masuk/pulang privat jika tersedia, waktu server, jarak/akurasi dan lokasi terkait seperlunya untuk admin, snapshot aturan. Jangan tampilkan koordinat mentah di tabel/export. Status incomplete setelah jam pulang; employee belum checkout sebelum jam pulang belum incomplete. Tidak ada edit foto/waktu, manual check-in atau override GPS. CTA ekspor sesuai PRD di Manajemen data. Foto gagal load -> retry signed URL, bukan public URL.

### UI-05 Pengajuan izin HR (/admin/leaves; LEAVE-03/05/12)
Pisahkan antrean Menunggu HR, Menunggu Atasan/Revisi, dan Riwayat. Filter jenis/tanggal/status relevan. Table karyawan, jenis, mulai–selesai, diajukan, status, detail. Drawer menampilkan alasan, snapshot manager/kebijakan, bukti privat, dan audit timeline. HR hanya dapat Setujui/Tolak pada tahap HR; penolakan meminta alasan. Item yang tertahan di manager dapat dieskalasi HR hanya melalui aksi yang tersedia dan konfirmasi. Server conflict/insufficient balance -> pesan spesifik dan refresh; status terminal readonly. Jangan optimistic update keputusan. Setelah berhasil, counts dan data terkait direfresh.

### UI-06 Dokumen HR (/admin/documents; DOC-02–04)
Filter jenis, status, karyawan. Table nama, jenis dokumen, versi, tanggal upload, status, detail. Detail: preview JPG/PNG/PDF via URL authorized singkat atau unduh privat jika preview tidak tersedia; tombol Verifikasi/Tolak untuk pending sesuai PRD; alasan wajib jika ditolak. Tampilkan metadata, reviewer, timestamp. Watermark/notice SAMPLE pada demo. Jangan OCR, jangan tampilkan full NIK di list, jangan menyimpan URL signed pada cache persistent. Versi terdahulu readonly; re-upload oleh employee membuat versi baru.

### UI-07 Payroll HR (/admin/payroll; PAY-01–07)
Header "Payroll" + notice "Simulasi akademik — tidak melakukan pembayaran nyata". Tabs Komponen gaji / Periode payroll. Komponen: karyawan, effective month, gaji pokok, tunjangan tetap, rate makan per hadir, edit versi. Integer IDR nonnegative, batas Rp1 miliar/komponen, effective date awal bulan. Periode: bulan, jumlah eligible, gross, net, status draft/final, detail. Generate hanya bulan selesai, missing salary banner menyebut karyawan yang perlu komponen; tidak final sampai lengkap. Draft detail: breakdown base/fixed/meal_rate/present_days/meal_total/bonus/overtime/deduction/gross/net, nilai hasil server readonly; manual input bonus/lembur/potongan, preview estimasi boleh diberi label sampai server menyimpan. Regenerate konfirmasi efek; finalisasi dialog tegas "Finalisasi mengunci nilai dan memublikasikan slip ke karyawan" dengan jumlah orang dan total net, cancel default. Final read-only; hanya status dibayar dapat diubah simulasi. Tidak ada input rekening, pajak, BPJS, transfer, potongan otomatis karena telat/izin/sakit/alpa. PDF snapshot berlabel SIMULASI.

### UI-08 Analitik (/admin/analytics; M08, DATA-04/05)
Filter range tanggal dan departemen, default bulan berjalan s.d. hari ini WITA; payroll filter periode final terpisah. Tampilkan coverage ETL dan last refresh, badge/pesan stale jika perlu; CTA "Perbarui analitik" menjalankan ETL sesuai rentang (maks 366 hari) dan menunggu server. Jika belum ada coverage, jangan menyatakan data lengkap. KPI headcount, presence rate, late rate, absent rate, leave days, incomplete; label denominator di tooltip/helper. N/A bila nol. Chart: headcount bar, tren presence line, status donut kategori eksklusif present/leave/absent/pending, late per dept bar, gross payroll chart periode final; tabel rekap + ekspor CSV. Jangan buat score kinerja individu, AI insights palsu, atau tren tanpa data pembanding. Insight aturan sederhana opsional sesuai PRD. Beri akses alternatif tabel untuk grafik.

Chart styling: Recharts ResponsiveContainer min height 240px mobile / 280–320 desktop; grid #E0E3D8, axis muted-foreground, tooltip putih border, legend jelas, no 3D. Gunakan chart tokens; seri utama moss #426B4D, sage #A3B881 sebagai fill pembanding dengan outline gelap bila perlu, slate-blue #56758C untuk kategori tambahan, amber #B45309, gray-green #748375, red #B91C1C untuk status yang relevan. Jangan gunakan fill sage sebagai satu-satunya penanda tanpa label/outline/marker yang jelas. Label/legend, marker/dash jika ada seri ganda; warna bukan satu-satunya pembeda. Persen axis 0–100 bila sesuai, bar mulai nol, rupiah format ringkas di axis dan lengkap tooltip. Jika data nol semua, tampilkan empty/zero message yang jujur alih-alih donut kosong.

### UI-09 Manajemen data (/admin/data; EMP-05, DATA-01–06)
Tabs Import CSV / Pipeline ETL / Laporan. Import: download template, drop/select CSV max 1 MB/1000 rows, tampilkan header yang diwajibkan PRD; preview counts total/valid/rejected, tabel contoh valid dan errors row+field+reason, download reject aman; CTA "Impor N baris valid" konfirmasi, no overwrite; server revalidasi; hasil commit actual counts. Tidak create akun dari CSV. Pipeline: rentang start/end, tombol Jalankan ETL, status running/success/failed, log run time/range/read/write/rejected dan error generic. Running progress indeterminate bila server tidak memberi persentase. Failed mempertahankan facts lama sesuai PRD. Reports: jenis master terbatas, attendance, leave, payroll final; filter, export CSV aman tanpa PII terlarang. Tidak ada chart ETL palsu atau job scheduling cloud berbayar.

### UI-10 Pengaturan HR (/admin/settings; ATT-01, AUTH-03)
Sections Lokasi kantor, Jam kerja, Keamanan akun. Input nama, latitude, longitude, radius 50–500m (default 100), jam masuk/pulang, toleransi 0–60 min; koordinat harus dikonfigurasi untuk tes, tidak memakai titik hardcoded. Helper cara memasukkan lat/lng dari lokasi pengujian yang disepakati; no external map/API. Preview radius numerik, bukan peta real. Save dialog menjelaskan perubahan berlaku transaksi berikutnya, tidak mengubah histori. Password current/new sesuai alur Auth yang diterapkan; jangan simpan password di tabel. Logout. Notice data sintetis dan privasi. Tidak menambah company settings multi-tenant.

## 8. Screen specifications — Employee

### UI-11 Beranda (/employee/dashboard; ESS-03/04)
Mobile order: greeting singkat nama sendiri, tanggal WITA; kartu Absensi hari ini dengan status actual dan CTA Absen masuk/pulang sesuai state; shortcut Izin, Profil, Gaji; ringkasan pengajuan terbaru; progress kelengkapan profil dari 6 field valid, dokumen terpisah. Jika belum ada final payroll tampilkan "Slip gaji belum tersedia". Tidak meminta GPS/kamera saat dashboard dibuka. Jika hari libur/izin approved/checkout selesai, CTA sesuai state dan penjelasan; jangan menjanjikan check-in bila tidak eligible. Desktop cards 2–3 kolom, gunakan data yang sama.

```
┌──────────────────────────┐
│ PeopleInsight       (AP) │
│ Halo, Andi               │
│ Selasa, 8 Desember WITA  │
│ ┌──────────────────────┐ │
│ │ Absensi hari ini     │ │
│ │ Belum check-in       │ │
│ │ Masuk —    Pulang —  │ │
│ │ [ Absen masuk      ] │ │
│ └──────────────────────┘ │
│ [ Ajukan izin ][ Slip ]  │
│ Profil 4/6 lengkap      │
│ [ Lengkapi profil ]      │
│ Pengajuan terakhir       │
│ ...                      │
│ Beranda Absensi Izin Profil│
└──────────────────────────┘
```

### UI-12 Absensi (/employee/attendance; ATT-02–08)
Tab Absen / Riwayat. Display jam server terakhir jika tersedia (jangan menyebut live clock sebagai waktu tercatat); konfigurasi kantor, radius, status hari ini. Flow satu kolom dengan step labels 1 Lokasi, 2 Foto, 3 Konfirmasi. Hanya request permissions setelah user action. Detail:

1. Idle: CTA "Periksa lokasi", teks izin lokasi hanya saat absen. Jika belum eligible, tampilkan sebab dari server dan tidak memulai capture.
2. Locating: loading, timeout 15s, cancel jika tersedia; stale request diabaikan jika user keluar.
3. Location result: radius, jarak estimasi dari client, accuracy. Akurasi <=50m dan jarak <=radius dibutuhkan; rounding hanya visual. Outside/inaccurate/denied/timeout => pesan + "Coba lagi"; tidak lanjut capture. Browser data bukan bukti anti-fraud.
4. Camera: CTA "Buka kamera", izin eksplisit, preferensi depan, fallback perangkat jika tersedia sesuai browser. Preview video responsif (4:3 atau aspect capture asli, object-fit contain agar foto tidak terpotong), tombol Ambil foto dan Batal. Permission denial/no camera => instruksi pengaturan browser, retry; tidak ada file-picker sebagai jalur normal. Jelaskan selfie demo bersifat opsional untuk identitas peserta; pengujian dapat memakai objek nonidentitas sesuai PRD.
5. Preview: foto, "Ambil ulang", ringkasan lokasi/aksi masuk/pulang, notice waktu server. Refresh lokasi jika >60s sejak capture flow sesuai PRD. Kompres JPEG target 100–150KB, max 300KB. CTA "Konfirmasi absen masuk/pulang" hanya valid prerequisites. Jangan menampilkan jam yang belum tercatat sebagai bukti.
6. Upload/submitting: label "Mengunggah foto…" / "Mencatat absensi…"; lock double click; server RPC revalidate. Bila timeout setelah request, query status terlebih dahulu sebelum retry. Bersihkan orphan sesuai PRD, jangan hapus file yang sudah direferensikan.
7. Success: hanya server success, tampilkan jam server WITA, status tepat waktu/terlambat jika check-in, CTA kembali ke Beranda atau Riwayat. Check-out ulangi validasi lokasi/foto. Camera tracks selalu stop saat leave/unmount/submit.
8. Error: inline persistent reason, retry yang tepat (lokasi ulang, foto ulang, cek jaringan) dan cancel. Tidak ada override geofence atau demo mode bypass di production.

```
┌──────────────────────────┐  ┌──────────────────────────┐
│ ‹ Absen masuk            │  │ ‹ Absen masuk            │
│ 1 Lokasi · 2 Foto · 3 Cek│  │ 1 Lokasi ✓ · 2 Foto      │
│ Kantor pusat             │  │ ┌──────────────────────┐ │
│ Jarak 42 m / radius 100 m│  │ │    Camera preview    │ │
│ Akurasi 12 m             │  │ │                      │ │
│ ✓ Lokasi memenuhi syarat│  │ └──────────────────────┘ │
│ [ Buka kamera ]          │  │ [ Ambil foto ]           │
│ [ Periksa ulang ]        │  │ [ Batal ]                │
└──────────────────────────┘  └──────────────────────────┘
```
Angka wireframe hanya contoh desain, bukan data live. Riwayat: list tanggal, jam masuk/pulang, status dan telat; filter rentang; hanya sendiri. Jika tidak ada data, empty "Belum ada catatan absensi". Tidak ada tracking kontinu.

### UI-13 Izin (/employee/leaves; LEAVE-01–05/10/12)
Tabs Ajukan / Riwayat; tampilkan Persetujuan Tim untuk employee yang memiliki antrean manager. Form jenis menampilkan jenis izin aktif yang dikonfigurasi HR, tanggal mulai–selesai, alasan 5–500 char + counter, dan bukti JPG/PNG/PDF <=1MB sesuai syarat jenis. Tampilkan jumlah hari kalender/hari kerja sebagai estimasi, server tetap memvalidasi. Min tanggal hari ini WITA, max rentang 30 hari kalender, wajib ada weekday, overlap/attendance/policy/balance conflict ditangani server. CTA "Ajukan izin"; status sukses menjelaskan apakah menunggu atasan atau HR. Riwayat menampilkan status/timeline, alasan keputusan, tombol Batal untuk status pending dan Revisi/Kirim Ulang saat dikembalikan, dengan konfirmasi bila perlu. Manager hanya melihat assigned queue dan dapat approve, return dengan catatan, atau reject dengan catatan; keputusan menunggu server dan tidak optimistic. Jangan meminta dokumen kesehatan nyata. Saldo cuti tidak memicu potongan payroll.

### UI-14 Profil (/employee/profile; ESS-01–04, DOC-01–04)
Header avatar inisial, nama, kode, departemen, status. Tabs Data diri / Dokumen. Progress 6 field profil, label "4 dari 6 data lengkap" bukan persentase buatan. Data pribadi editable sesuai whitelist PRD: nama, phone, alamat, tanggal lahir, kontak darurat, NIK demo; NIK optional dan hanya 16 digit sintetis. Master departemen/jabatan/kode/status/hire date readonly dengan helper "Dikelola HR". Simpan disabled saat invalid/no changes/submitting; warn unsaved changes saat pindah route. Dokumen jenis KTP SAMPLE, CV, ijazah, NPWP SAMPLE; status, versi, upload/re-upload, view sendiri via private signed link. JPG/PNG/PDF max1MB, alasan penolakan terlihat. Notice "Jangan unggah dokumen asli" sebelum file input. Menu Gaji & slip dan Pengaturan mudah ditemukan. Tidak ada data bank.

### UI-15 Gaji & slip (/employee/payroll; PAY-06/07)
List bulan final milik sendiri; status dibayar/belum dibayar simulasi, take-home pay, detail. Empty jika belum published. Detail: nama/kode/dept snapshot, bulan, pokok, tetap, hari hadir × rate makan, lembur, bonus, potongan, gross, net, payment status; CTA Unduh slip PDF, notice SIMULASI. Jangan membaca draft/komponen salary global. PDF client-side jsPDF dari snapshot yang telah diotorisasi, tanpa NIK/rekening. Tidak ada tombol transfer. Mobile amounts right aligned dan wrap, aksesibilitas PDF dasar: teks bukan gambar saja.

### UI-16 Pengaturan (/employee/settings; AUTH-03, NFR-08)
Ubah password sendiri sesuai Auth, tampilkan validasi/mismatch dan error server; logout; notice penggunaan data dan kamera/GPS hanya saat absensi. Tidak ada role editor atau setting kantor. Setelah logout bersihkan query cache, signed URL, stream, state upload. Jika akun inactive, hentikan akses dan logout sesuai PRD.

### UI-17 Manajemen kebijakan cuti (/admin/leave-management; LEAVE-06–12)
Halaman operasional berisi tab Ringkasan, Jenis Cuti, Kebijakan Cuti, Penugasan Karyawan, Accrual, Carry-Forward & Expiry, Penyesuaian & Reversal, dan Resolusi Legacy. Gunakan tabel/section operasional, bukan dashboard berisi grafik dekoratif. Tampilkan versi dan tanggal efektif kebijakan, eligibility, assignment, hasil RPC, ledger, alasan dan error. Konfirmasi eksplisit sebelum menjalankan accrual/carry-forward/expiry atau menulis penyesuaian/reversal; tampilkan jumlah aktual dari server dan refresh data setelah commit. Ledger hanya append-only; tidak ada edit/delete. Tampilkan notice bahwa saldo cuti tidak memengaruhi payroll simulasi. Empty/loading/error state harus jelas, dan jangan tampilkan saldo mock.

## 9. User flows & state transitions

| Flow | Urutan | Recovery |
|---|---|---|
| Login | akun diprovision → email/password → session check → role dashboard | generic error; akun inactive → logout; contact owner |
| Onboarding | dashboard → profil → save → dokumen → upload pending → HR review → status | validation inline; rejected → versi baru |
| Attendance | status hari ini → lokasi → kamera → preview → upload → RPC → hasil | permission/retry, outside denied, query status jika timeout |
| Leave | form → pending → HR detail → approve/reject → riwayat | conflict/invalid tanggal; cancel pending |
| Payroll | salary components → closed month → generate draft → review → finalize → employee slip | missing salary blocker; no edit final |
| Analytics | filter → coverage check → refresh ETL → KPI/charts → CSV | stale label; retry error tanpa menimpa facts valid |

State terminal payroll final tidak bisa dibuka lagi. Leave pending → approved/rejected/cancelled. Dokumen pending → verified/rejected, reupload versi baru. Tidak ada state transition yang hanya dikerjakan di frontend tanpa enforcement server.

## 10. Interaction and error copy

| Kondisi / error code | Teks UI yang disarankan | Aksi |
|---|---|---|
| AUTH_REQUIRED | Sesi Anda berakhir. Silakan masuk kembali. | Login |
| FORBIDDEN | Anda tidak memiliki akses ke halaman ini. | Kembali |
| ACCOUNT_INACTIVE | Akun Anda tidak aktif. Hubungi pengelola akun. | Keluar |
| OUTSIDE_RADIUS | Lokasi Anda berada di luar radius absensi kantor. | Periksa ulang lokasi |
| GPS_INACCURATE | Akurasi lokasi belum memenuhi batas 50 meter. | Coba lagi |
| Permission denied lokasi | Izin lokasi belum diberikan. Aktifkan izin lokasi untuk situs ini. | Coba lagi |
| Kamera ditolak | Kamera tidak dapat diakses. Periksa izin kamera pada browser. | Buka kembali |
| NOT_WORKDAY | Absensi hanya tersedia pada hari kerja Senin–Jumat. | Kembali |
| ALREADY_CHECKED_IN | Absensi masuk hari ini sudah tercatat. | Lihat riwayat |
| NO_CHECK_IN | Anda belum mencatat absensi masuk hari ini. | Kembali |
| ALREADY_CHECKED_OUT | Absensi pulang hari ini sudah tercatat. | Lihat riwayat |
| LEAVE_CONFLICT | Tanggal pengajuan atau absensi bertentangan dengan catatan yang sudah ada. | Periksa riwayat |
| INVALID_STATUS | Status sudah berubah. Muat ulang data sebelum mencoba kembali. | Muat ulang |
| PERIOD_FINALIZED | Periode payroll telah final. Nominal tidak dapat diubah. | Lihat detail |
| MISSING_SALARY | Komponen gaji belum lengkap untuk seluruh karyawan yang memenuhi syarat. | Lengkapi komponen |
| UPLOAD_INVALID | File tidak sesuai jenis atau batas ukuran yang diizinkan. | Pilih/ambil ulang file |
| NETWORK_ERROR | Koneksi terganggu. Periksa apakah perubahan sudah tercatat sebelum mencoba lagi. | Periksa status / retry |
| VALIDATION_FAILED | Periksa kembali data yang ditandai. | Fokus ke field invalid |

Tidak memunculkan stack trace, SQL error mentah, token, path storage, lokasi mentah, atau alasan kesehatan di toast. Gunakan pesan field spesifik dari safe error code. Empty state bukan error: misalnya "Belum ada pengajuan izin" dengan CTA jika user dapat mengajukan. Offline: banner koneksi dan retry, tidak ada antrean absensi offline. Loading skeleton sesuai bentuk konten, aria-busy, jangan tampilkan angka nol sementara. Dialog destructive/final harus menjelaskan efek dan tidak menggunakan auto-confirm. Toast sukses setelah commit; error penting tetap inline agar tidak hilang sebelum dibaca.

## 11. Accessibility, privacy, and UI quality checklist

- Semua kontrol keyboard accessible; focus-visible ring jelas; dialog trap/restore focus; Escape close kecuali sedang transaksi yang tidak dapat dibatalkan secara aman. Link untuk navigasi, button untuk aksi.
- Label eksplisit, error assoc, aria-live untuk perubahan status/hasil; tidak mengandalkan placeholder atau warna. Icon-only punya accessible name.
- Target sentuh minimal 44px, teks form mobile >=16px, tidak ada hover-only action. Uji zoom 200%, screen reader dasar, reduced motion, contrast aktual.
- Tabel semantic header, sort aria-sort bila dipakai; chart punya heading, unit, summary/table alternatif. Loading tidak mengumumkan berulang.
- Tidak ada data pribadi di URL, console, localStorage tambahan atau third-party telemetry. Jangan render cache role lama saat pergantian akun; signed URL ephemeral.
- Mode simulasi terlihat di shell (caption kecil, bukan banner besar), payroll PDF, dan data contoh di mockup. Jangan gunakan informasi asli di screenshot PPT/laporan.
- Semua CTA yang ditampilkan harus bekerja pada gate yang selesai; route gate berikutnya boleh tidak muncul atau diberi keterangan belum tersedia, jangan dummy success. Fitur opsional visual tidak menahan MVP.

## 12. Design deliverables & handoff

Dokumen ini merupakan wireframe tekstual dan design contract; bukan file Figma/high-fidelity, bukan bukti browser UAT. Bila tim membuat Figma Free, gunakan pages: 00 Cover, 01 Foundations, 02 Components, 03 Admin Desktop 1440, 04 Employee Mobile 390, 05 Flows & States. Frame wajib: login, admin ringkasan, karyawan/manager, absensi HR, approval, kebijakan/saldo cuti, dokumen, payroll draft/final, analitik, ETL, settings, employee dashboard, attendance normal/denied/outside/capture/preview/success, izin, profil/dokumen, slip. Gunakan auto-layout, component variants dan token names yang sama. Tidak memerlukan plugin berbayar atau screenshot eksternal. Prioritas review: login + dua dashboard + absensi dan alur approval/cuti, lalu modul sisanya. Desain tablet/mobile admin disesuaikan berdasarkan aturan responsive, tidak perlu menggambar semua duplikat.

## 13. Acceptance checklist desain

| ID | Acceptance | Cara verifikasi |
|---|---|---|
| UX-01 | Consistency tokens, typography, shell, status | Review screenshots 1440/390, no random colors |
| UX-02 | Nav role benar, route langsung/reload, no inert CTA | PRD T01–04/T28; test kedua role |
| UX-03 | Mobile 360/390 no global overflow, touch target, safe area | Browser responsive + real HP |
| UX-04 | Login error, session/inactive, role restrictions | T01–04; backend isolation tested separate |
| UX-05 | Profil/dokumen valid/error/pending/reject/private | T06–09; no real identity |
| UX-06 | Absensi all states, no permission on dashboard, camera cleanup | T10–15, actual HTTPS device UAT |
| UX-07 | Izin status/decision/cancel/overlap | T15–17 |
| UX-08 | Payroll draft/final/missing salary/PDF simulation | T18–22 |
| UX-09 | ETL import/errors/counts, stale/empty/N/A/filter/export | T23–27 |
| UX-10 | Keyboard, contrast, labels, reduced motion, zoom | Manual + accessibility tooling where available |
| UX-11 | Success only committed, error retry, no misleading mock | Network failure and reload tests |
| UX-12 | No PII exposed in list, export, logs, screenshots | T02–03/T07–08/T21/T27/T29 |
| UX-13 | Hierarki atasan, tahap approval, policy/ledger admin states | T31–T37; UI render dan akses direct API diverifikasi terpisah |

Record PASS/FAIL/BLOCKED, screenshot (synthetic only), viewport, browser, actual test result. G0 design review is not acceptance of implementation. Do not claim UAT, deployment, or accessibility compliance before testing.

## 14. Coding agent handoff

Read `AGENTS.md`, `docs/PRD_PeopleInsight.md` and `docs/UI_UX.md` fully. Before coding, map UI-01–17 to PRD M01–09 and gates G1–G6 plus HRIS 2.0 tasks, note conflicts and prerequisites, and plan files/components. Do not build all screens at once. G1 creates design tokens, shared shell/auth/admin master; G2 adds profile/documents; G3 attendance/leave; G4 payroll; G5 analytics/ETL; G6 accessibility/QA/deploy/documentation. HRIS 2.0 additions require migrations 0006/0007 and SQL/RLS acceptance in a development/test database. Only implement an explicitly approved gate. Mockups may use clearly labeled synthetic fixtures for design only; production path must query real database. All costs Rp0; no paid fonts, assets, design plugins, maps, AI APIs or extra server. Run lint/typecheck/build/test per AGENTS and report actual results. If a requirement is missing, propose minimal clarification instead of inventing a business rule.

## 15. Anti-AI-slop design contract (wajib untuk coding agent)

Tujuan: aplikasi operasional HR yang terlihat dirancang untuk tugas tertentu, bukan template dashboard AI yang diganti logo. Desain dinilai dari hierarki, keterbacaan, konsistensi, kegunaan, dan data aktual; bukan banyaknya ornamen. Ketentuan bagian ini mengikat seluruh screen UI-01–17 dan mengutamakan pola di bawah jika contoh wireframe lama berbeda dalam detail visual. Tidak mengubah business rules PRD.

### 15.1 Visual grammar dan layout

- Gunakan grid 12 kolom dengan sidebar 248px, topbar 64px, content gutter 24–32px. Semua judul, filter, tabel dan chart berbagi garis alignment kiri. Dashboard memakai empat KPI kompak dalam satu baris jika lebar cukup (dua kolom tablet, satu/dua mobile). Chart utama 8 kolom dan ringkasan status 4 kolom, lalu dua daftar operasional. Tinggi KPI ditentukan isi (sekitar 96–112px), bukan kartu kosong besar.
- Satu level page header, maksimal satu deskripsi satu kalimat. Tidak mengulang judul di breadcrumb, hero, kartu, dan heading yang sama. Tidak membuat greeting besar pada admin; employee cukup sapaan nama satu baris.
- Gunakan card hanya untuk kelompok data yang perlu boundary; tidak semua paragraf, filter, label, atau row dibungkus kartu. Table dan chart boleh panel putih dengan border; section header dan filter toolbar berada langsung pada canvas atau di dalam panel yang sama bila berkaitan. Hindari card di dalam card kecuali kontrol kecil yang memang terpisah secara semantik. Tidak ada bento grid acak, kartu miring, blob, floating decoration, atau hero metric berukuran raksasa.
- Density admin: row tabel 48–56px, header 40–44px, button desktop tinggi 36–40px dengan hit area keyboard/pointer yang cukup; perangkat sentuh target >=44px. DataTable default 10/20 rows, align angka/IDR kanan dan teks kiri; gunakan tabular-nums. Divider halus, hover row subtil; tanpa zebra yang mencolok. Tampilkan 1 aksi utama dan menu overflow untuk aksi lain yang benar-benar tersedia.
- Gunakan typography Inter dengan maksimal 3 weight aktif (400/500/600; 700 hanya jika wordmark membutuhkannya). Angka KPI 28–32px, H1 28px; hindari heading besar ala landing page, uppercase tracking berlebihan, huruf dekoratif, italic marketing. Teks berwarna muted hanya untuk informasi sekunder, bukan seluruh body.
- Sidebar forest gelap adalah satu blok arsitektural, bukan floating rail yang terlepas. Menu aktif fill moss, icon 20px dan teks putih; group label kecil, ruang antar kelompok 20–24px. Hindari border setiap item, dot dekoratif, icon di dalam tile berwarna untuk setiap menu, dan expand/collapse palsu. User menu di bawah berfungsi.
- Surface putih, border tipis, radius terkendali. Shadow hanya jika menjelaskan layering; jangan menambahkan shadow pada seluruh kartu/tombol. Tidak ada gradient, glassmorphism, glow, 3D illustration, textured backdrop, neon, decorative particles, animasi masuk bergelombang, atau scroll parallax.

### 15.2 Content dan data yang tidak generik

- Microcopy bahasa Indonesia langsung dan spesifik: “Tambah karyawan”, “Belum ada pengajuan izin”, “Perbarui analitik”, “Periksa ulang lokasi”. Hindari slogan seperti “Unlock your workforce potential”, eyebrow “SMART AI PLATFORM”, atau penjelasan generik yang tidak membantu tindakan. Tagline brand boleh muncul sekali di login.
- Tidak ada angka tren palsu, persentase naik/turun yang tidak memiliki pembanding, avatar stok, dummy avatar AI, bintang/sparkles AI, rating karyawan, leaderboard, notifikasi palsu, tombol “upgrade”, kalender palsu, atau statistik yang hardcoded pada production path. Inisial karyawan cukup; foto hanya bila fitur dan izin benar.
- KPI harus menjelaskan periode/unit/denominator ketika diperlukan. Chart mengikuti jenis pertanyaan: line untuk tren, bar untuk perbandingan, donut hanya komposisi kategori eksklusif jika ada data. Untuk empat karyawan, list/tabel sering lebih berguna daripada grafik pie; jangan membuat visual tambahan hanya untuk mengisi grid. Jika chart wajib PRD tetapi data tidak tersedia, tampilkan empty/N/A sesuai spesifikasi, bukan mengganti dengan data palsu.
- Data sintetis berlabel “Mode simulasi”; bukan alasan menampilkan hasil yang tidak konsisten. Untuk fixture desain, label “Pratinjau desain” jelas dan jangan hubungkan ke jalur live. Tidak ada AI insight card atau rekomendasi kinerja buatan; insight rule-based hanya bila sesuai PRD dan benar-benar dapat diturunkan dari data.
- Ikon Lucide konsisten 16/20/24px, stroke konsisten. Gunakan ikon jika membantu identifikasi aksi; tidak wajib di setiap judul, KPI, label input atau baris. Status memakai teks dengan warna semantik; chip hanya untuk status yang berguna, bukan semua metadata.

### 15.3 Screen-specific art direction

| Screen | Hierarki dan layout yang diinginkan | Hindari |
|---|---|---|
| Login | Brand panel solid forest 40%, form 60% dengan judul dan dua field | Stock photo, ilustrasi AI, social login palsu, gradient |
| Ringkasan HR | Header tanggal, empat KPI, tren/komposisi, queue pengajuan dan absensi | Welcome banner besar, kartu dekoratif, angka tren rekaan |
| Karyawan | Judul + CTA, filter toolbar, tabel dominan, detail sheet | Card per karyawan di desktop, filter ganda, avatar acak |
| Absensi HR | Tanggal/range, filter, tabel dan drawer bukti privat | Peta dummy, foto di setiap row, koordinat mentah di list |
| Pengajuan/dokumen HR | Work queue dengan status jelas dan review drawer | Approval di banyak tempat tanpa konteks, preview publik |
| Kebijakan cuti HR | Tabel dan operasi ledger dengan konfirmasi, tanggal efektif dan audit | Grafik saldo dekoratif, mutasi tanpa bukti/konfirmasi |
| Payroll HR | Periode & status, total, tabel, breakdown dan dialog finalisasi | Salary chart dekoratif di flow kalkulasi, CTA transfer palsu |
| Analitik | Filter global, freshness, KPI, chart terpilih, tabel alternatif | Semua chart berwarna berbeda, mini sparkline palsu, AI insights |
| Manajemen data | Tab import/ETL/laporan; preview, error row, log, output | Grafik pipeline palsu, progress acak, drag drop ornamental |
| Pengaturan | Section form berlabel, save per section sesuai kontrak | Grid kartu menu berlebihan, toggle fitur di luar scope |
| Beranda employee | Absensi sebagai fokus, shortcut kecil, profil dan izin | Greeting hero, kartu berulang, jam dekoratif tanpa fungsi |
| Absensi employee | Status lokasi → kamera → review → hasil; CTA dominan | Mengakses perangkat saat beranda dibuka, frame selfie gimmick |
| Izin/profil/dokumen employee | Form linear, status/riwayat sederhana, pesan error inline | Input dalam kartu terpisah, upload dummy, field tanpa label |
| Gaji employee | Periode, gaji bersih, breakdown rapi, unduh PDF | Mengungkap gaji orang lain, chart penghasilan tanpa data |

### 15.4 Responsive craft

Employee mobile-first: pada 390px gutter 16px, konten satu kolom, bottom nav solid putih dengan divider, label empat item, active moss/forest. Absensi card boleh satu panel utama dengan jam/status, dua value masuk/pulang dan CTA full-width; shortcut izin/gaji/profil menjadi satu baris aksi ringkas, bukan tiga kartu bertingkat. Jangan membuat mockup frame smartphone di website sebenarnya. Form input 16px dan touch area >=44px, safe area dan keyboard dipertimbangkan. HR mobile memakai drawer, tabel scroll internal, CTA masih terjangkau. Tidak ada horizontal overflow viewport atau desktop yang sekadar diperkecil menjadi mobile.

### 15.5 Implementation sequence & visual quality gate

1. Buat token dan AppShell reusable; theme di satu lokasi. Jangan copy-paste CSS per route. Gunakan shadcn/ui sebagai primitive, bukan tampilan final default. Tidak menambah library UI kedua.
2. Pada gate yang diizinkan, bangun satu vertical slice (login, admin shell/overview bila datanya tersedia, employee shell sesuai gate). Jika data belum tersedia, desain preview terisolasi dengan label, atau empty state yang jujur. Jangan membangun modul di luar gate hanya untuk screenshot.
3. Review screenshot pada 1440 dan 1280 desktop, 768 tablet, 390 dan 360 mobile. Gunakan browser screenshot lokal dan existing test tooling; tidak perlu plugin berbayar. Periksa alignment, spacing, density, wrapping, scroll, focus, kontras, long names, IDR besar, data kosong, loading, error, dan 100/200% zoom. Uji perangkat asli untuk kamera/GPS pada gate terkait. Jika tool tidak tersedia, laporkan BLOCKED, jangan mengarang screenshot atau PASS.
4. Buat perbaikan terukur sebelum melanjutkan screen berikutnya. Screenshot di docs/review/ boleh dibuat dengan data sintetis saja. Jangan commit token, kredensial, NIK asli, selfie pengujian atau signed URL. Screenshot bukan bukti keamanan; RLS dan RPC diuji terpisah.

| ID | Kriteria visual tambahan (wajib) | Bukti review |
|---|---|---|
| VQ-01 | Semua warna berasal dari token forest/ivory; tidak ada sisa default primary lama atau random gradients | Search source + screenshot |
| VQ-02 | Layout mengikuti grid dan role; satu hierarchy header dan primary CTA per area | Screenshot desktop/mobile |
| VQ-03 | Card, chip, ikon dan whitespace punya fungsi; tidak ada dekorasi/generic marketing/placeholder palsu | Review screen per screen |
| VQ-04 | Data nyata atau fixture berlabel; loading/empty/error tidak memalsukan hasil | Network/fixture test |
| VQ-05 | Komponen reusable, tidak ada duplikasi theme atau layout yang menyimpang | Source review |
| VQ-06 | Contrast/focus/keyboard/touch dan responsive behavior sesuai kontrak | Manual + tooling bila tersedia |
| VQ-07 | Tidak ada tindakan palsu dan semua teks jelas, lokal, dan konsisten | UAT per role |
| VQ-08 | Tidak ada fitur baru, dependensi berbayar, atau asset eksternal yang tidak perlu | Dependency/scope audit |

Setiap gate yang menyentuh UI harus melaporkan VQ yang relevan PASS/FAIL/BLOCKED dengan bukti. Jangan menyatakan “anti-AI-slop” selesai hanya karena memakai palet yang benar. Review visual manusia tetap diperlukan; dokumen ini adalah kontrak desain, bukan jaminan output akhir.

### 15.6 Prompt handoff singkat

> Read AGENTS.md, docs/PRD_PeopleInsight.md and docs/UI_UX.md v1.1 in full. Preserve Forest Green & Warm Ivory and the dark forest sidebar. Follow sections 2 and 15 as a binding design contract. Build only the approved gate. Prefer task-oriented density, clear hierarchy, semantic tokens, genuine data and working interactions over decorative cards or generic SaaS templates. Do not add gradients, decorative AI imagery, fake metrics or new features. Review actual rendered screenshots at desktop and mobile widths where possible, report VQ checks with evidence, and explicitly mark untested checks BLOCKED. Keep infrastructure budget Rp0.

## 16. Decisions and assumptions to review

User selected Concept A dan Forest Green & Warm Ivory. PM menetapkan sidebar forest gelap, canvas ivory, surface putih, primary moss, warna muted yang lebih gelap untuk kontras, Inter, light-only, sidebar 248px, navigation grouping, mobile bottom nav dan detail wireframe. HRIS 2.0 (hierarki atasan, approval izin bertahap, kebijakan dan saldo cuti) telah disetujui dan ditambahkan sebagai perluasan fungsional; stack, Rp0, privasi, lima akun, satu kantor, WITA dan payroll simulasi tidak berubah. Tidak ada layanan eksternal/berbayar baru. Final Figma/high-fidelity layouts dan hasil usability/screenshot belum diproduksi atau diverifikasi. Versi visual 1.1 tetap berlaku untuk token dan art direction; aturan bisnis mengikuti PRD v1.1. Any conflict discovered during implementation must be resolved with PRD owner before coding the conflicting feature.
