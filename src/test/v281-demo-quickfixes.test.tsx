import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it } from 'vitest';
import { CorrectionAnalytics } from '@/features/analytics/CorrectionAnalytics';
import type { WorkforceAnalyticsSummary } from '@/features/analytics/workforceAnalyticsService';
import { getGreetingAndRhythm } from '@/features/auth/login/diurnalTheme';
import { TodayAttendanceExceptionPanel } from '@/features/dashboard/components/TodayAttendanceExceptionPanel';
import { PayrollWorkflowStepper } from '@/features/payroll/components/PayrollWorkflowStepper';
import type { AttendanceRecord, Employee, LeaveRequest } from '@/types/domain';

const EMPTY_SUMMARY: WorkforceAnalyticsSummary = {
  scheduled_working_days: 229,
  present_count: 201,
  late_arrivals: 5,
  early_departures: 0,
  absences: 28,
  approved_leave_days: 0,
  scheduled_shifts: 0,
  filled_shifts: 0,
  unfilled_shifts: 0,
  schedule_conflicts: 0,
  scheduled_hours: null,
  actual_hours: null,
  total_overtime_hours: 0,
  total_overtime_cost: 0,
  weekday_overtime_hours: 0,
  holiday_overtime_hours: 0,
  total_corrections: 3,
  approved_corrections: 1,
  rejected_corrections: 0,
  pending_corrections: 2,
  missing_checkin_count: 2,
  missing_checkout_count: 1,
};

describe('v2.8.1 Demo Quick-Fixes', () => {
  it('[P1-3] TodayAttendanceExceptionPanel excludes inactive employees from Sudah Hadir & Sedang Izin/Cuti', () => {
    const activeEmp = {
      id: 'e-active',
      employee_code: 'PI-001',
      full_name: 'Karyawan Aktif',
      status: 'active',
      department: { id: 'd-1', name: 'Ops' },
    } as unknown as Employee;

    const inactiveAtt = {
      id: 'att-inact',
      employee_id: 'e-inactive',
      work_date: '2026-12-29',
      check_in_at: '2026-12-29T00:00:00Z',
      check_out_at: null,
      late_minutes: 0,
      employee: { id: 'e-inactive', employee_code: 'OLD-1', full_name: 'Eks Karyawan' },
    } as unknown as AttendanceRecord;

    const inactiveLeave = {
      id: 'lv-inact',
      employee_id: 'e-inactive-2',
      leave_type: 'annual_leave',
      start_date: '2026-12-28',
      end_date: '2026-12-30',
      status: 'approved',
      employee: { id: 'e-inactive-2', employee_code: 'OLD-2', full_name: 'Eks Cuti' },
    } as unknown as LeaveRequest;

    render(
      <MemoryRouter>
        <TodayAttendanceExceptionPanel
          activeEmployees={[activeEmp]}
          todayAttendances={[inactiveAtt]}
          approvedLeavesToday={[inactiveLeave]}
          todayIso="2026-12-29"
          activeTimezone="Asia/Makassar"
        />
      </MemoryRouter>,
    );

    expect(screen.getByRole('tab', { name: /Belum Hadir.*1/i })).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: /Sedang Izin\/Cuti.*0/i })).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: /Sudah Hadir.*0/i })).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: /Terlambat.*0/i })).toBeInTheDocument();
  });

  it('[P1-5] CorrectionAnalytics shows clear non-repeating message when total_corrections > 0 and patterns is empty', () => {
    const { rerender } = render(
      <CorrectionAnalytics summary={EMPTY_SUMMARY} patterns={[]} />,
    );
    expect(
      screen.getByText(
        'Terdapat 3 pengajuan koreksi pada periode ini, namun belum ada karyawan dengan pola koreksi berulang (≥2 kali).',
      ),
    ).toBeInTheDocument();

    rerender(
      <CorrectionAnalytics
        summary={{ ...EMPTY_SUMMARY, total_corrections: 0 }}
        patterns={[]}
      />,
    );
    expect(
      screen.getByText('Belum ada pengajuan koreksi absensi pada rentang tanggal ini.'),
    ).toBeInTheDocument();
  });

  it('[P1-6] PayrollWorkflowStepper adapts labels for SGD vs IDR', () => {
    const { rerender } = render(
      <PayrollWorkflowStepper
        hasComponents={false}
        hasSelectedPeriod={false}
        hasBreakdowns={false}
        isFinalized={false}
        currency="SGD"
      />,
    );
    expect(screen.getByText('Isi gaji pokok & profil CPF')).toBeInTheDocument();
    expect(screen.getByText('3. Hitung CPF & Statutory SG')).toBeInTheDocument();

    rerender(
      <PayrollWorkflowStepper
        hasComponents={false}
        hasSelectedPeriod={false}
        hasBreakdowns={false}
        isFinalized={false}
        currency="IDR"
      />,
    );
    expect(screen.getByText('Isi gaji pokok & profil PTKP')).toBeInTheDocument();
    expect(screen.getByText('3. Hitung PPh 21 TER & BPJS')).toBeInTheDocument();
  });

  it('[P2-7] getGreetingAndRhythm shifts date by offsetHours across midnight (WIT 00:55)', () => {
    // 2026-12-28T15:55:00Z = 2026-12-28 23:55 WITA = 2026-12-29 00:55 WIT (Selasa, 29 Des)
    const nowMs = Date.parse('2026-12-28T15:55:00Z');
    const witResult = getGreetingAndRhythm(55, 'WIT · Timur', nowMs, 9);
    expect(witResult.greeting).toBe('Selamat malam');
    expect(witResult.rhythm).toContain('Selasa, 29 Des');

    const witaResult = getGreetingAndRhythm(23 * 60 + 55, 'PI-HQ · Bali', nowMs, 8);
    expect(witaResult.rhythm).toContain('Senin, 28 Des');
  });
});
