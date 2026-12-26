import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { DelegatedApprovalsPage } from '@/features/approvals/DelegatedApprovalsPage';
import { AdminDataPage } from '@/features/data-management/AdminDataPage';
import { AdminEmployeesPage } from '@/features/employees/AdminEmployeesPage';
import { AdminPayrollPage } from '@/features/payroll/AdminPayrollPage';

const TARGET_PAGES = [
  {
    path: 'src/features/payroll/AdminPayrollPage.tsx',
    componentsDir: 'src/features/payroll/components',
    exportName: 'AdminPayrollPage',
    exportedFn: AdminPayrollPage,
  },
  {
    path: 'src/features/data-management/AdminDataPage.tsx',
    componentsDir: 'src/features/data-management/components',
    exportName: 'AdminDataPage',
    exportedFn: AdminDataPage,
  },
  {
    path: 'src/features/employees/AdminEmployeesPage.tsx',
    componentsDir: 'src/features/employees/components',
    exportName: 'AdminEmployeesPage',
    exportedFn: AdminEmployeesPage,
  },
  {
    path: 'src/features/approvals/DelegatedApprovalsPage.tsx',
    componentsDir: 'src/features/approvals/components',
    exportName: 'DelegatedApprovalsPage',
    exportedFn: DelegatedApprovalsPage,
  },
] as const;

describe('Sprint 3B — [CODE-P2-1] Modularization of 4 Oversized Admin Pages (< 500 lines)', () => {
  it('reduces all 4 parent orchestrator pages below 500 lines (< 600 contract) while preserving named exports', () => {
    for (const item of TARGET_PAGES) {
      expect(typeof item.exportedFn, `${item.exportName} must remain a function export`).toBe(
        'function',
      );
      const absPath = resolve(process.cwd(), item.path);
      const lineCount = readFileSync(absPath, 'utf8').split(/\r?\n/).length;
      expect(
        lineCount,
        `${item.path} has ${lineCount} lines (expected < 500)`,
      ).toBeLessThan(500);
    }
  });

  it('extracts focused sub-components into each feature components/ folder with 0 hardcoded hex or formatTimeWita', () => {
    for (const item of TARGET_PAGES) {
      const dirPath = resolve(process.cwd(), item.componentsDir);
      expect(existsSync(dirPath), `${item.componentsDir} must exist`).toBe(true);
      const tsxFiles = readdirSync(dirPath).filter((f) => f.endsWith('.tsx'));
      expect(
        tsxFiles.length,
        `${item.componentsDir} must contain extracted .tsx sub-components`,
      ).toBeGreaterThanOrEqual(2);

      for (const file of tsxFiles) {
        const content = readFileSync(resolve(dirPath, file), 'utf8');
        expect(content).not.toMatch(/#[0-9A-Fa-f]{3,8}\b/);
        expect(content).not.toContain('formatTimeWita');
      }
    }
  });
});
