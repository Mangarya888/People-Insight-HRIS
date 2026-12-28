# PeopleInsight HRIS (v2.8.0)

**Multi-Company Human Resource Information System & Exception-Driven HR Business Intelligence**

[](https://peopleinsight.vercel.app)
[](https://github.com/Mangarya888/People-Insight-HRIS)
[](#)
[](#)

PeopleInsight HRIS is a production-grade, multi-entity HRIS and workforce intelligence platform built to unify daily employee operations, automated payroll, and executive HR analytics across multiple subsidiaries, timezones (`WIB`, `WITA`, `WIT`, `SGT`), and currencies (`IDR`, `SGD`).

**Live Application:** [https://peopleinsight.vercel.app](https://peopleinsight.vercel.app)

---

## The Problem & Product Thesis

Growing multi-entity organizations frequently manage HR across disconnected tools: attendance in biometric exports or spreadsheets, leave and overtime requests in chat apps, payroll calculations done manually at month-end, and executive summaries compiled after problems have already compounded.

Most entry-level HRIS tools act solely as passive record-keeping databases. **PeopleInsight HRIS** was designed around three engineering and product principles:

1. **Exception-Driven HR BI over Passive Dashboards:** Instead of forcing HR teams to hunt through tables, the workspace surfaces live daily anomalies (*Absent*, *Late*, *Unscheduled*, *SLA-breaching Approvals*), 60-day contract/probation expiry radars, and approval bottleneck metrics (*Mean Time To Approve*) right on the front page.
2. **Native Multi-Company & Multi-Currency Isolation:** A single user can hold distinct roles across multiple legal entities (for example, `Finance Approver` in Bali HQ and `Company Admin` in Singapore) with instant company switching, timezone-aware shift evaluation, and strict currency separation (`IDR` vs `SGD`) in group consolidation.
3. **Database-First Zero-Trust Security:** Access control is enforced at the PostgreSQL layer—not just in frontend routes—with 100% Row-Level Security coverage and real-time session revocation when an account is suspended.

---

## Verified Engineering & Quality Metrics

| Engineering Pillar | Verified Production Status (`v2.8.0`) |
| :--- | :--- |
| **Database Schema** | 40 sequential PostgreSQL migrations (`0001`–`0040`) on Supabase |
| **Row-Level Security (RLS)** | **81 / 81** public tables protected with active RLS policies (`100%`) |
| **Server-Side Functions** | **217 / 217** `SECURITY DEFINER` functions hardened with locked `search_path` |
| **Automated Test Suite** | **70 / 70** test suites, **303 / 303** Vitest unit tests passing |
| **Static Analysis** | `0` TypeScript errors (`tsc --noEmit`), `0` ESLint errors/warnings |
| **Production Bundle** | `389.18 kB` entry JS chunk (`< 500 kB` budget), `0` horizontal overflow |
| **Code Hygiene** | `0` `console.log`, `0` `dangerouslySetInnerHTML`, `0` hardcoded hex in TSX |
| **Live E2E Audit Score** | **9.5 / 10** (Production-Ready, `0` P0 blockers across 3 live entities) |

---

## Core Capabilities

### 1. Exception-Driven HR BI & Multi-Entity Group Consolidation
- **Daily Attendance Exception Panel:** Real-time 4-tab triage (*Not Checked In*, *Late*, *No Shift Assigned*, *All Anomalies*) for immediate operational follow-up.
- **Interactive KPI Strip & Drill-Downs:** Single-row editorial `KpiStrip` metrics that deep-link into pre-filtered operational views via URL query parameters.
- **Workforce Analytics (`/admin/analytics`):** Interactive department cross-filtering, Month-over-Month (MoM) deltas, Top 5 Attendance Risk ranking, overtime-to-payroll cost ratio, and an automated **Contract & Probation Expiry Radar (`<= 60 days`)**.
- **Group Executive Dashboard (`/admin/group`):** Cross-entity horizontal bar comparisons with one-click entity drill-down (`switchCompany`) and clean multi-currency totals (`IDR` and `SGD` separated accurately).
- **Approval Operations Monitoring:** Tracks *Mean Time To Approve* (MTTA in hours), identifies approval bottlenecks by stage/department, and supports CSV/XLSX export.

### 2. Database-First RBAC & Real-Time Account Lifecycle
- **6 Granular Roles:** `Group Executive / Super Admin`, `Company Admin`, `Finance Approver`, `Department Manager`, `Scoped HR Operator`, and `Employee Self-Service (ESS)`.
- **Strict Scope Isolation:** Every non-global permission grant is bound to `company_id`, and `department_manager` visibility is enforced directly in PostgreSQL RLS (`employee.view`).
- **In-App Account Provisioning (`admin-account-lifecycle` v2):** Admins can create login accounts alongside employee onboarding, trigger password resets, enforce first-login password updates (`must_change_password`), and suspend or reactivate accounts in-app.
- **Real-Time Session Revocation:** Suspending a user immediately invokes `internal_revoke_user_sessions(uuid)` and flags `is_current_user_suspended()`, terminating active sessions to `/login` with a clear suspension notice.
- **Proactive JWT Refresh:** Edge Function calls inspect token expiry (`<= 60s`) for proactive refresh and perform a single automatic retry on `401`.

### 3. Mobile-First Employee Self-Service (ESS)
- **9 Mobile-Optimized Views (`390×844`, 0 horizontal overflow):** Dashboard, Attendance, Leaves, Overtime, Attendance Corrections, Digital Payslips, Delegated Approvals, Real-Time Notifications, and Account Settings.
- **Geofenced GPS + Selfie Check-In:** Validates employee coordinates against office radius (rejecting out-of-range check-ins with exact distance) and stores selfie evidence in private Supabase Storage (`attendance-photos`) served via short-lived signed URLs.
- **Delegated Approval Inbox (`/employee/approvals`):** Defaults to the unified approval engine inbox with `?tab=` deep-linking and automatic legacy queue fallback.

### 4. Bulk Operations, Payroll Engine & Export Catalog
- **Zero-Dependency Bulk Attendance Import (`v2.6.1`):** Parses CSV and OOXML Excel (`.xlsx`) files up to 1,000 rows per batch with localized column aliases, timezone-aware shift lateness calculation (`compute_shift_window_tz`), `skip` / `overwrite` duplicate modes, locked-period protection, and automatic analytics fact table refresh.
- **Bulk Shift & Copy Schedule:** Mass-assign shifts and replicate monthly schedules across periods without conflicts.
- **Bulk Approval & Leave Balance Ledger:** Multi-select approvals for leaves, overtime, and attendance corrections with atomic leave ledger deductions.
- **Custom Payroll Components & Itemized PDF Payslips (v2):** Supports fixed/variable custom allowances (with 5 Indonesian presets and PPh 21 taxability flags), bulk component assignment, BPJS & PPh 21 calculations, double-submit guards (`submittingRef` + busy lock), and `Draft -> Final -> Paid` period locking.
- **13-Template Report Export Center (`/admin/data`):** Dynamic date ranges + 4 quick presets with in-app **Preview, CSV, XLSX, and PDF** exports, audit logging (`report_export_logs`), and PII scrubbing (excluding raw GPS coordinates and medical notes).

### 5. Editorial Anti-Slop Design (`v2.7.0`) & Atmospheric Glass Atelier Login (`v2.8.0`)
- **Typography & Palette:** Self-hosted `Plus Jakarta Sans` and `IBM Plex Mono` paired with a restrained *Prussian & Celadon* palette (`#13222E`, `#2F6660`, `#98C4BA`, `#F4F7F6`) and a persistent 6-pillar mini-rail shell (`PersistentAppShell`).
- **Time-Aware Login Experience (`/login`):** Features a 5-phase diurnal sky, automatic dusk-to-dawn glass polarity switching, a 2D interactive canvas (*Glass Sun-Glint* by day, *Organic Fireflies* from dusk to dawn), a BI diurnal spark-curve, interactive timezone chips (`WIB` / `WITA` / `WIT` / `SGT`), and a compact form-only centered mobile layout (`<= 767px`).

---

## System Architecture

```mermaid
flowchart LR
    subgraph Client["Frontend (React + TypeScript + Vite)"]
        UI["Editorial Admin BI & Mobile ESS"]
        AUTH["AuthContext + Proactive JWT Refresh"]
        PARSER["Zero-Dep CSV & OOXML .xlsx Parser"]
    end

    subgraph Supabase["Supabase Cloud (Singapore)"]
        PG["PostgreSQL (40 Migrations, 81/81 RLS)"]
        RPC["217 Hardened SECURITY DEFINER RPCs"]
        RT["Realtime Engine (5 Live Tables)"]
        EF["Edge Function: admin-account-lifecycle v2"]
        ST["Private Buckets (Signed URLs)"]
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
- **Frontend:** React, TypeScript, Vite, Tailwind CSS, Recharts, `@fontsource/plus-jakarta-sans`, `@fontsource/ibm-plex-mono`
- **Backend & Database:** Supabase (PostgreSQL, Row-Level Security, Realtime, Private Storage, Deno Edge Functions)
- **Testing & Tooling:** Vitest, Testing Library, ESLint, TypeScript (`strict`)
- **Deployment:** Vercel (Frontend) + Supabase Cloud (Backend)

---

## Visual Showcase

> Drop screenshots or short GIF captures into `docs/assets/` using the filenames below to render the visual gallery directly on GitHub.

| View | Preview Path |
| :--- | :--- |
| **Atmospheric Glass Atelier Login (`v2.8.0`)** | `docs/assets/login-atelier.png` |
| **Admin Dashboard & Daily Exception Panel** | `docs/assets/admin-dashboard-bi.png` |
| **Multi-Company Group Consolidation (`IDR` / `SGD`)** | `docs/assets/group-dashboard.png` |
| **Mobile ESS & Geofenced Attendance (`390×844`)** | `docs/assets/mobile-ess.png` |

---

## Live Production Sandbox Overview

The live deployment at [peopleinsight.vercel.app](https://peopleinsight.vercel.app) is populated end-to-end through the web UI (zero SQL seed scripts) under a synthetic multi-entity holding group **`PeopleInsight Holdings (GRP-E2E)`**:

| Entity Code | Subsidiary | Currency & Timezone | Active Staff | Attendance Records (`2026-06..12`) | Finalized Payroll (`2026-06` & `2026-07`) |
| :--- | :--- | :--- | :---: | :---: | :--- |
| `PI-HQ` | Bali HQ | `IDR` · `Asia/Makassar` (WITA) | 8 | 778 (CSV + Live GPS/Selfie) | Rp 131,985,554 |
| `PI-JKT` | PT PeopleInsight Jakarta | `IDR` · `Asia/Jakarta` (WIB) | 3 | 450 (Excel `.xlsx` Import) | Rp 57,900,636 |
| `PI-SG` | PeopleInsight Singapore Pte Ltd | `SGD` · `Asia/Singapore` (SGT) | 2 | 300 (CSV Import + Overwrite) | SGD 13,960 |

*For security, demo credentials are intentionally omitted from this public repository. For a guided walkthrough or temporary sandbox access, please reach out directly.*

---

## Local Development & Quality Gates

### Prerequisites
- Node.js `18+` and npm
- A Supabase project configured with migrations `0001`–`0040` and the `admin-account-lifecycle` Edge Function

### Setup
```bash
# 1. Clone the repository
git clone https://github.com/Mangarya888/People-Insight-HRIS.git
cd People-Insight-HRIS

# 2. Install dependencies
npm install

# 3. Configure environment variables (never commit .env)
cp .env.example .env
# Populate VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY

# 4. Run development server
npm run dev
```

### Verification Commands
```bash
npm run typecheck   # TypeScript strict check (0 errors)
npm run lint        # ESLint check (0 errors, 0 warnings)
npm test            # Vitest suite (70 files, 303 tests)
npm run build       # Production Vite bundle
```

---

## Release Highlights

- **`v2.8.0`** — *Atmospheric Glass Atelier* login redesign (5-phase diurnal sky, sun-glint & firefly canvas, BI diurnal curve, timezone chips, compact mobile-only form view).
- **`v2.7.0 – v2.7.1`** — *Anti-Slop Design Elevation* (`KpiStrip`, self-hosted typography, hairline banners, left-border callouts) and E2E simulation UX refinements.
- **`v2.6.1`** — Zero-dependency bulk CSV/XLSX attendance import with shift-aware lateness calculation and locked-period guards.
- **`v2.5.0 – v2.5.2`** — Exception-Driven HR BI upgrade, 13-template export catalog, 100% closure of 6-pillar & Auth/RBAC audits, and real-time account suspension.
- **`v2.3.0 – v2.4.1`** — Bulk approvals, bulk shift & copy schedule, custom payroll components, itemized PDF payslips v2, `PersistentAppShell`, and in-app account lifecycle management.

---

## License

**All Rights Reserved — Portfolio Showcase.**  
This repository is publicly visible for technical review and portfolio evaluation. Commercial reuse, redistribution, or derivative hosting without prior written permission from the author is not permitted.
