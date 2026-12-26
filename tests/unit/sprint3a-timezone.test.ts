import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { formatTimeInTimezone } from '@/lib/geo';

function collectSrcFiles(dir: string): string[] {
  const out: string[] = [];
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    const st = statSync(full);
    if (st.isDirectory()) {
      out.push(...collectSrcFiles(full));
    } else if (full.endsWith('.ts') || full.endsWith('.tsx')) {
      out.push(full);
    }
  }
  return out;
}

describe('Sprint 3A — [CODE-P2-2] Dynamic Company Timezone Formatting & Zero formatTimeWita', () => {
  it('eliminates all formatTimeWita references across src/', () => {
    const files = collectSrcFiles(resolve(process.cwd(), 'src'));
    const offenders = files.filter((f) => readFileSync(f, 'utf8').includes('formatTimeWita'));
    expect(offenders).toEqual([]);
  });

  it('formats timestamps dynamically for Asia/Jakarta (WIB), Asia/Makassar (WITA), Asia/Jayapura (WIT), and Asia/Singapore (SGT)', () => {
    const sampleUtc = '2026-12-08T00:05:00Z';

    expect(formatTimeInTimezone(sampleUtc, 'Asia/Jakarta')).toBe('07.05 WIB');
    expect(formatTimeInTimezone(sampleUtc, 'Asia/Makassar')).toBe('08.05 WITA');
    expect(formatTimeInTimezone(sampleUtc, 'Asia/Jayapura')).toBe('09.05 WIT');
    expect(formatTimeInTimezone(sampleUtc, 'Asia/Singapore')).toBe('08.05 SGT');
    expect(formatTimeInTimezone(null, 'Asia/Jakarta')).toBe('—');
  });
});
