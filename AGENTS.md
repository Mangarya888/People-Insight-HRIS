# AGENTS.md — PeopleInsight

## Source of truth
Read `docs/PRD_PeopleInsight.md` completely before editing code. If it is not in docs yet, use `PRD_PeopleInsight.md` at the repository root. Read `docs/UI_UX.md` when available. If requirements conflict, stop the conflicting implementation, state the conflict, and propose the smallest PRD change. Do not invent missing business rules.

## Current project state
The approved HRIS 2.0 scope is recorded in `docs/PRD_PeopleInsight.md` v1.1. The current feature branch integrates migrations 0006–0007 and related UI; local lint, typecheck, unit tests, and build have passed, but SQL acceptance for the new migrations, live deployment, device UAT, and rendered visual QA remain unverified. Continue only the explicitly requested gate/scope. This remains a non-commercial university demo with five test accounts (one admin, four employees), one office, and Rp0 infrastructure budget. UI/UX direction is approved: Concept A, Forest Green & Warm Ivory. Do not claim deployment, SQL/RLS acceptance, or visual/device testing unless actually verified.

## Non-negotiable constraints
- React + Vite + strict TypeScript, Tailwind CSS, shadcn/ui, Supabase Auth/PostgreSQL/private Storage, SQL RPC, Recharts, jsPDF; Python/Pandas local only for data tools. Vercel Hobby. No extra servers or paid APIs.
- Keep public signup disabled; five accounts provisioned by the trusted project owner. Never embed secret/service_role keys in the frontend, VITE env vars, Git or logs. Never request credentials in chat. `.env.example` must contain placeholders only.
- RLS on every business table. Server-side role/ownership/status checks; no privileged direct writes from browser. Restrict RPC execute grants; secure function search_path. Test direct API cross-user access, not just route guards.
- Use only synthetic identity/payroll data and SAMPLE documents. Ask permission for actual camera/location UAT. No public buckets; short-lived authorized signed URLs. No continuous tracking.
- Server timestamps and geofence validation, unique attendance per employee/local day, revalidate on checkout. Browser GPS and selfie are not anti-fraud or biometric verification. No production bypass for time/location/roles.
- Payroll simulation only: integer IDR, closed month, final immutable snapshot, no tax/BPJS/proration or automatic bank transfer. Do not automatically deduct for leave or lateness.
- Dashboard must query real DB or explicitly labeled test fixtures; use idempotent SQL ETL, correct KPI definitions, safe CSV exports. Never present mock values as live data.
- UI in Indonesian, WITA timezone, IDR. Responsive and accessible. Use the agreed UI/UX document when available; do not add unnecessary modules.

## UI design quality (mandatory)
- Follow `docs/UI_UX.md` v1.1 sections 2 and 15: Forest Green & Warm Ivory, dark forest sidebar, ivory canvas, moss primary, semantic status colors, Inter, desktop-first HR and mobile-first employee. Use shared semantic tokens; do not restore old default theme or hardcode arbitrary colors.
- Avoid AI-generated dashboard tropes: decorative gradients/glass, giant welcome heroes, nested cards, excessive pills/icons, fake KPIs/trends, filler copy, inert actions, stock/AI imagery, unnecessary charts or new features. Data and operational workflow determine layout. No new paid assets or UI libraries.
- For UI changes, review actual rendered screenshots at relevant 1440/1280/768/390/360 widths when tools are available; verify VQ-01–08 in UI_UX.md, accessible interaction and data states. Report PASS/FAIL/BLOCKED with evidence, never invent screenshots or results. Human visual review is still required.

## Implementation workflow for each gate
1. Inspect existing files, Git status, dependencies and current PRD/UI docs. Never overwrite unrelated work. Report current state and prerequisite blockers.
2. List the PRD requirement IDs for this gate, planned files and migration changes. Implement only the requested gate and its necessary prerequisites. Make migrations reproducible; never reset/delete remote data without explicit approval.
3. Add unit, SQL/RLS and/or E2E tests matching acceptance criteria. For live/cloud operations requiring the owner or secrets, provide exact manual steps instead of claiming execution. Mock device data only in tests.
4. Run appropriate `npm ci`, lint, typecheck, unit tests and build; run DB/E2E tests if environment is available. Fix failures. Never change expected values to hide a bug. Do not claim tests passed if unavailable.
5. Return: summary, changed files, requirement IDs, commands actually run with results, acceptance criteria PASS/FAIL/BLOCKED, remaining risks and next gate recommendation. Update docs/test report. Keep unrelated scope unchanged.

## Gate order
G0 planning/UI → G1 foundation/auth/master/RLS → G2 ESS/docs → G3 attendance/leave → G4 payroll → G5 ETL/analytics/reporting → G6 QA/deploy/docs. Refer to the PRD for exact requirements and Definition of Done. Do not run all gates in one prompt.

## Zero-budget policy
Do not purchase, enable paid tiers, add custom domains, configure paid SMTP, or add metered AI calls. One personal Vercel project owner deploys. If a provider limit or missing external access blocks progress, document it and propose a no-cost workaround; do not silently change architecture or fabricate completion.
