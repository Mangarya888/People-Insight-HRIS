import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  parseAttendanceImportCsv,
  parseAttendanceImportMatrix,
} from '@/features/data-management/attendanceImportParser';

const MIGRATION_0042_PATH = resolve(
  process.cwd(),
  'supabase/migrations/0042_v290_payroll_and_import_hardening.sql',
);
const MIGRATION_0042_SQL = readFileSync(MIGRATION_0042_PATH, 'utf8');

function extractSqlFunction(sql: string, fnName: string): string {
  const marker = `CREATE OR REPLACE FUNCTION public.${fnName}(`;
  const start = sql.indexOf(marker);
  expect(start, `Function public.${fnName} must exist in 0042`).toBeGreaterThan(-1);
  const nextFn = sql.indexOf('CREATE OR REPLACE FUNCTION ', start + marker.length);
  return nextFn > start ? sql.slice(start, nextFn) : sql.slice(start);
}

describe('v2.9.0 Wave 2 — Attendance Import Parser Hardening', () => {
  it('parses semicolon-delimited CSV respecting quoted fields containing semicolons and escaped quotes', () => {
    const csv = [
      'Kode Karyawan;Tanggal;Jam Masuk;Jam Pulang;Catatan',
      'PI-001;02/03/2026;08.05;17.10;"Rapat klien; review ""Q1""; selesai tepat waktu"',
      'PI-002;03/03/2026;08:00;17:00;"Normal; tanpa split"',
    ].join('\r\n');

    const res = parseAttendanceImportCsv(csv);
    expect(res.headerError).toBeNull();
    expect(res.rows).toHaveLength(2);
    expect(res.rows[0]).toMatchObject({
      rowNumber: 2,
      employee_code: 'PI-001',
      work_date: '2026-03-02',
      check_in: '08:05',
      check_out: '17:10',
      notes: 'Rapat klien; review "Q1"; selesai tepat waktu',
      valid: true,
      reason: null,
    });
    expect(res.rows[1]).toMatchObject({
      rowNumber: 3,
      employee_code: 'PI-002',
      notes: 'Normal; tanpa split',
      valid: true,
    });
  });

  it('preserves exact physical 1-based row numbers when blank or whitespace-only rows exist', () => {
    const csv = [
      'employee_code,work_date,check_in,check_out,notes', // line 1
      'PI-001,2026-03-02,08:00,17:00,Baris 2', // line 2
      '', // line 3 (blank)
      '   , , , ,', // line 4 (whitespace only)
      'PI-002,2026-02-30,08:00,17:00,Tanggal invalid di baris 5', // line 5
      '', // line 6 (blank)
      'PI-003,2026-03-04,08:15,17:05,Valid di baris 7', // line 7
    ].join('\n');

    const res = parseAttendanceImportCsv(csv);
    expect(res.headerError).toBeNull();
    expect(res.rows).toHaveLength(3);
    expect(res.rows[0].rowNumber).toBe(2);
    expect(res.rows[1].rowNumber).toBe(5);
    expect(res.rows[1].valid).toBe(false);
    expect(res.rows[2].rowNumber).toBe(7);
    expect(res.rows[2].valid).toBe(true);

    // Also verifies matrix input with blank rows directly (e.g. spreadsheet rows)
    const matrixRes = parseAttendanceImportMatrix([
      [''], // row 1 (blank)
      ['employee_code', 'work_date', 'check_in', 'check_out'], // row 2 (header)
      ['', '', '', ''], // row 3 (blank)
      ['PI-001', '2026-03-02', '08:00', '17:00'], // row 4
    ]);
    expect(matrixRes.headerError).toBeNull();
    expect(matrixRes.rows).toHaveLength(1);
    expect(matrixRes.rows[0].rowNumber).toBe(4);
  });

  it('flags duplicate (employee_code, work_date) pairs within the same uploaded file with exact row numbers', () => {
    const csv = [
      'employee_code,work_date,check_in,check_out,notes', // line 1
      'pi-001,2026-03-02,08:00,17:00,Pertama', // line 2
      '', // line 3 (blank)
      'PI-002,2026-03-02,08:00,17:00,Unik', // line 4
      'PI-001,2026-03-02,08:15,17:10,Duplikat', // line 5
    ].join('\n');

    const res = parseAttendanceImportCsv(csv);
    expect(res.headerError).toBeNull();
    expect(res.rows).toHaveLength(3);

    expect(res.rows[0]).toMatchObject({ rowNumber: 2, valid: false });
    expect(res.rows[0].reason).toMatch(/Duplikat dalam berkas.*PI-001.*2026-03-02.*2, 5/i);

    expect(res.rows[1]).toMatchObject({ rowNumber: 4, employee_code: 'PI-002', valid: true });

    expect(res.rows[2]).toMatchObject({ rowNumber: 5, valid: false });
    expect(res.rows[2].reason).toMatch(/Duplikat dalam berkas.*PI-001.*2026-03-02.*2, 5/i);
  });

  it('flags check_out < check_in when both are provided while allowing missing or equal check_out', () => {
    const csv = [
      'employee_code,work_date,check_in,check_out,notes',
      'PI-001,2026-03-02,17:00,08:00,Terbalik jam',
      'PI-002,2026-03-02,08:00:30,08:00:10,Terbalik detik',
      'PI-003,2026-03-02,08:00,,Belum check-out',
      'PI-004,2026-03-02,08:00,08:00,Sama persis',
      'PI-005,2026-03-02,08:00,17:00,Normal',
    ].join('\n');

    const res = parseAttendanceImportCsv(csv);
    expect(res.headerError).toBeNull();
    expect(res.rows).toHaveLength(5);

    expect(res.rows[0].valid).toBe(false);
    expect(res.rows[0].reason).toMatch(/Jam pulang tidak boleh lebih awal dari jam masuk/i);

    expect(res.rows[1].valid).toBe(false);
    expect(res.rows[1].reason).toMatch(/Jam pulang tidak boleh lebih awal dari jam masuk/i);

    expect(res.rows[2].valid).toBe(true);
    expect(res.rows[3].valid).toBe(true);
    expect(res.rows[4].valid).toBe(true);
  });
});

describe('v2.9.0 Wave 2 — Migration 0042 SQL Security & Correctness Contracts', () => {
  it('enforces SECURITY DEFINER, SET search_path = "", and strict grants across all functions in 0042', () => {
    const fnNames = [
      'internal_sync_payroll_record_custom_components',
      'compute_payroll_period_statutory',
      'refresh_attendance_facts_for_company',
      'refresh_attendance_facts_v2',
      'admin_import_attendances',
    ];

    for (const fn of fnNames) {
      const body = extractSqlFunction(MIGRATION_0042_SQL, fn);
      expect(body, `${fn} must be SECURITY DEFINER`).toContain('SECURITY DEFINER');
      expect(body, `${fn} must set empty search_path`).toContain("SET search_path = ''");
      expect(body, `${fn} must REVOKE from anon`).toMatch(/REVOKE ALL ON FUNCTION public\.\w+\([^)]*\) FROM PUBLIC, anon/);
    }

    // Public RPCs must be granted to authenticated; internal helper must stay revoked from authenticated
    expect(MIGRATION_0042_SQL).toContain(
      'REVOKE ALL ON FUNCTION public.internal_sync_payroll_record_custom_components(uuid, date, date, uuid, uuid, integer) FROM PUBLIC, anon, authenticated;',
    );
    expect(MIGRATION_0042_SQL).toContain(
      'GRANT EXECUTE ON FUNCTION public.compute_payroll_period_statutory(uuid) TO authenticated;',
    );
    expect(MIGRATION_0042_SQL).toContain(
      'GRANT EXECUTE ON FUNCTION public.admin_import_attendances(jsonb, text, uuid) TO authenticated;',
    );
    expect(MIGRATION_0042_SQL).toContain(
      'GRANT EXECUTE ON FUNCTION public.refresh_attendance_facts_for_company(uuid, date, date, text, uuid) TO authenticated;',
    );
    expect(MIGRATION_0042_SQL).toContain(
      'GRANT EXECUTE ON FUNCTION public.refresh_attendance_facts_v2(date, date, text, uuid) TO authenticated;',
    );
  });

  it('hardens compute_payroll_period_statutory for mid-month prorata idempotency and post_lock_adjustment_queue financial impact', () => {
    const fn = extractSqlFunction(MIGRATION_0042_SQL, 'compute_payroll_period_statutory');

    // Mid-month joiner salary lookup uses period_end and persists unprorated source_base_salary
    expect(fn).toContain('sc.effective_from <= v_period.period_end');
    expect(fn).not.toContain('sc.effective_from <= v_period.period_start');
    expect(fn).toContain("'source_base_salary'");
    expect(fn).toContain("'source_fixed_allowance'");

    // Computes financial delta BEFORE updating post_lock_adjustment_queue status
    const deltaIdx = fn.indexOf('WITH applicable_adj AS');
    const lineItemIdx = fn.indexOf("'POST_LOCK_ADJ_EARN'");
    const updateQueueIdx = fn.indexOf('UPDATE public.post_lock_adjustment_queue q');
    expect(deltaIdx).toBeGreaterThan(-1);
    expect(lineItemIdx).toBeGreaterThan(deltaIdx);
    expect(updateQueueIdx).toBeGreaterThan(lineItemIdx);

    // Uses verified columns adjustment_type & delta_minutes
    expect(fn).toContain("q.adjustment_type = 'overtime_delta'");
    expect(fn).toContain("q.adjustment_type = 'worked_minutes_delta'");
    expect(fn).toContain('q.delta_minutes');

    // Preserves system post-lock line items inside internal_sync_payroll_record_custom_components
    const syncFn = extractSqlFunction(
      MIGRATION_0042_SQL,
      'internal_sync_payroll_record_custom_components',
    );
    expect(syncFn).toContain('AND component_definition_id IS NOT NULL');
  });

  it('hardens admin_import_attendances for day-off handling, approved leave conflicts, and cross-company TZ fact refresh', () => {
    const fn = extractSqlFunction(MIGRATION_0042_SQL, 'admin_import_attendances');

    // Explicit day-off branch skips office_locations late/early penalties
    expect(fn).toContain('v_is_day_off := (v_sched.id IS NOT NULL AND COALESCE(v_sched.is_day_off, false))');
    expect(fn).toMatch(/IF v_is_day_off THEN[\s\S]*?v_late_minutes := 0;[\s\S]*?v_early_leave_minutes := 0;/);

    // Approved leave conflict check rejects row before INSERT/UPDATE
    const leaveCheckIdx = fn.indexOf('FROM public.leave_requests lr');
    const insertIdx = fn.indexOf('INSERT INTO public.attendances');
    expect(leaveCheckIdx).toBeGreaterThan(-1);
    expect(leaveCheckIdx).toBeLessThan(insertIdx);
    expect(fn).toContain("lr.status = 'approved'");
    expect(fn).toContain('v_work_date BETWEEN lr.start_date AND lr.end_date');

    // Cross-company fact refresh uses target company timezone v_tz (not today_wita or v_company_id = v_active_company_id)
    expect(fn).not.toContain('v_company_id = v_active_company_id');
    expect(fn).not.toContain('today_wita()');
    expect(fn).toContain('(now() AT TIME ZONE v_tz)::date');
    expect(fn).toContain('public.refresh_attendance_facts_for_company(');
  });
});
