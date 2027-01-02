# PeopleInsight HRIS (v4.0.0)

**Multi-Company Human Resource Information System & Exception-Driven HR Business Intelligence**

[![Release v4.0.0](https://img.shields.io/badge/release-v4.0.0-2F6660?style=flat-square)](https://github.com/Mangarya888/People-Insight-HRIS/releases/tag/v4.0.0)
[![Live Demo](https://img.shields.io/badge/live-peopleinsight.vercel.app-13222E?style=flat-square)](https://peopleinsight.vercel.app)
[![PostgreSQL RLS](https://img.shields.io/badge/PostgreSQL%20RLS-83%2F83%20(100%25)-2F6660?style=flat-square)](#verified-engineering--quality-metrics)
[![Vitest](https://img.shields.io/badge/Vitest-403%2F403%20PASS-2F6660?style=flat-square)](#verified-engineering--quality-metrics)
[![Bundle Size](https://img.shields.io/badge/entry%20bundle-395.98%20kB-13222E?style=flat-square)](#verified-engineering--quality-metrics)

PeopleInsight HRIS is a production-grade, multi-entity HRIS and workforce intelligence platform built to unify daily employee operations, shift rostering, automated payroll, and executive HR analytics across multiple subsidiaries, timezones (`WIB`, `WITA`, `WIT`, `SGT`), and currencies (`IDR`, `SGD`).

**Live Application:** [https://peopleinsight.vercel.app](https://peopleinsight.vercel.app)

## Product Showcase

<table>
  <tr>
    <td colspan="2" align="center">
      <img src="docs/screenshots/HrisImage1.jpeg" alt="PeopleInsight HRIS — Screen 1" width="100%" />
      <br />
      <strong>Daily HR BI &amp; Shift-Aware Triage</strong><br />
      <sub>Real-time attendance monitoring, instant WhatsApp/phone-copy follow-up, SLA alerts, and weekly trend analytics.</sub>
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <img src="docs/screenshots/HrisImage2.jpeg" alt="PeopleInsight HRIS — Screen 2" width="100%" />
      <br />
      <strong>Multi-Entity Group Consolidation</strong><br />
      <sub>Cross-company executive view separating IDR &amp; SGD payroll totals, 60-day contract/probation radar, and entity drill-downs.</sub>
    </td>
    <td width="50%" valign="top">
      <img src="docs/screenshots/HrisImage3.jpeg" alt="PeopleInsight HRIS — Screen 3" width="100%" />
      <br />
      <strong>Database Reliability &amp; 100% RLS Audit</strong><br />
      <sub>Live PostgreSQL invariant checker verifying 100% Row-Level Security coverage, hardened <code>SECURITY DEFINER</code> functions, and outbox monitoring.</sub>
    </td>
  </tr>
</table>

## The Problem & Product Thesis

Growing multi-entity organizations frequently manage HR across disconnected tools: attendance in biometric exports or spreadsheets, shift coverage in chat threads, leave and overtime requests in ad-hoc forms, payroll calculations done manually at month-end, and executive summaries compiled after problems have already compounded.

Most entry-level HRIS tools act solely as passive record-keeping databases. **PeopleInsight HRIS** was designed around three engineering and product principles:

1. **Exception-Driven HR BI over Passive Dashboards:** Instead of forcing HR teams to hunt through tables, the workspace surfaces live daily anomalies (*Absent by Shift*, *Late*, *Unclosed Check-Out*, *SLA-Breaching Approvals*), 60-day contract/probation expiry radars at both company and group levels, pre-payroll readiness checks, and approval bottleneck metrics (*Mean Time To Approve*) right where action is taken.
2. **Native Multi-Company & Multi-Currency Isolation:** A single user can hold distinct roles across multiple legal entities (for example, `Finance Approver` in Bali HQ and `Company Admin` in Singapore) with instant company switching, company-timezone shift evaluation, per-company holiday calendars, and strict currency separation (`IDR` vs `SGD`) in group consolidation.
3. **Database-First Zero-Trust Security:** Access control is enforced at the PostgreSQL layer—not just in frontend routes—with 100% Row-Level Security coverage, hardened `SECURITY DEFINER` RPCs, strict CORS allowlisting, anti-privilege-escalation checks, and real-time session revocation when an account is suspended.

---

## Verified Engineering & Quality Metrics

| Engineering Pillar | Verified Production Status (`v4.0.0`) |
| :--- | :--- |
| **Database Schema** | **49** sequential PostgreSQL migrations (`0001`–`0049`) on Supabase |
| **Row-Level Security (RLS)** | **83 / 83** public tables protected with active RLS policies (`100%`) |
| **Server-Side Functions** | **239 / 239** `SECURITY DEFINER` functions hardened with locked `search_path` |
| **Account Lifecycle Edge Function** | `admin-account-lifecycle` **v4** (strict CORS allowlist, `group_admin` anti-escalation guard, proactive JWT refresh) |
| **Automated Test Suite** | **88 / 88** test files, **403 / 403** Vitest unit tests passing (`100%`) |
| **Static Analysis** | `0` TypeScript errors (`tsc --noEmit`), `0` ESLint errors/warnings |
| **Production Bundle** | **`395.98 kB`** entry JS chunk (`124.70 kB` gzip, `< 400 kB` budget) + lazy `20.12 kB` GL chunk |
| **Enterprise History & ERP GL (`v4.0.0`)** | Effective-dated **Assignment History (`as_of`) & Cost Center** (`0048`, `EXCLUDE USING gist`, `?as_of=YYYY-MM-DD`, Auto-`STALE` hook) + **Accounting GL Journal Export (`ERP-01`)** (`0049`, balanced `Total Debit === Total Credit` for `IDR` & `SGD`, anti CSV formula-injection) |
| **Governance & Concurrency (`v3.3.0`)** | Server-enforced Payroll **Maker-Checker** + **Auto-STALE** triggers (5 source tables), **Optimistic Locking** on single & bulk approvals, and **Explainable Payslip** audit trace (`IDR` & `SGD`) |
| **Micro-UX Comfort (`v3.3.1`)** | URL-synced filter & bulk selection persistence across drawers, exact KPI click-throughs + live `Data per HH.MM` freshness timestamp, self-explaining disabled buttons (`title` + `aria-describedby`), 1-thumb Mobile ESS bottom nav & Escape focus return |
| **Performance & UX Polish (`v3.2.0`)** | Zero-dep `45s` per-company SWR cache (**28× faster** warm `/admin/employees` navigation: `4,349 ms → 154 ms`), non-blocking account status pill, `0` Flash-of-Zero `(0)` |
| **Responsive & Preview Hygiene** | `0` horizontal overflow (`1280×800`, `1366×768`, `390×844`), `16px` mobile ESS inputs (zero iOS auto-zoom), `0` `<iframe>` PDF previews |
| **Code & Security Hygiene** | `0` hardcoded hex in TSX, `0` `window.alert`/`confirm`, `0` `dangerouslySetInnerHTML`, HSTS + strict CSP (`vercel.json`) |
| **Information Architecture** | **16-menu** streamlined sidebar (`12` visible on load, `0` clipping, `0` duplicate icons, `5` backward-compatible redirects) |
| **Live QA Verification (`v4.0.0`)** | **100% PASS** via Playwright (`1280×800` & `390×844`, `PI-HQ` IDR & `PI-SG` SGD GL balanced `0` imbalance, `0` console errors/warnings, `0` HTTP `>= 400`) |

---

## Core Capabilities

### 1. Exception-Driven HR BI, Shift-Aware Triage & Group Consolidation (`v3.0.0`)
- **Shift-Aware Morning Triage (`/admin/dashboard`):** Cross-references today's `employee_schedules` to separate genuinely absent morning staff from scheduled afternoon/night shifts and `Day Off` staff, paired with 1-click **WhatsApp (`wa.me`)** & **Copy Phone** follow-up actions and an auto-collapsing `HrQuickStartGuide` once setup milestones are complete.
- **Unified HR Actionable Queue (`/admin/approval-monitoring`):** Auto-defaults to **`Antrean Tindakan HR`** whenever pending HR-stage leaves, overtime, or attendance corrections exist—combining cross-module filtering, bulk actions, SLA monitoring, *Mean Time To Approve* (MTTA), and workflow management in one workspace.
- **Visual 7-Day Roster Matrix & Standby Picker (`/admin/workforce-scheduling`):** Toggle between **`Matriks Mingguan`** (Employee × Mon–Sun grid) and **`Tabel Daftar`**, with an inline **"Rekomendasi Pengganti Hari Ini"** standby picker inside the cell edit modal and a slide-over `Riwayat` audit drawer.
- **Per-Company Holiday Calendar (`0044`):** Dedicated `public.company_holidays` table with RLS and localized holiday presets (`Indonesia` / `Singapura`) per legal entity.
- **Group Executive Radar & Contextual Drill-Down (`/admin/group-dashboard`):** Surfaces cross-entity **Contract & Probation Expiry Radar (`<= 60 days`)**, defaults to hiding zero-staff entities, keeps `IDR` and `SGD` strictly separated, and lets executives jump directly into an entity's **`Ringkasan`**, **`Analitik`**, or **`Payroll`** view.

### 2. Streamlined 16-Menu Information Architecture & UX Simplification (`v3.1.0` — `SIMP-01..10`)
- **Zero-Clipping 16-Menu Sidebar:** Consolidated 4 tightly coupled sibling pages into clean parent tabs (`Verifikasi Dokumen` → `Karyawan`, `Koreksi Absensi` → `Absensi`, `Kebijakan & Saldo` → `Izin & Cuti`, `Atur Alur` → `Persetujuan`) with `Sistem & Pengaturan` collapsed by default so all 12 daily modules fit cleanly at `1280×800` and `1366×768` with `0` top-label clipping and `0` duplicate icons.
- **100% Backward-Compatible URL Redirects & `Ctrl+K` Quick Jump:** Legacy routes (`/admin/group`, `/admin/documents`, `/admin/attendance-corrections`, `/admin/leave-management`, `/admin/approval-workflows`) redirect cleanly to their parent tabs behind identical RBAC guards, while `Ctrl+K` surfaces instant module tab shortcuts.
- **Low-Clutter Operational Screens:**
  - `Struktur Organisasi`: Slimmed to 4 focused tabs (`Pohon Organisasi`, `Unit & Cabang`, `Departemen & Jabatan`, `Penugasan & Atasan`) with clean sub-toggles and `0` raw `<code>` tags.
  - `Payroll & Pajak`: Slimmed to 5 tabs with a 1-line `PayrollWorkflowStepper` + `Panduan` toggle, collapsible `Ringkasan per Departemen`, and responsive HTML payslip preview (`0` `<iframe>`).
  - `Hak Akses`: 4 tabs with structured Indonesian badges in `Audit Log RBAC` (`0` raw JSON dumps).
  - Modal-based creation workflows in `Perusahaan`, `Integrasi & Reliabilitas`, and `Atur Alur Persetujuan`, plus jargon-free plain-Indonesian copy in `Manajemen Data` and `Pengaturan Kantor`.

### 3. Payroll Readiness, Statutory Hardening & Bulk Operations
- **Pre-Payroll Readiness Strip & Net Variance (`Δ %`):** Non-blocking pre-flight checks on `/admin/payroll` highlight pending requests, past unclosed check-outs, and employees missing salary/PTKP setup before draft generation, paired with **`Δ vs Periode Lalu`** variance badges in draft tables and the record inspector.
- **Hardened Statutory Payroll Engine (`0042`):** Idempotent mid-month prorata lookup (`effective_from <= period_end`), accurate financial computation for `post_lock_adjustment_queue` rows, fixed/variable custom payroll components (with 5 Indonesian presets & PPh 21 taxability flags), BPJS & PPh 21 calculations, `Draft -> Final -> Paid` immutability, and responsive HTML + native PDF payslips.
- **Zero-Dependency Bulk Attendance Import (`CSV` & `.xlsx`):** Parses up to 1,000 rows per batch with localized aliases, timezone-aware shift evaluation (`compute_shift_window_tz`), `skip` / `overwrite` duplicate modes, locked-period protection, and automatic analytics refresh.
- **13-Template Report Export Center (`/admin/data`):** Dynamic date ranges + quick presets with in-app **Preview, CSV, XLSX, and PDF** exports, `report_export_logs` auditing, and PII scrubbing (excluding raw GPS coordinates and sensitive medical notes).

### 4. Mobile-First Employee Self-Service (`390×844`) & Manager Workflows
- **9 Mobile-Optimized Views (`0` horizontal overflow):** Dashboard, Attendance, Attendance Corrections, Leaves, Overtime, Digital Payslips, Team Approvals, Profile, and Settings.
- **Overnight vs Forgot-Checkout Disambiguation (`UX-1`):** Explicitly detects unclosed prior-day sessions (`Sesi kemarin belum check-out`) with two clear paths (`Check-out Shift Malam` vs `Lupa Check-out Kemarin → Ajukan Koreksi` with automatic `?date=&type=missing_checkout` form prefill) and classifies past unclosed records as **`Belum Check-out`**.
- **Resilient Geofenced Check-In (`UX-6`):** Auto-retries indoor GPS warm-up once when accuracy exceeds `50 m`, provides a 1-tap escape hatch to Attendance Corrections, evaluates office radius against the active company timezone, and stores selfie photos in private Storage via short-lived signed URLs.
- **Backdated `H-7` Sick & Emergency Leave (`0043`):** Allows employees to file **Sakit** or emergency **Izin Pribadi** up to 7 days back on unlocked periods (while keeping regular **Cuti Tahunan** locked to `>= today`), with an inline **`Sisa kuota tersedia`** pill right in the request form.
- **Rich Manager Approval Inbox (`/employee/approvals`):** Defaults to `Kotak Masuk Persetujuan` hydrated with leave dates, duration, reasons, bulk approval support, and live **`Bentrok Tim`** same-department overlap warnings.

### 5. Database-First RBAC, Account Lifecycle (`v4`) & Resilience (`v2.9.0`–`v2.9.1`)
- **6 Granular Roles:** `Group Executive / Super Admin`, `Company Admin`, `Finance Approver`, `Department Manager`, `Scoped HR Operator`, and `Employee Self-Service (ESS)`.
- **Zero-Trust Account Lifecycle (`admin-account-lifecycle` v4):** In-app provisioning, temporary password generation, forced first-login password updates (`must_change_password`), suspension with immediate session revocation (`internal_revoke_user_sessions`), `group_admin` anti-privilege-escalation enforcement, and strict CORS allowlisting (`STATIC_ALLOWED_ORIGINS` + `ALLOWED_ORIGINS`).
- **Frontend Production Resilience:** React `ErrorBoundary` wrapping both the application root and `AppShell` outlet, stale-permission `/403` flash guard during company switches, HSTS + hardened CSP security headers in `vercel.json`, and self-hosted *Prussian & Celadon* editorial typography (`Plus Jakarta Sans` + `IBM Plex Mono`) with the **Time-Aware Atmospheric Glass Atelier Login (`/login`)**.

---

## System Architecture

```mermaid
flowchart LR
    subgraph Client["Frontend (React + TypeScript + Vite)"]
        UI["16-Menu Editorial Admin BI & Mobile ESS"]
        AUTH["AuthContext + 45s SWR Cache + ErrorBoundary"]
        PARSER["Zero-Dep CSV & OOXML .xlsx Parser"]
    end

    subgraph Supabase["Supabase Cloud (Singapore)"]
        PG["PostgreSQL (49 Migrations, 83/83 RLS)"]
        RPC["239 Hardened SECURITY DEFINER RPCs"]
        RT["Realtime Engine (Live Operational Tables)"]
        EF["Edge Function: admin-account-lifecycle v4"]
        ST["Private Buckets (Short-Lived Signed URLs)"]
    end

    UI --> AUTH
    UI --> PARSER
    AUTH --> PG
    PARSER --> RPC
    AUTH --> EF
    EF --> PG
    UI <--> RT
    UI --> ST
```

### Tech Stack
- **Frontend:** React, TypeScript (`strict`), Vite, Tailwind CSS, Recharts, jsPDF, `@fontsource/plus-jakarta-sans`, `@fontsource/ibm-plex-mono`
- **Backend & Database:** Supabase (PostgreSQL, Row-Level Security, Realtime, Private Storage, Deno Edge Functions)
- **Testing & Tooling:** Vitest, Testing Library, ESLint, TypeScript
- **Deployment:** Vercel (Frontend + HSTS/CSP Security Headers) + Supabase Cloud (Backend)

---

## Live Production Sandbox Overview

The live deployment at [peopleinsight.vercel.app](https://peopleinsight.vercel.app) showcases multi-entity operations under **`PeopleInsight Holdings (GRP-E2E)`** across multiple legal entities (`PI-HQ` in `IDR · WITA`, `PI-JKT` in `IDR · WIB`, and `PI-SG` in `SGD · SGT`) with live attendance logs, shift schedules, pending approval queues, and finalized multi-currency payroll periods (`2026-06` & `2026-07`).

*For security, account credentials are intentionally excluded from this public repository. For a guided walkthrough or temporary sandbox access, please reach out directly.*

---

## Local Development & Quality Gates

### Prerequisites
- Node.js `18+` and npm
- A Supabase project configured with migrations `0001`–`0049` and the `admin-account-lifecycle` Edge Function (`v4`)

### Setup
```bash
# 1. Clone the repository
git clone https://github.com/Mangarya888/People-Insight-HRIS.git
cd People-Insight-HRIS

# 2. Install dependencies
npm install

# 3. Configure environment variables (placeholders only; never commit .env.local)
cp .env.example .env.local
# Populate VITE_SUPABASE_URL and VITE_SUPABASE_PUBLISHABLE_KEY

# 4. Run development server
npm run dev
```

### Verification Commands
```bash
npm run check       # Runs typecheck + lint + test + build in one command
npm run typecheck   # TypeScript strict check (0 errors)
npm run lint        # ESLint check (0 errors, 0 warnings)
npm test            # Vitest suite (88 files, 403 tests)
npm run build       # Production Vite bundle (395.98 kB entry chunk)
```

---

## Release v4.0.0 Highlights

1. **Effective-Dated Assignment History (`as_of`) & Cost Center (`0048`):**
   - Extends `public.employee_assignments` with effective-dated Cost Center codes (`cost_center_code`), office location, job title, employment status, base salary, currency, and audit metadata—protected at the database layer by an `EXCLUDE USING gist` anti-overlap constraint (`btree_gist`) and atomic previous-row closing inside `admin_record_employee_assignment`.
   - Adds a dedicated **`Riwayat Penugasan`** timeline tab inside the employee detail drawer, a historical **`?as_of=YYYY-MM-DD`** directory snapshot mode on `/admin/employees` powered by `get_employee_assignment_as_of`, and automatic **Auto-`STALE`** invalidation on overlapping draft payroll periods whenever assignment/salary history changes.
2. **Accounting GL Journal Export per Cost Center (`ERP-01`, `0049`):**
   - Introduces company-scoped `public.payroll_gl_mappings` (with 100% RLS isolation and idempotent synthetic Chart of Accounts seeds for both `IDR` and `SGD` entities) plus 3 hardened `SECURITY DEFINER` RPCs (`get_payroll_gl_mappings`, `upsert_payroll_gl_mapping`, `get_payroll_gl_journal`).
   - Resolves each employee's effective `cost_center_code` as of `period_end`, aggregates earnings, deductions, employer/employee statutory contributions (`PPh 21`, `BPJS`, `CPF`), and `net_pay_payable` with server-verified balance enforcement (`Total Debit === Total Credit`, tolerance `<= 0.01`), exposed via a lazy-loaded **Jurnal Akuntansi (GL)** panel (`20.12 kB` chunk), an accessible **Pemetaan Akun GL** modal, and RFC-4180 **Ekspor Jurnal CSV** with anti formula-injection (`=`, `+`, `-`, `@`) sanitization.

---

## Earlier Release History

- **`v3.3.1`** — *Micro-UX Comfort Polish*: URL-synced filter & bulk selection persistence across drawers (`/admin/employees`, `/admin/leaves`, `/admin/approval-monitoring`), exact KPI click-throughs + live `Data per HH.MM` freshness timestamp on `/admin/dashboard`, self-explaining disabled buttons (`title` + `aria-describedby` + inline hints), 1-thumb Mobile ESS bottom navigation, and stacked `Escape` focus return on `<Modal>`.

- **`v3.3.0`** — *Enterprise Governance & Traceability Upgrade (`0047`)*: Server-enforced Payroll Maker-Checker (`Pembuat != Penyetuju`) + 5-table Auto-STALE triggers & 1-click recalculation banner, Optimistic Locking (`expected_updated_at` / `CONFLICT_ALREADY_DECIDED`) on single & bulk approvals with honest partial-conflict summaries, and Explainable Payslip (`<PayslipMobilePreview />`) with source traces (`PPh 21 TER PMK 168/2023 + BPJS` / `CPF Statutory`) and Maker/Checker audit footer.

- **`v3.2.0`** — *Speed Polish, QA Hardening & Real-Case HR Workflows (`0045`–`0046`)*: Zero-dep `45s` per-company SWR query cache (`28×` faster warm navigation), non-blocking account status pill, `0` Flash-of-Zero `(0)`, custom payroll amount cap & confirmation + locked-period guard, reversed date-range validation on `/admin/analytics`, unified 1-click offboarding + WhatsApp phone field, team overlap badge on `/admin/leaves`, `16px` mobile ESS inputs, and accessible `/login` clock.

- **`v3.1.0`** — *UX Simplification (`SIMP-01..10`)*: 16-menu zero-clipping Sidebar IA with 5 backward-compatible redirects & `Ctrl+K` shortcuts, 4-tab `Struktur Organisasi`, 5-tab `Payroll & Pajak` with 1-line stepper & collapsed department summary, structured Indonesian `Audit Log RBAC`, slide-over schedule history drawer, modal creation workflows, and clean Indonesian operational copy.
- **`v3.0.0`** — *Real-User Daily Operations & Field Comfort (Wave A / B / C)*: Shift-aware morning triage with WhatsApp/Copy Phone actions, overnight vs forgot-checkout disambiguation, GPS indoor retry, rich Manager approvals with `Bentrok Tim` alerts, Pre-Payroll Readiness Strip & `Δ %` net variance, Group Contract Expiry Radar & contextual drill-down, backdated `H-7` sick/emergency leave (`0043`), Visual 7-Day Roster Matrix + standby picker, Unified HR Actionable Queue, and Per-Company Holiday Calendar (`0044`).
- **`v2.9.0 – v2.9.1`** — *Security, Statutory & Production Resilience Hardening*: Edge Function `v4` (`group_admin` anti-escalation + strict CORS allowlist), migration `0042` idempotent mid-month prorata & post-lock adjustments, React `ErrorBoundary`, HSTS/CSP headers, responsive HTML payslip preview (`0` `<iframe>`), and company-timezone ESS queries.
- **`v2.8.0`** — *Atmospheric Glass Atelier* login redesign (5-phase diurnal sky, sun-glint & firefly canvas, BI diurnal curve, timezone chips, compact mobile-only form view).
- **`v2.7.0 – v2.7.1`** — *Anti-Slop Design Elevation* (`KpiStrip`, self-hosted typography, hairline banners, left-border callouts) and E2E simulation UX refinements.
- **`v2.6.1`** — Zero-dependency bulk CSV/XLSX attendance import with shift-aware lateness calculation and locked-period guards.
- **`v2.5.0 – v2.5.2`** — Exception-Driven HR BI upgrade, 13-template export catalog, 100% closure of 6-pillar & Auth/RBAC audits, and real-time account suspension.
- **`v2.3.0 – v2.4.1`** — Bulk approvals, bulk shift & copy schedule, custom payroll components, itemized PDF payslips v2, `PersistentAppShell`, and in-app account lifecycle management.

---

## License

**All Rights Reserved — Portfolio Showcase.**  
This repository is publicly visible for technical review and portfolio evaluation. Commercial reuse, redistribution, or derivative hosting without prior written permission from the author is not permitted.
