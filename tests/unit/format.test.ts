import { describe, expect, it } from 'vitest';
import {
  formatDateID,
  formatIDR,
  formatIDRCompact,
  formatPercent,
  getInitials,
  maskNikDemo,
} from '@/lib/format';

describe('format utilities', () => {
  it('formats integer IDR without decimals', () => {
    expect(formatIDR(5_400_000)).toBe('Rp5.400.000');
    expect(formatIDR(0)).toBe('Rp0');
    expect(formatIDR(-150_000)).toBe('-Rp150.000');
    expect(formatIDR(null)).toBe('—');
  });

  it('formats compact IDR for chart axes', () => {
    expect(formatIDRCompact(15_500_000)).toBe('Rp15,5 jt');
    expect(formatIDRCompact(500_000)).toBe('Rp500 rb');
  });

  it('formats calendar ISO dates safely in Indonesian', () => {
    expect(formatDateID('2026-12-08')).toBe('8 Des 2026');
    expect(formatDateID('2025-05-01')).toBe('1 Mei 2025');
    expect(formatDateID(null)).toBe('—');
  });

  it('returns N/A when denominator is zero', () => {
    expect(formatPercent(7, 10)).toBe('70,0%');
    expect(formatPercent(2, 7, 2)).toBe('28,57%');
    expect(formatPercent(0, 0)).toBe('N/A');
  });

  it('masks synthetic NIK and extracts initials', () => {
    expect(maskNikDemo('7371010101990001')).toBe('••••••••••••0001');
    expect(getInitials('Andi Pratama')).toBe('AP');
  });

  it('normalizes parenthetical suffixes and edge cases in getInitials (DEF-G15A-09)', () => {
    const rawName = 'Raka Mahendra (Demo)';
    expect(getInitials(rawName)).toBe('RM');
    expect(rawName).toBe('Raka Mahendra (Demo)');
    expect(getInitials('Daniel Lim (Demo)')).toBe('DL');
    expect(getInitials('Evelyn Tan (Demo)')).toBe('ET');
    expect(getInitials('Andi (Lead) Pratama')).toBe('AP');
    expect(getInitials('Siti (Demo)')).toBe('SI');
    expect(getInitials('Sukarno')).toBe('SU');
    expect(getInitials('A')).toBe('A');
    expect(getInitials('(Demo)')).toBe('DE');
    expect(getInitials('')).toBe('PI');
    expect(getInitials('   ')).toBe('PI');
    expect(getInitials('()')).toBe('PI');
    expect(getInitials('---')).toBe('PI');
    expect(getInitials(null)).toBe('PI');
    expect(getInitials(undefined)).toBe('PI');
  });
});
