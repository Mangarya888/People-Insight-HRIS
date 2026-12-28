import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';
import { ChartCard } from '@/components/common/ChartCard';
import { FreshnessBanner } from '@/components/common/FreshnessBanner';
import { KpiStrip, MetricCard } from '@/components/common/MetricCard';
import { StatusChip } from '@/components/common/StatusChip';
import { buildReportCatalog } from '@/features/data-management/components/reportCatalog';

describe('v2.7.0 — Anti-Slop Design Elevation (Crisp & Editorial Utility)', () => {
  it('1. [Wave 1] configures self-hosted Plus Jakarta Sans + IBM Plex Mono and .font-data utility in index.css', () => {
    const css = readFileSync(resolve(process.cwd(), 'src/styles/index.css'), 'utf8');
    expect(css).toContain('@import "@fontsource/plus-jakarta-sans/400.css"');
    expect(css).toContain('@import "@fontsource/plus-jakarta-sans/700.css"');
    expect(css).toContain('@import "@fontsource/ibm-plex-mono/400.css"');
    expect(css).toContain('@import "@fontsource/ibm-plex-mono/600.css"');
    expect(css).not.toContain('@fontsource/inter');
    expect(css).toContain('--font-sans: "Plus Jakarta Sans"');
    expect(css).toContain('--font-mono: "IBM Plex Mono"');
    expect(css).toContain('.font-data');
  });

  it('2. [Wave 2] renders KpiStrip + MetricCard without hover:-translate-y-0.5 while preserving interactive drill-down & sparklines', () => {
    const onClick = vi.fn();
    const { container } = render(
      <MemoryRouter>
        <KpiStrip columns={4} ariaLabel="Ringkasan uji KPI">
          <MetricCard
            variant="strip"
            label="Karyawan aktif"
            value="12"
            helper="Master terdaftar"
            to="/admin/employees"
          />
          <MetricCard
            variant="strip"
            label="Hadir hari ini"
            value="10"
            sparklineData={[8, 9, 10]}
            onClick={onClick}
          />
          <MetricCard variant="strip" label="Statis" value="0" helper="Tanpa aksi" />
        </KpiStrip>
      </MemoryRouter>,
    );

    const strip = screen.getByRole('region', { name: 'Ringkasan uji KPI' });
    expect(strip).toHaveAttribute('data-kpi-strip', 'true');
    expect(strip.className).toContain('divide-x');
    expect(strip.className).toContain('rounded-[10px]');

    // Neither MetricCard containers nor EmployeeDashboardPage may use jumping hover:-translate-y-0.5
    const linkEl = screen.getByRole('link', { name: /Karyawan aktif/i });
    const btnEl = screen.getByRole('button', { name: /Hadir hari ini/i });
    const staticEl = screen.getByText('Statis').closest('div.min-w-0') as HTMLElement;
    for (const cardEl of [linkEl, btnEl, staticEl]) {
      expect(cardEl.className).not.toContain('hover:-translate-y-0.5');
      expect(cardEl.className).not.toContain('hover:shadow-md');
    }
    expect(container.innerHTML).not.toContain('hover:shadow-md');

    expect(linkEl).toHaveAttribute('href', '/admin/employees');

    fireEvent.click(btnEl);
    expect(onClick).toHaveBeenCalledTimes(1);

    const empDashSrc = readFileSync(
      resolve(process.cwd(), 'src/features/dashboard/EmployeeDashboardPage.tsx'),
      'utf8',
    );
    expect(empDashSrc).not.toContain('hover:-translate-y-0.5');
  });

  it('3. [Wave 2] renders StatusChip subtle variant with 6px dot (no border) and badge variant with border & icon', () => {
    render(
      <div>
        <StatusChip label="Hadir" tone="success" variant="subtle" />
        <StatusChip label="Terlambat" tone="warning" variant="badge" />
      </div>,
    );

    const subtleEl = screen.getByText('Hadir').closest('[data-chip-variant="subtle"]');
    expect(subtleEl).toBeTruthy();
    expect(subtleEl?.className).not.toContain('border');
    expect(subtleEl?.querySelector('.h-1\\.5.w-1\\.5.rounded-full')).toBeTruthy();
    expect(subtleEl?.querySelector('svg')).toBeNull();

    const badgeEl = screen.getByText('Terlambat').closest('[data-chip-variant="badge"]');
    expect(badgeEl).toBeTruthy();
    expect(badgeEl?.className).toContain('border');
    expect(badgeEl?.querySelector('svg')).toBeTruthy();
  });

  it('4. [Wave 2] renders ghost chart grid in ChartCard empty state and hairline metadata bar with natural HR copy in FreshnessBanner', () => {
    const onRefresh = vi.fn();
    const { container } = render(
      <div>
        <ChartCard
          title="Tren mingguan"
          isEmpty
          emptyMessage="Belum ada data kehadiran."
          tableView={<div>Tabel uji</div>}
        >
          <div>Grafik</div>
        </ChartCard>
        <FreshnessBanner
          rangeLabel="1 Des 2026 – 28 Des 2026"
          timezone="Asia/Makassar"
          lastRefreshed="28 Des 2026, 09:00"
          onRefresh={onRefresh}
        />
      </div>,
    );

    // ChartCard ghost grid (no border-dashed) + table toggle still works
    expect(container.querySelector('[data-ghost-chart="true"]')).toBeTruthy();
    expect(container.innerHTML).not.toContain('border-dashed');
    fireEvent.click(screen.getByRole('button', { name: 'Lihat tabel' }));
    expect(screen.getByText('Tabel uji')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Lihat grafik' }));
    expect(screen.getByText('Belum ada data kehadiran.')).toBeInTheDocument();

    // FreshnessBanner hairline bar + natural HR copy
    expect(container.querySelector('[data-freshness-bar="hairline"]')).toBeTruthy();
    expect(screen.getByText(/Periode data:/i)).toBeInTheDocument();
    expect(screen.queryByText(/Cakupan ETL:/i)).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Segarkan data' }));
    expect(onRefresh).toHaveBeenCalledTimes(1);
  });

  it('5. [Wave 4] replaces technical jargon with natural HR Indonesian copy across catalog and admin pages', () => {
    const catalog = buildReportCatalog({
      activeTimezone: 'Asia/Makassar',
      repStart: '2026-12-01',
      repEnd: '2026-12-28',
      canReportEmployees: true,
      canReportOrg: true,
      canReportAttendance: true,
      canReportLeave: true,
      canReportOvertime: true,
      canReportPayroll: true,
      canReportManagement: true,
    });

    const attSummary = catalog.find((c) => c.type === 'attendance_summary');
    const leaveBal = catalog.find((c) => c.type === 'leave_balance');
    expect(attSummary?.title).toBe('Rekap Absensi Periode');
    expect(leaveBal?.title).toBe('Saldo & Pemakaian Cuti');

    const adminDash = readFileSync(
      resolve(process.cwd(), 'src/features/dashboard/AdminDashboardPage.tsx'),
      'utf8',
    );
    expect(adminDash).toContain('Pantauan kehadiran, izin, dan operasional hari ini.');
    expect(adminDash).not.toContain('Ringkasan operasional dari database.');
    expect(adminDash).not.toContain('animate-pulse');

    const monitoring = readFileSync(
      resolve(process.cwd(), 'src/features/approvals/AdminApprovalMonitoringPage.tsx'),
      'utf8',
    );
    expect(monitoring).toContain('Total Pengajuan');
    expect(monitoring).toContain('Menunggu keputusan');
    expect(monitoring).toContain('Sesuai filter aktif');
    expect(monitoring).not.toContain('Total Instance');

    const analytics = readFileSync(
      resolve(process.cwd(), 'src/features/analytics/AdminAnalyticsPage.tsx'),
      'utf8',
    );
    expect(analytics).toContain('Ringkasan Saldo Cuti Aktif');
    expect(analytics).not.toContain('Ringkasan Saldo Cuti (Ledger Aktif)');

    const exportTab = readFileSync(
      resolve(process.cwd(), 'src/features/data-management/components/ReportsExportTab.tsx'),
      'utf8',
    );
    expect(exportTab).toContain('Arsip internal perusahaan');
    expect(exportTab).not.toContain('Data sintetis (non-filing)');
  });
});
