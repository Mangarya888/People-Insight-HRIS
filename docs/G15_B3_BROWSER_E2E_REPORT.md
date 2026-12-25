# G15-B.3 — Laporan Browser E2E & Visual QA

- **Tanggal:** 2026-12-21
- **Browser:** Chrome `159.0.8154.112` (headless CDP, profil terisolasi)
- **URL Lokal:** `http://127.0.0.1:5173` → `http://127.0.0.1:54321`
- **Kelas Bukti:** `PASS BROWSER E2E` — **`25/25 PASS | SHOTS=20`**
- **Integritas Data:** `PRE_BASELINE === POST_BASELINE = 7|9|4|1|3|0 | INTACT=true`

## Ringkasan Perjalanan (`J1–J12`)
| ID | Skenario | Status |
| :--- | :--- | :--- |
| `J1` | Leave submit → Notification Bell P4 (`1 belum dibaca`) → P4 approve → P1 approve final (`approved\|completed`) | PASS |
| `J2` | P4 return (`pending\|returned`) → P5 revise & resubmit (`pending\|manager`) | PASS |
| `J3` | P4 reject (`rejected\|completed`) | PASS |
| `J4` | Create & edit delegasi P4→P6 di `/admin/access-control` → P6 lihat `Via Delegasi` & linimasa → approve (`acted_via_delegation_id` count=1) | PASS |
| `J5` | Cabut delegasi → P6 langsung melihat `Enterprise Inbox (0)` | PASS |
| `J6` | Builder workflow sequential (`g15b3_seq_e2e`) → P4 Step 1 → P1 Step 2 (`approved\|g15b3_seq_e2e`) | PASS |
| `J7` | Workflow Parallel `ALL` (`P4` + `P6`) tetap `pending` setelah branch 1, menjadi `approved` setelah branch 2 | PASS |
| `J8` | Workflow Parallel `ANY` (`P4` / `P6`) langsung `approved` oleh approver pertama (`P6`) | PASS |
| `J9` | Filter SLA overdue & departemen → Eskalasi manual (`Eskalasi ×1`) → verifikasi linimasa `previous_status → new_status` | PASS |
| `J10` | Isolasi `PI-HQ` vs `PI-SG` + Company Switcher (`PeopleInsight HQ (IDR)` ↔ `PeopleInsight SG (SGD)`) tanpa stale cache | PASS |
| `J11` | Tab `Riwayat Keputusan` P4 menampilkan transisi `approved`/`returned`/`rejected` & catatan `[Delegasi]` | PASS |
| `J12` | Karyawan biasa `P5` diarahkan ke `/403` pada `/admin/access-control`, `/admin/approval-workflows`, `/admin/approval-monitoring` | PASS |

## Visual QA 4-Viewport (`1440/1280/768/390px`)
- `/admin/access-control` (`VQ_RBAC`): `overflowX=false` pada semua 4 viewport, `alerts=0`.
- `/employee/approvals` (`VQ_INBOX`): `overflowX=false` pada semua 4 viewport, `alerts=0`.
- `/admin/approval-workflows` (`VQ_WORKFLOWS`): `overflowX=false` pada semua 4 viewport, `alerts=0`.
- `/admin/approval-monitoring` (`VQ_MONITORING`): `overflowX=false` pada semua 4 viewport, `alerts=0`.
- Tambahan screenshot `j4_admin_delegation_panel`, `j10_pisg_monitoring`, `j11_approval_history`, `j12_forbidden_403` — seluruhnya diperiksa secara visual (Forest Green & Warm Ivory konsisten, tidak ada `WITA WITA` ganda).

## Telemetri Global
- `externalReqs`: **`0`**
- `httpErrors (>=400)`: **`0`**
- `consoleErrors`: **`0`**
- `pageExceptions`: **`0`**
- Port `5173` & `9222`: **`False` (bersih)**
