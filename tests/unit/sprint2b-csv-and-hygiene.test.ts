import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { previewEmployeeImportCsv } from '@/lib/csv';

function collectFiles(dir: string, exts: string[]): string[] {
  const out: string[] = [];
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    const st = statSync(full);
    if (st.isDirectory()) {
      out.push(...collectFiles(full, exts));
    } else if (exts.some((ext) => full.endsWith(ext))) {
      out.push(full);
    }
  }
  return out;
}

describe('Sprint 2B — [CODE-P1-1] CSV Calendar Validation & Code Hygiene Consolidation', () => {
  it('marks impossible calendar dates (2025-02-31, 2025-04-31) invalid and accepts 2025-02-28 & leap day 2024-02-29', () => {
    const csv = [
      'employee_code,full_name,department_code,position,hire_date,employment_type',
      'PI-901,Tanggal Mustahil Feb,ENG,Engineer,2025-02-31,permanent',
      'PI-902,Tanggal Mustahil Apr,ENG,Engineer,2025-04-31,permanent',
      'PI-903,Tanggal Valid Feb,ENG,Engineer,2025-02-28,permanent',
      'PI-904,Tanggal Valid Kabisat,ENG,Engineer,2024-02-29,contract',
    ].join('\n');

    const { headerError, rows } = previewEmployeeImportCsv(
      csv,
      new Set(['ENG']),
      new Set<string>(),
    );

    expect(headerError).toBeNull();
    expect(rows).toHaveLength(4);
    expect(rows[0].valid).toBe(false);
    expect(rows[1].valid).toBe(false);
    expect(rows[2].valid).toBe(true);
    expect(rows[3].valid).toBe(true);
  });

  it('consolidates requireSupabaseClient, removes src/lib/errors.ts, and deletes dead computePayrollBreakdown()', () => {
    const srcDir = resolve(process.cwd(), 'src');
    const srcFiles = collectFiles(srcDir, ['.ts', '.tsx']);

    // 1. Zero local function requireClient() declarations in src/
    const localRequireClients = srcFiles.filter((file) =>
      readFileSync(file, 'utf8').includes('function requireClient'),
    );
    expect(localRequireClients).toEqual([]);

    // 2. requireSupabaseClient is exported from src/lib/supabase.ts
    const supabaseSrc = readFileSync(resolve(srcDir, 'lib/supabase.ts'), 'utf8');
    expect(supabaseSrc).toContain('export function requireSupabaseClient');

    // 3. src/lib/errors.ts is deleted and zero imports remain in src/
    expect(existsSync(resolve(srcDir, 'lib/errors.ts'))).toBe(false);
    const legacyErrorImports = srcFiles.filter((file) =>
      readFileSync(file, 'utf8').includes('@/lib/errors'),
    );
    expect(legacyErrorImports).toEqual([]);

    // 4. Zero references to computePayrollBreakdown in src/
    const deadBreakdownRefs = srcFiles.filter((file) =>
      readFileSync(file, 'utf8').includes('computePayrollBreakdown'),
    );
    expect(deadBreakdownRefs).toEqual([]);
  });
});
