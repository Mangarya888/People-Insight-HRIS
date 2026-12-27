import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

function hexToRgb(hex: string): [number, number, number] {
  const clean = hex.replace('#', '');
  return [
    parseInt(clean.slice(0, 2), 16),
    parseInt(clean.slice(2, 4), 16),
    parseInt(clean.slice(4, 6), 16),
  ];
}

function relativeLuminance(hex: string): number {
  const [r, g, b] = hexToRgb(hex).map((v) => {
    const s = v / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrastRatio(fgHex: string, bgHex: string): number {
  const l1 = relativeLuminance(fgHex);
  const l2 = relativeLuminance(bgHex);
  const lighter = Math.max(l1, l2);
  const darker = Math.min(l1, l2);
  return (lighter + 0.05) / (darker + 0.05);
}

const TARGET_TOKEN_FILES = [
  'src/features/analytics/AdminAnalyticsPage.tsx',
  'src/features/analytics/AttendanceAnalytics.tsx',
  'src/features/analytics/OvertimeAnalytics.tsx',
  'src/features/analytics/ShiftCoverageAnalytics.tsx',
  'src/features/analytics/components/WorkforceAnalyticsTab.tsx',
  'src/features/companies/AdminGroupDashboardPage.tsx',
  'src/features/dashboard/AdminDashboardPage.tsx',
  'src/features/attendance/EmployeeAttendanceCorrectionsPage.tsx',
  'src/features/attendance/EmployeeAttendancePage.tsx',
  'src/features/leaves/EmployeeLeavesPage.tsx',
  'src/features/overtime/EmployeeOvertimePage.tsx',
];

const LEGACY_FOREST_HEXES = ['#426B4D', '#1C3829', '#A3B881', '#E0E3D8', '#59675D'];
const HARDCODED_UI_AND_CHART_HEXES = [
  '#FECACA',
  '#BBF7D0',
  '#FDE68A',
  '#CBD5E1',
  '#56758C',
  '#B45309',
  '#748375',
];

describe('Sprint 2A — [A11Y-P1-1] WCAG 2.1 AA Contrast & [DESIGN-P1-1] Prussian-Celadon Token Hygiene', () => {
  it('sets --muted-foreground to #4E6470 (>= 4.5:1 WCAG AA across card, background, and secondary) and defines semantic border & chart tokens', () => {
    const css = readFileSync(resolve(process.cwd(), 'src/styles/index.css'), 'utf8');

    const mutedMatch = css.match(/--muted-foreground:\s*(#[0-9A-Fa-f]{6})/);
    expect(mutedMatch?.[1]?.toUpperCase()).toBe('#4E6470');

    const mutedHex = mutedMatch![1];
    expect(contrastRatio(mutedHex, '#FFFFFF')).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(mutedHex, '#F4F7F6')).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(mutedHex, '#EDF2F0')).toBeGreaterThanOrEqual(4.5);

    expect(css).toMatch(/--destructive:\s*#B91C1C/i);
    expect(css).toMatch(/--danger-border:\s*#[0-9A-Fa-f]{6}/);
    expect(css).toMatch(/--success-border:\s*#[0-9A-Fa-f]{6}/);
    for (let i = 1; i <= 6; i += 1) {
      expect(css).toMatch(new RegExp(`--chart-${i}:\\s*#[0-9A-Fa-f]{6}`));
    }
  });

  it('eliminates all legacy Forest Green and hardcoded semantic/chart hexes from target feature files and locks Alpa to var(--destructive)', () => {
    for (const relPath of TARGET_TOKEN_FILES) {
      const content = readFileSync(resolve(process.cwd(), relPath), 'utf8');
      for (const legacyHex of LEGACY_FOREST_HEXES) {
        expect(
          content.toUpperCase().includes(legacyHex),
          `Found legacy Forest Green hex ${legacyHex} in ${relPath}`,
        ).toBe(false);
      }
      for (const hardcodedHex of HARDCODED_UI_AND_CHART_HEXES) {
        expect(
          content.toUpperCase().includes(hardcodedHex),
          `Found hardcoded hex ${hardcodedHex} in ${relPath}`,
        ).toBe(false);
      }
    }

    // Lock status Alpa (absent) to var(--destructive) consistently across Dashboard, Analytics, and Group BI
    const adminDash = readFileSync(
      resolve(process.cwd(), 'src/features/dashboard/AdminDashboardPage.tsx'),
      'utf8',
    );
    expect(adminDash).toMatch(/absent:\s*\{\s*label:\s*'Alpa',\s*color:\s*'var\(--destructive\)'\s*\}/);

    const adminAnalytics = readFileSync(
      resolve(process.cwd(), 'src/features/analytics/AdminAnalyticsPage.tsx'),
      'utf8',
    );
    expect(adminAnalytics).toMatch(/absent:\s*\{\s*label:\s*'Alpa',\s*color:\s*'var\(--destructive\)'\s*\}/);

    const attendanceAnalytics = readFileSync(
      resolve(process.cwd(), 'src/features/analytics/AttendanceAnalytics.tsx'),
      'utf8',
    );
    expect(attendanceAnalytics).toContain('stroke="var(--destructive)"');
    expect(attendanceAnalytics).toContain('fill="var(--destructive)"');

    const groupDash = readFileSync(
      resolve(process.cwd(), 'src/features/companies/AdminGroupDashboardPage.tsx'),
      'utf8',
    );
    expect(groupDash).toContain('dataKey="absent_days"');
    expect(groupDash).toContain('stroke="var(--destructive)"');
  });
});
