import * as React from 'react';
import { render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { buildCorrectionTimestampsWita } from '@/features/attendance/attendanceCorrectionSchemas';
import { AuthContext, type AuthState } from '@/features/auth/useAuth';
import { LeavePoliciesPanel } from '@/features/leaves/components/LeavePoliciesPanel';
import { buildOvertimeTimestampsWita } from '@/features/overtime/overtimeSchemas';
import * as geo from '@/lib/geo';
import type { LeavePolicy } from '@/types/domain';

describe('Sprint 1 — [CODE-P0-2] Dynamic Timezone Offset for Corrections & Overtime', () => {
  it('computes +07:00 for Asia/Jakarta and +09:00 for Asia/Jayapura (including overnight shifts)', () => {
    const corrWib = buildCorrectionTimestampsWita({
      workDate: '2026-12-25',
      checkInTime: '22:00',
      checkOutTime: '06:00',
      isOvernightCheckout: true,
      timeZone: 'Asia/Jakarta',
    });

    expect(corrWib.proposedCheckInAt).toBe('2026-12-25T22:00:00+07:00');
    expect(corrWib.proposedCheckOutAt).toBe('2026-12-26T06:00:00+07:00');

    const corrWit = buildCorrectionTimestampsWita({
      workDate: '2026-12-31',
      checkInTime: '23:00',
      checkOutTime: '07:00',
      timeZone: 'Asia/Jayapura',
    });

    expect(corrWit.proposedCheckInAt).toBe('2026-12-31T23:00:00+09:00');
    expect(corrWit.proposedCheckOutAt).toBe('2027-01-01T07:00:00+09:00');

    const otWib = buildOvertimeTimestampsWita({
      workDate: '2026-12-25',
      startTime: '22:30',
      endTime: '01:30',
      isOvernight: true,
      timeZone: 'Asia/Jakarta',
    });

    expect(otWib.startAtIso).toBe('2026-12-25T22:30:00+07:00');
    expect(otWib.endAtIso).toBe('2026-12-26T01:30:00+07:00');
    expect(otWib.estimatedMinutes).toBe(180);

    const otWit = buildOvertimeTimestampsWita({
      workDate: '2026-12-25',
      startTime: '18:00',
      endTime: '20:30',
      timeZone: 'Asia/Jayapura',
    });

    expect(otWit.startAtIso).toBe('2026-12-25T18:00:00+09:00');
    expect(otWit.endAtIso).toBe('2026-12-25T20:30:00+09:00');
    expect(otWit.estimatedMinutes).toBe(150);
  });
});

describe('Sprint 1 — [CODE-P0-3] Company Local Date vs UTC toISOString().slice(0, 10)', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('returns 2026-12-26 in Asia/Makassar at 2026-12-25T17:30:00Z (01:30 WITA) and evaluates policy lifecycle using company local date', () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-12-25T17:30:00Z'));

    const getTodayFn = (geo as unknown as { getTodayInTimezoneISO?: (tz?: string) => string })
      .getTodayInTimezoneISO;
    expect(typeof getTodayFn).toBe('function');
    expect(getTodayFn?.('Asia/Makassar')).toBe('2026-12-26');
    expect(getTodayFn?.('Asia/Singapore')).toBe('2026-12-26');
    expect(getTodayFn?.('UTC')).toBe('2026-12-25');

    const policyEffectiveDec26: LeavePolicy = {
      id: 'pol-dec26',
      policy_code: 'ANNUAL_2026',
      leave_type_id: 'lt-1',
      version: 1,
      name: 'Cuti Tahunan 2026',
      effective_from: '2026-12-26',
      effective_to: null,
      annual_entitlement_days: 12,
      accrual_method: 'upfront_annual',
      proration_cutoff_day: 15,
      require_full_month_end: true,
      rounding_mode: 'half_up_2dp',
      allow_carry_forward: false,
      max_carry_forward_days: 0,
      carry_forward_expiry_months: null,
      allow_negative_balance: false,
      is_active: true,
      created_at: '2026-12-01T00:00:00Z',
    };

    const mockAuthValue: AuthState = {
      loading: false,
      context: null,
      companies: [
        {
          id: 'co-hq',
          group_id: 'grp-1',
          group_name: 'GRP-E2E',
          code: 'PI-HQ',
          legal_name: 'PeopleInsight HQ',
          display_name: 'PeopleInsight HQ',
          registration_number_demo: null,
          tax_id_demo: null,
          address: null,
          city: null,
          logo_url: null,
          timezone: 'Asia/Makassar',
          currency: 'IDR',
          is_active: true,
          is_default: true,
          is_current: true,
          membership_role: 'company_admin',
          employee_code_prefix: 'PI',
          default_work_start: '08:00',
          default_work_end: '17:00',
          default_late_grace_minutes: 15,
          allow_cross_dept_assignments: false,
          require_finance_overtime_approval: false,
          enable_enterprise_approval_engine: true,
        },
      ],
      activeCompanyId: 'co-hq',
      authNotice: null,
      signIn: vi.fn(),
      signOut: vi.fn(),
      refreshContext: vi.fn(),
      clearNotice: vi.fn(),
    };

    render(
      React.createElement(
        AuthContext.Provider,
        { value: mockAuthValue },
        React.createElement(LeavePoliciesPanel, {
          policies: [policyEffectiveDec26],
          leaveTypes: [],
          departments: [],
          loading: false,
          onRefresh: async () => {},
        }),
      ),
    );

    // At 01:30 WITA on 2026-12-26, a policy starting 2026-12-26 MUST be "Berlaku Saat Ini" (not "Terjadwal"!)
    expect(screen.getByText('Berlaku Saat Ini')).toBeInTheDocument();
  });
});
