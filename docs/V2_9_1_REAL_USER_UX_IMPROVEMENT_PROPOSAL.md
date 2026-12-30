# PeopleInsight HRIS (`v2.9.1`) — Real-User UX & Field Operations Improvement Proposal

- **Evaluated Version:** `v2.9.1` (Live: `https://peopleinsight.vercel.app` + local codebase)
- **Date:** 2026-12-30
- **Methodology:** Read-only live browser walkthrough at Desktop (`1280×800`) and Mobile (`390×844`) across real operational workflows, cross-referenced with line-level frontend & PostgreSQL RPC code inspection.
- **Guardrails Observed:** `0` production/demo mutations, `0` code edits, `0` secrets logged, Prussian & Celadon Anti-Slop design identity preserved, `100%` RLS & `< 500 kB` entry chunk constraints respected.

---

## 1. Real-User Friction Map (Per Persona)

### Persona 1 — HR Admin / Payroll Officer (08:30 AM Triage & Month-End Crunch)

| Flow / Screen | Clicks / Friction Observed | Why a Real HR Practitioner Feels Friction | Concrete UX Fix |
| --- | --- | --- | --- |
| **08:30 AM Triage** (`Ringkasan SDM` — `src/features/dashboard/components/TodayAttendanceExceptionPanel.tsx#L53-L87`, `src/features/dashboard/AdminDashboardPage.tsx#L168-L170`) | **5–7 clicks + external WhatsApp hunt.** `Panduan Mulai Cepat HR` occupies ~45% of `1280×800` above the fold even when the company already has `11` active employees & `2` finalized payrolls. | 1. **`Belum Hadir` ignores shift schedules:** Afternoon/night-shift staff and employees on scheduled `Day Off` appear inside **`Belum Hadir (10)`** at 08:30 AM alongside genuinely missing 08:00 staff.<br>2. **Dead-end `Periksa` CTA:** Clicking **`Periksa`** on an absent employee jumps to `/admin/attendance?date=YYYY-MM-DD`, which only queries rows that *already checked in*—landing HR on an empty table with no phone number. | 1. Auto-collapse `HrQuickStartGuide` once all 4 setup milestones exist in DB.<br>2. Cross-reference `employee_schedules` so `Belum Hadir` separates **`Belum Masuk (Jadwal Pagi)`**, **`Belum Mulai Shift (Siang/Malam)`**, and **`Libur Shift`**.<br>3. Replace dead-end `Periksa` on `Belum Hadir` with inline **`Hubungi (WA / Salin HP)`** + **`Ubah Shift / Catat Izin`**. |
| **Clearing Pending Requests** (`src/features/dashboard/AdminDashboardPage.tsx#L134-L143` → 3 separate pages) | **8–12 clicks across 4 routes.** Dashboard KPI `Pengajuan menunggu (5)` routes to `/admin/approval-monitoring` (monitoring/escalation table), not an actionable domain queue. | To clear `Cuti: 2 · Lembur: 2 · Koreksi: 1`, HR must visit `/admin/leaves`, then `/admin/overtime`, then `/admin/attendance-corrections` individually. | Deep-link each sub-count directly (`Cuti (2)` → `/admin/leaves`, `Lembur (2)` → `/admin/overtime`, `Koreksi (1)` → `/admin/attendance-corrections`), and provide inline **Setujui / Tolak** actions inside `/admin/approval-monitoring` for HR-stage requests. |
| **Sudden Sick Call → Shift Replacement** (`src/features/workforce/ScheduleCalendar.tsx#L198-L260`) | **6+ clicks + manual cross-checking.** `ScheduleCalendar` is a flat chronological row table rather than an Employee × Day grid. | When an operator calls in sick at 07:30 AM, HR cannot immediately see **who else in that department is Off today and didn't just finish a night shift** without scanning rows manually. | Add a compact **Employee × 7-Day Roster Matrix toggle** on `Kalender Jadwal` + an **"Available Standbys Today"** chip list inside the `Ubah Jadwal` modal. |
| **Month-End Payroll Pre-Flight** (`src/features/payroll/components/PayrollPeriodsTab.tsx#L168-L250`, `src/features/payroll/components/PayrollRecordInspector.tsx#L137-L215`) | **10+ clicks across 5 menus before generating draft.** | Before clicking **`Generate draft`** and **`Hitung Prorata & Statutory`**, HR gets **zero pre-flight warning** about pending leaves/overtime/corrections in that period, incomplete check-outs, or active employees missing salary/PTKP setup—and no **Net Variance vs Last Month (`Δ %`)** indicator to catch manual input anomalies before finalization. | Add a **Pre-Payroll Readiness Checklist Strip** at the top of `Periode & Slip` + a **`Δ vs Periode Lalu`** column/badge in the draft table & inspector. |

---

### Persona 2 — Department Manager (Between Meetings, Desktop & Mobile)

| Flow / Screen | Clicks / Friction Observed | Why a Real Manager Feels Friction | Concrete UX Fix |
| --- | --- | --- | --- |
| **Approving Team Requests in < 30s** (`/employee/approvals` — `src/features/approvals/components/EnterpriseApprovalInboxTab.tsx#L80-L167`) | **Blind inbox cards → forced tab-hopping (4–6 extra clicks per request).** | The default **`Kotak Masuk Persetujuan`** tab shows workflow metadata (`Izin & Cuti · Requester`, `Tahap 1: Atasan Langsung`, SLA deadline), **but omits the requested dates, leave type, overtime duration, and reason**. Managers must switch tabs just to see *which dates* are requested, and lack bulk approval (approving 4 items = 8 clicks + 4 modals). | Hydrate `EnterpriseApprovalInboxTab` cards with domain payload summaries (**Tanggal, Jenis/Durasi, Alasan, Sisa Kuota**) and enable 1-click / bulk **`Setujui Terpilih`** on `/employee/approvals`. |
| **Spotting Team Leave Collisions & Today's Team Status** (`src/features/approvals/components/TeamDomainApprovalQueues.tsx#L53-L92`) | **Manual mental math / external chat.** | When two members of the same department request leave on overlapping dates, the approval card displays **zero collision warning**. Managers on `/employee/*` mobile also lack a compact **"Kehadiran Tim Hari Ini"** bar. | Compute and render an inline amber badge on leave approval cards: **`Bentrok Tim: N rekan se-departemen juga cuti/mengajukan di tanggal ini`**, plus a collapsible **"Kehadiran Tim Hari Ini"** strip above `/employee/approvals`. |

---

### Persona 3 — Frontline / Regular Employee (100% Mobile `390×844`, In a Hurry)

| Flow / Screen | Clicks / Friction Observed | Why a Real Employee Feels Friction | Concrete UX Fix |
| --- | --- | --- | --- |
| **Forgot to Check Out Yesterday → Arrives at 07:55 AM Today** (`src/features/attendance/attendanceService.ts#L74-L86`, `src/features/attendance/EmployeeAttendancePage.tsx#L41-L46`, `#L160-L165`, `#L668-L770`) | **High confusion / accidental wrong punch.** | `getMyTodayAttendance` returns yesterday's unclosed record (`work_date = prevDate`, `check_out_at = null`) to support overnight shifts—**without indicating that the open session is from yesterday**. At 07:55 AM, a regular daytime worker sees **`Sudah check-in · Absen pulang`**. Additionally, in the `Riwayat` tab, a past day with `check_in_at` and `check_out_at = null` (`late_minutes = 0`) renders as **`Hadir` (green)** and **hides the `Ajukan koreksi` button**. | 1. When `todayRecord.work_date < todayIso`, display an explicit amber banner (**`Sesi kemarin belum check-out`**) with two distinct actions: **`Check-out Shift Malam`** vs **`Lupa Check-out Kemarin → Ajukan Koreksi`**.<br>2. Add `'belum_pulang'` (**`Belum Check-out`**, warning tone) to `getAttendanceHistoryStatus` on past dates and expose 1-tap **`Ajukan koreksi`** (`?date=...&type=missing_checkout`). |
| **GPS Slightly Off Indoors (`> 50 m` accuracy)** (`src/features/attendance/EmployeeAttendancePage.tsx#L183-L197`) | **Dead-end error loop at the lobby.** | Indoor mobile Wi-Fi/cell triangulation often returns `55–75 m` accuracy on the initial read. Currently it displays a dense error message and resets to `idle` with no warm-up retry and no escape hatch. | Auto-retry GPS once (`2.5s` warm-up) when `accuracy > 50 m` before failing, and append a 1-tap link beneath the error alert: **`Kendala GPS di gedung? Ajukan Koreksi Absensi`**. |
| **Submitting Sick Leave H+1 with Doctor's Note & Checking Balance** (`src/features/leaves/EmployeeLeavesPage.tsx#L255-L258`, `public.create_leave_request`) | **Hard-blocked on H+1 sick leave + balance tucked in Tab 2.** | 1. Both UI and `create_leave_request` RPC hard-block `startDate < today` (and RPC still uses `public.today_wita()`), even though sick employees typically submit **Izin Sakit** H+1/H+2 with a *Surat Keterangan Dokter*.<br>2. Remaining leave quota isn't prominently surfaced inside the `Ajukan Izin` form header before picking a balance-deducting type. | 1. Allow backdated submission (up to `H-7` on unlocked attendance periods) for `sick` & emergency `permission`.<br>2. Display an inline **`Sisa kuota tersedia: X hari kerja`** pill inside the `Ajukan Izin` form header. |

---

### Persona 4 — Director / Group Executive (`PI-HQ`, `PI-JKT`, `PI-SG` in 60 Seconds)

| Flow / Screen | Clicks / Friction Observed | Why a Real Executive Feels Friction | Concrete UX Fix |
| --- | --- | --- | --- |
| **Cross-Entity Contract Expiry & Cost Trend Triage** (`/admin/group-dashboard` — `src/features/companies/AdminGroupDashboardPage.tsx#L172-L188`) | **9+ clicks & 3 workspace switches** to audit expiring contracts across `PI-HQ`, `PI-JKT`, and `PI-SG`. | 1. `IDR` vs `SGD` payroll separation is clean, **but `Radar Kontrak & Probation (≤ 60 Hari)` only exists inside single-company `/admin/analytics`**, not at the Group level.<br>2. Empty/audit entities (`PI-AUD-B` with `0` active employees) add noise to comparison views.<br>3. Clicking a company row always lands on `/admin/dashboard` instead of preserving analytical intent (`Analitik` or `Payroll`) and selected period filters. | 1. Add a **Group Contract & Probation Expiry Strip (`≤ 60 Hari`)** across all authorized entities on `/admin/group-dashboard`.<br>2. Default-enable **`Sembunyikan entitas 0 karyawan aktif`** toggle.<br>3. Provide direct contextual drill-down links (**`Ringkasan` · `Analitik` · `Payroll`**) carrying the selected date range across company switch. |

---

## 2. Top 6 UX & Workflow Efficiency Upgrades (Comfort & Speed — Zero DB Migration)

1. **`[UX-1]` Past-Day Unclosed Check-Out Disambiguation & `Belum Check-out` History Action (ESS Mobile P0 Comfort):**
   - Separate legitimate overnight check-out from *"forgot to check out yesterday"* on `EmployeeAttendancePage.tsx` and `EmployeeDashboardPage.tsx`.
   - Flag past unclosed attendance records as **`Belum Check-out`** (warning chip) instead of **`Hadir`** (success chip), with a 1-tap pre-filled **`Ajukan koreksi`** (`?date=YYYY-MM-DD&type=missing_checkout`) link.

2. **`[UX-2]` Shift-Aware Morning Triage + 1-Click Contact / Follow-Up Actions on `Ringkasan SDM`:**
   - Cross-reference today's `employee_schedules` in `TodayAttendanceExceptionPanel.tsx` so scheduled `Day Off` and afternoon/night-shift workers are separated from genuinely missing morning staff.
   - Auto-collapse `HrQuickStartGuide` once all 4 setup milestones are completed in live data.
   - Replace dead-end `Periksa` CTA on `Belum Hadir` rows with inline **`Salin HP / Buka WhatsApp`** (`emp.phone`) + quick jump to **`Ubah Shift`** / **`Izin`**.

3. **`[UX-3]` Rich Payload Cards & Team Overlap Alert in Manager `Persetujuan Tim`:**
   - Hydrate `EnterpriseApprovalInboxTab.tsx` by matching `entity_id` against already-loaded `leaveQueue` / `overtimeQueue` / `correctionQueue` in `DelegatedApprovalsPage.tsx` so managers immediately see **dates, leave type / overtime hours, reason, and a live `Bentrok Tim` badge** without switching tabs.
   - Support 1-click **`Setujui`** (optional note) and bulk selection for managers while keeping mandatory `>= 3` char notes on Reject/Return.

4. **`[UX-4]` Pre-Payroll Readiness & Anomaly Gate on `/admin/payroll`:**
   - Add an inline **Pre-Flight Readiness Bar** on `PayrollPeriodsTab.tsx` checking: (a) pending Cuti/Lembur/Koreksi in the target month, (b) incomplete check-outs, (c) active employees missing base salary / PTKP, and (d) draft Net Pay variance **`Δ > 20%` vs previous finalized period** in the table & inspector, with 1-click jump links to resolve blockers.

5. **`[UX-5]` Indoor GPS Warm-Up Retry & Empathetic Fallback on Mobile Check-In:**
   - In `EmployeeAttendancePage.tsx`, perform one automatic high-accuracy GPS re-sample (`~2.5s` warm-up) when the initial indoor fix exceeds `50 m`, show clear progress copy (`Menstabilkan sinyal GPS…`), and provide a direct **`Kendala GPS di gedung? Ajukan Koreksi Absensi`** fallback link under GPS errors.

6. **`[UX-6]` Executive Group Drill-Down Intent Preservation & Empty-Entity Filter:**
   - In `AdminGroupDashboardPage.tsx`, add a **`Sembunyikan entitas tanpa karyawan aktif`** toggle (enabled by default), add a consolidated **Group Contract & Probation Radar (`≤ 60 Hari`)**, and add row-level drill-down shortcuts (**`Ringkasan` · `Analitik` · `Payroll`**) that carry the chosen period/date filter across workspace switches.

---

## 3. Top 4 Relatable Real-World Field Features to Add

### `[FEAT-1]` Backdated Sick & Emergency Leave Window (`H-7` with Mandatory Proof)
- **Real Field Problem:** Sick employees rarely submit leave *before* going to the clinic; they submit **Izin Sakit** H+1 or H+2 once they have a *Surat Keterangan Dokter*. Blocking `startDate < today` forces manual HR workarounds outside the app.
- **UI Placement:** `src/features/leaves/EmployeeLeavesPage.tsx` (`Ajukan Izin` tab — unlock `min` date up to 7 days back for `sick` / `permission` with clear helper text and mandatory proof notice).
- **Architecture Impact:** **Additive SQL Migration (1 RPC update)** — update `public.create_leave_request` (`SECURITY DEFINER SET search_path = ''`) to compute `v_today` in the employee's **company timezone** (replacing `today_wita()`) and allow `p_start_date >= v_today - 7` for `sick`/`permission` when the target date is not inside a locked attendance/finalized payroll period.

### `[FEAT-2]` Visual 7-Day Roster Matrix & Standby Replacement Picker (`Shift & Jadwal`)
- **Real Field Problem:** Operations/retail/clinic teams plan shifts in a **Who × Mon–Sun grid**, not a flat vertical table. When someone calls in sick, HR/supervisors need to click one cell and immediately pick an available colleague who is `Off` today and did not just work a night shift.
- **UI Placement:** View toggle (**`Matriks Mingguan` | `Tabel Daftar`**) inside `src/features/workforce/ScheduleCalendar.tsx` + **"Rekomendasi Pengganti Hari Ini"** chips in the cell edit modal.
- **Architecture Impact:** **100% Frontend-Only** (reuses existing `listEmployeeSchedules`, `employees`, `shifts`, and `assignEmployeeSchedule` RPC).

### `[FEAT-3]` Company Holiday Calendar (`Hari Libur Nasional & Cuti Bersama`)
- **Real Field Problem:** Currently `count_leave_working_days` excludes only Saturday–Sunday. Employees taking leave across national holidays (*Idul Fitri*, *Natal*, *Nyepi*, or Singapore public holidays in `PI-SG`) have holiday days deducted from their annual leave balance, and attendance analytics count holidays as expected workdays.
- **UI Placement:** New tab **`Hari Libur Perusahaan`** inside `/admin/workforce-scheduling` with 1-click **Preset Libur Nasional Indonesia / Singapura**, reflected in leave balance calculation and `TodayAttendanceExceptionPanel`.
- **Architecture Impact:** **Additive SQL Migration** (`public.company_holidays` table with strict company-scoped RLS + updating `public.count_leave_working_days` / `leave_working_dates` to exclude active company holidays).

### `[FEAT-4]` Unified HR "Inbox Tindakan Cepat" Across All Modules
- **Real Field Problem:** HR Admins currently split morning approval triage across `Monitoring Persetujuan` and 3 separate domain pages (`Izin & Cuti`, `Lembur`, `Koreksi Absensi`).
- **UI Placement:** Actionable **`Antrean Tindakan HR`** default view in `/admin/approval-monitoring` aggregating HR-stage `leave_requests`, `overtime_requests`, and `attendance_correction_requests` with inline evidence preview, leave collision indicators, and `BulkApprovalBar`.
- **Architecture Impact:** **100% Frontend-Only** (composes existing `listAdminLeaves`, `listAdminOvertimeRequests`, `listAdminAttendanceCorrections`, and `runBulkApprovalByEmployee`).

---

## 4. Priority Roadmap (Impact vs. Effort)

| Rank | ID | Item | Persona Helped | User Comfort Impact | Effort | DB Migration? |
| :---: | :---: | --- | --- | :---: | :---: | :---: |
| **1** | **`UX-1`** | Unclosed yesterday check-out banner + `Belum Check-out` status & 1-tap `Ajukan koreksi` | Employee (Mobile) | **Very High** | **Low (S)** | No (Frontend) |
| **2** | **`UX-3`** | Rich dates/reason payload + `Bentrok Tim` overlap badge + 1-tap approve in Manager Inbox | Dept Manager | **Very High** | **Low–Med (S–M)** | No (Frontend) |
| **3** | **`UX-2`** | Shift-aware `Belum Hadir` + auto-collapse Quick Guide + WhatsApp/Phone follow-up action | HR Admin | **Very High** | **Medium (M)** | No (Frontend) |
| **4** | **`UX-4`** | Pre-Payroll Readiness Checklist & Net Variance (`Δ %` vs prior month) before finalization | HR / Payroll | **High** | **Medium (M)** | No (Frontend) |
| **5** | **`UX-5`** | Indoor GPS auto-warm-up retry + empathetic `Koreksi Absensi` fallback link | Employee (Mobile) | **High** | **Low (S)** | No (Frontend) |
| **6** | **`UX-6`** | Group Dashboard `≤ 60d` Contract Radar + hide 0-headcount entities + contextual drill-down | Director / Exec | **High** | **Medium (M)** | No (Frontend) |
| **7** | **`FEAT-1`** | Backdated `H-7` Sick & Emergency Leave + company-timezone `create_leave_request` | Employee & HR | **Very High** | **Low–Med (S–M)** | **Yes (Additive RPC)** |
| **8** | **`FEAT-2`** | Visual 7-Day Employee × Day Roster Matrix + Standby Replacement suggestions | HR & Ops Manager | **High** | **Medium (M)** | No (Frontend) |
| **9** | **`FEAT-4`** | Unified HR Multi-Module Actionable Approval Queue (`Cuti + Lembur + Koreksi` in 1 screen) | HR Admin | **High** | **Medium (M)** | No (Frontend) |
| **10** | **`FEAT-3`** | Per-Company Holiday Calendar (`Libur Nasional & Cuti Bersama` ID/SG presets) | All Personas | **High** | **Med–High (M–L)** | **Yes (Additive Table + RPC)** |

### Recommended Execution Waves
- **Wave A — Daily Comfort & Morning Triage (`0` DB migrations):** `UX-1`, `UX-2`, `UX-3`, `UX-5`
- **Wave B — Payroll Safety, Executive Clarity & H-7 Sick Leave (`1` additive RPC migration):** `UX-4`, `UX-6`, `FEAT-1`
- **Wave C — Roster Matrix, Unified HR Queue & Holiday Calendar:** `FEAT-2`, `FEAT-4`, `FEAT-3`
