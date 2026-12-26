import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
import * as React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { ChartCard } from '@/components/common/ChartCard';

function collectTsxFiles(dir: string): string[] {
  const out: string[] = [];
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    const st = statSync(full);
    if (st.isDirectory()) {
      out.push(...collectTsxFiles(full));
    } else if (full.endsWith('.tsx')) {
      out.push(full);
    }
  }
  return out;
}

describe('Sprint 2B — [UX-P1-2] PageTabs, ChartCard Empty/tableView, ExportDropdown & [UX-P1-3] Layout Polish', () => {
  it('renders PageTabs underline tabs and handles tab switching cleanly', async () => {
    const mod = await import('@/components/common/PageTabs');
    const PageTabs = mod.PageTabs;

    function TabHarness() {
      const [active, setActive] = React.useState<'a' | 'b'>('a');
      return (
        <div>
          <PageTabs
            value={active}
            onChange={setActive}
            items={[
              { id: 'a', label: 'Tab Pertama', count: 3 },
              { id: 'b', label: 'Tab Kedua' },
            ]}
          />
          <p data-testid="panel">{active === 'a' ? 'Isi A' : 'Isi B'}</p>
        </div>
      );
    }

    render(<TabHarness />);
    expect(screen.getByRole('tablist')).toBeInTheDocument();
    const tabA = screen.getByRole('tab', { name: /Tab Pertama/i });
    const tabB = screen.getByRole('tab', { name: /Tab Kedua/i });
    expect(tabA).toHaveAttribute('aria-selected', 'true');
    expect(tabB).toHaveAttribute('aria-selected', 'false');

    fireEvent.click(tabB);
    expect(tabB).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByTestId('panel')).toHaveTextContent('Isi B');
  });

  it('renders ChartCard empty state when all data is zero/empty and supports toggling accessible tableView', () => {
    render(
      <ChartCard
        title="Grafik Uji"
        subtitle="Subjudul"
        isEmpty
        emptyMessage="Belum ada data kehadiran pada periode ini."
        tableView={
          <table>
            <tbody>
              <tr>
                <td>Baris Tabel Uji</td>
              </tr>
            </tbody>
          </table>
        }
      >
        <div>Konten Grafik</div>
      </ChartCard>,
    );

    expect(screen.getByText('Belum ada data kehadiran pada periode ini.')).toBeInTheDocument();
    expect(screen.queryByText('Konten Grafik')).toBeNull();

    const toggleBtn = screen.getByRole('button', { name: 'Lihat tabel' });
    fireEvent.click(toggleBtn);
    expect(screen.getByText('Baris Tabel Uji')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Lihat grafik' })).toBeInTheDocument();
  });

  it('renders ExportDropdown with CSV, Excel (.xlsx), PDF menu items and closes on Escape or outside click', async () => {
    const mod = await import('@/components/common/ExportDropdown');
    const ExportDropdown = mod.ExportDropdown;
    const onExport = vi.fn();

    render(
      <div>
        <button type="button">Elemen Luar</button>
        <ExportDropdown onExport={onExport} />
      </div>,
    );

    const trigger = screen.getByRole('button', { name: /Ekspor/i });
    expect(trigger).toHaveAttribute('aria-expanded', 'false');

    fireEvent.click(trigger);
    expect(trigger).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByRole('menuitem', { name: /CSV/i })).toBeInTheDocument();
    expect(screen.getByRole('menuitem', { name: /Excel/i })).toBeInTheDocument();
    expect(screen.getByRole('menuitem', { name: /PDF/i })).toBeInTheDocument();

    // Close via Escape
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.queryByRole('menu')).toBeNull();

    // Re-open and close via outside click
    fireEvent.click(trigger);
    expect(screen.getByRole('menu')).toBeInTheDocument();
    fireEvent.mouseDown(screen.getByRole('button', { name: 'Elemen Luar' }));
    expect(screen.queryByRole('menu')).toBeNull();

    // Re-open and click Excel option
    fireEvent.click(trigger);
    fireEvent.click(screen.getByRole('menuitem', { name: /Excel/i }));
    expect(onExport).toHaveBeenCalledWith('xlsx');
    expect(screen.queryByRole('menu')).toBeNull();
  });

  it('verifies every ChartCard across src/features defines tableView and enforces Item 14 layout classes', () => {
    const featureFiles = collectTsxFiles(resolve(process.cwd(), 'src/features'));
    for (const file of featureFiles) {
      const content = readFileSync(file, 'utf8');
      const blocks = content.split('<ChartCard').slice(1);
      for (const block of blocks) {
        const endIdx = block.indexOf('</ChartCard>');
        const snippet = endIdx === -1 ? block : block.slice(0, endIdx);
        expect(
          snippet.includes('tableView='),
          `Missing tableView prop on <ChartCard> in ${file}:\n<ChartCard${snippet.slice(0, 120)}`,
        ).toBe(true);
      }
    }

    const payrollSrc = readFileSync(
      resolve(process.cwd(), 'src/features/payroll/AdminPayrollPage.tsx'),
      'utf8',
    );
    expect(payrollSrc).toContain('lg:grid-cols-5');

    const settingsSrc = readFileSync(
      resolve(process.cwd(), 'src/features/settings/SettingsPage.tsx'),
      'utf8',
    );
    expect(settingsSrc).toContain('lg:grid-cols-2');
    expect(settingsSrc).toContain('items-end');

    const attendanceSrc = readFileSync(
      resolve(process.cwd(), 'src/features/attendance/AdminAttendancePage.tsx'),
      'utf8',
    );
    const showLatestMatches = attendanceSrc.match(/Tampilkan terbaru/g) ?? [];
    expect(showLatestMatches.length).toBeLessThanOrEqual(1);
    expect(attendanceSrc).toMatch(/<label\s+htmlFor=/);
  });
});
