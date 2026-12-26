import { describe, expect, it } from 'vitest';
import { calculateHaversineMeters, formatTimeInTimezone } from '@/lib/geo';

describe('Gate G3 geo & timezone helpers', () => {
  it('computes zero distance for identical coordinates', () => {
    expect(calculateHaversineMeters(-5.147665, 119.432731, -5.147665, 119.432731)).toBe(0);
  });

  it('computes ~111 m for 0.001 degree latitude difference', () => {
    const dist = calculateHaversineMeters(-5.147, 119.432, -5.148, 119.432);
    expect(dist).toBeGreaterThan(105);
    expect(dist).toBeLessThan(115);
  });

  it('formats timestamps into company timezone', () => {
    // 2026-12-08T00:05:00Z is 08.05 WITA (UTC+8)
    expect(formatTimeInTimezone('2026-12-08T00:05:00Z', 'Asia/Makassar')).toBe('08.05 WITA');
    expect(formatTimeInTimezone(null, 'Asia/Makassar')).toBe('—');
  });
});
