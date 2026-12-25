# G15-B.3 — Laporan Pengujian Konkurensi (2-Session PostgreSQL)

- **Tanggal:** 2026-12-21
- **Lingkungan:** PostgreSQL `17.12` lokal (`127.0.0.1:54322`)
- **Skrip:** `scratch/run_g15b3_concurrency.ps1`
- **Kelas Bukti:** `PASS CONCURRENCY` — **`8/8 PASSED, 0 FAILED`**
- **Integritas Data:** `PRE_BASELINE === POST_BASELINE = 7|1|3|4 | INTACT=True`

## Hasil Skenario (`C1–C8`)
| ID | Skenario | Bukti Lock / Serialisasi | Hasil |
| :--- | :--- | :--- | :--- |
| `C1` | Dua approver paralel pada instance sama | `b3_c1_s1\|PgSleep\|true\|true; b3_c1_s2\|advisory\|false\|true` | PASS (`S1=1018ms`, `S2=666ms INVALID_STATUS`, `approved_rows=1`) |
| `C2` | Approve vs Reject | Advisory lock kanonik | PASS (`approved\|1`, `S2 INVALID_STATUS`) |
| `C3` | Approve vs Return | Advisory lock kanonik | PASS (`returned`, `S2 INVALID_STATUS`, 0 lost update) |
| `C4` | Submit vs Cancel | `approval_submit:leave:<id>` | PASS (`orphan_instances=0`, `S2 INVALID_STATUS`) |
| `C5` | Revoke delegasi vs delegated approval | `b3_c5_approve\|advisory\|false\|true; b3_c5_revoke\|PgSleep\|true\|true` (`rbac_delegation:<id>`) | PASS (`S1=1030ms revoke`, `S2=660ms FORBIDDEN`, state `pending`) |
| `C6` | Update workflow (`v1→v2`) vs submit baru | `approval_workflows FOR UPDATE` | PASS (snapshot atomik `1\|1\|1`, 0 torn read) |
| `C7` | Eskalasi SLA vs approval manual | `approval_instance:<id>` | PASS (`escalated_count=0`, state `approved\|0`) |
| `C8` | Parallel idempotency retry (`idem-c8-shared`) | Unique idempotency + lock | PASS (`1` decision & `1` notification) |
