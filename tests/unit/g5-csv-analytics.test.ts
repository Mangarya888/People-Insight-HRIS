import { describe, expect, it } from 'vitest';
import {
  buildSafeCsv,
  previewEmployeeImportCsv,
  sanitizeCsvCell,
} from '@/lib/csv';
import { formatPercent } from '@/lib/format';

describe('Gate G5 CSV import, formula sanitization & KPI reconciliation', () => {
  it('classifies valid, missing, duplicate, and invalid department CSV rows', () => {
    const csv = [
      'employee_code,full_name,department_code,position,hire_date,employment_type',
      'PI-101,Rizky Ramadhan,ENG,QA Engineer,2026-02-02,permanent',
      'PI-102,,ENG,Intern,2026-04-01,intern',
      'PI-103,Dept Salah,XYZ,Staff,2026-04-01,permanent',
      'PI-104,Dup A,FIN,Staff,2026-04-01,contract',
      'PI-104,Dup B,FIN,Staff,2026-04-01,contract',
    ].join('\n');

    const res = previewEmployeeImportCsv(
      csv,
      new Set(['ENG', 'OPS', 'FIN']),
      new Set(['PI-001']),
    );

    expect(res.headerError).toBeNull();
    expect(res.rows).toHaveLength(5);
    expect(res.rows.filter((r) => r.valid)).toHaveLength(1);
    expect(res.rows.filter((r) => !r.valid)).toHaveLength(4);
  });

  it('neutralizes spreadsheet formula injection prefixes in CSV exports', () => {
    expect(sanitizeCsvCell('=cmd|"/C calc"!A0')).toBe('"\'=cmd|""/C calc""!A0"');
    expect(sanitizeCsvCell('+1234')).toBe("'+1234");
    expect(sanitizeCsvCell('-SUM(A1:A2)')).toBe("'-SUM(A1:A2)");
    expect(sanitizeCsvCell('@SUM(1,2)')).toBe('"\'@SUM(1,2)"');

    const csv = buildSafeCsv(['name', 'formula'], [
      { name: 'Andi, Pratama', formula: '=1+1' },
    ]);
    expect(csv).toContain('"Andi, Pratama"');
    expect(csv).toContain("'=1+1");
  });

  it('reconciles PRD KPI fixture (70% presence, 28,57% late rate, 10% absent)', () => {
    expect(formatPercent(7, 10, 1)).toBe('70,0%');
    expect(formatPercent(2, 7, 2)).toBe('28,57%');
    expect(formatPercent(1, 10, 1)).toBe('10,0%');
    expect(formatPercent(0, 0)).toBe('N/A');
  });
});
