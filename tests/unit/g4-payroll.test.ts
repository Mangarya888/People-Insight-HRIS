import { describe, expect, it } from 'vitest';
import { computePayrollBreakdown } from '@/features/payroll/payrollService';
import { formatIDR } from '@/lib/format';

describe('Gate G4 Payroll calculation', () => {
  it('reconciles PRD manual example to Rp5.400.000', () => {
    const res = computePayrollBreakdown({
      baseSalary: 4_000_000,
      fixedAllowance: 300_000,
      mealRate: 25_000,
      presentDays: 20,
      overtime: 250_000,
      bonus: 500_000,
      deduction: 150_000,
    });

    expect(res.mealTotal).toBe(500_000);
    expect(res.gross).toBe(5_550_000);
    expect(res.net).toBe(5_400_000);
    expect(formatIDR(res.net)).toBe('Rp5.400.000');
  });

  it('computes negative net when deduction exceeds gross (must be blocked by server)', () => {
    const res = computePayrollBreakdown({
      baseSalary: 1_000_000,
      fixedAllowance: 0,
      mealRate: 0,
      presentDays: 0,
      overtime: 0,
      bonus: 0,
      deduction: 1_500_000,
    });

    expect(res.net).toBeLessThan(0);
  });
});
