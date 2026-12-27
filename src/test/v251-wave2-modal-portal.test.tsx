import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { Modal } from '@/components/ui/modal';
import { AuthContext, type AuthState } from '@/features/auth/useAuth';
import { LeaveTypesPanel } from '@/features/leaves/components/LeaveTypesPanel';
import { NotificationBell } from '@/features/notifications/NotificationBell';
import { PayrollConfirmationModals } from '@/features/payroll/components/PayrollConfirmationModals';
import type { PayrollPeriod, PayrollRecord } from '@/types/domain';

vi.mock('@/lib/supabase', () => {
  const client = {
    channel: vi.fn(() => ({
      on: vi.fn().mockReturnThis(),
      subscribe: vi.fn().mockReturnThis(),
    })),
    removeChannel: vi.fn(),
  };
  return {
    isSupabaseConfigured: false,
    supabase: client,
    requireSupabaseClient: () => client,
  };
});

vi.mock('@/features/notifications/notificationService', () => ({
  getMyNotifications: vi.fn().mockResolvedValue({ unread_count: 1, items: [] }),
  markNotificationRead: vi.fn().mockResolvedValue(undefined),
  markAllNotificationsRead: vi.fn().mockResolvedValue(undefined),
}));

vi.mock('@/features/payroll/payslipPdf', () => ({
  downloadPayslipPdf: vi.fn(),
}));

function collectTsxFiles(dir: string): string[] {
  const out: string[] = [];
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    const st = statSync(full);
    if (st.isDirectory()) {
      out.push(...collectTsxFiles(full));
    } else if (entry.endsWith('.tsx')) {
      out.push(full);
    }
  }
  return out;
}

function makeAuthState(): AuthState {
  return {
    loading: false,
    permissionsLoading: false,
    context: {
      user_id: 'u-1',
      role: 'admin',
      employee_id: null,
      employee_code: null,
      full_name: 'Admin Uji',
      employee_status: null,
      department_name: null,
    },
    permissions: null,
    permissionsError: null,
    companies: [],
    activeCompanyId: '00000000-0000-4000-8000-000000000010',
    companySwitchNonce: 0,
    switchingCompany: false,
    authNotice: null,
    signIn: vi.fn().mockResolvedValue({ ok: true, role: 'admin' }),
    signOut: vi.fn().mockResolvedValue(undefined),
    refreshContext: vi.fn().mockResolvedValue(undefined),
    refreshPermissions: vi.fn().mockResolvedValue(undefined),
    switchCompany: vi.fn().mockResolvedValue({ ok: true }),
    clearNotice: vi.fn(),
  };
}

describe('v2.5.1 Wave 2 — Portal Modal, Drawer & Escape Accessibility (BUG-P1-03)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('renders <Modal variant="drawer"> inside document.body portal and closes on Escape / backdrop unless guarded', () => {
    const onClose = vi.fn();
    const { container, rerender } = render(
      <div data-testid="app-root">
        <Modal
          open={true}
          onClose={onClose}
          variant="drawer"
          size="lg"
          title="Detail Drawer Uji"
          ariaLabel="Drawer Uji Portal"
        >
          <p>Isi drawer</p>
        </Modal>
      </div>,
    );

    const dialog = screen.getByRole('dialog', { name: 'Drawer Uji Portal' });
    // Mounted via createPortal directly into document.body (outside app-root)
    expect(dialog.parentElement).toBe(document.body);
    expect(container.querySelector('[role="dialog"]')).toBeNull();
    expect(dialog.className).toContain('justify-end');

    // Escape closes drawer
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(onClose).toHaveBeenCalledTimes(1);

    // Busy guards block Escape & backdrop close
    onClose.mockClear();
    rerender(
      <div data-testid="app-root">
        <Modal
          open={true}
          onClose={onClose}
          variant="drawer"
          size="lg"
          title="Detail Drawer Uji"
          ariaLabel="Drawer Uji Portal"
          closeOnBackdrop={false}
          closeOnEscape={false}
          closeDisabled={true}
        >
          <p>Sedang memproses</p>
        </Modal>
      </div>,
    );

    const guardedDialog = screen.getByRole('dialog', { name: 'Drawer Uji Portal' });
    fireEvent.keyDown(document, { key: 'Escape' });
    fireEvent.mouseDown(guardedDialog);
    expect(onClose).not.toHaveBeenCalled();
  });

  it('migrated LeaveTypesPanel dialog mounts via portal in document.body and closes on Escape', () => {
    render(
      <LeaveTypesPanel
        leaveTypes={[]}
        loading={false}
        onRefresh={vi.fn().mockResolvedValue(undefined)}
      />,
    );

    fireEvent.click(screen.getByRole('button', { name: /Tambah Jenis Izin/i }));
    const dlg = screen.getByRole('dialog', { name: 'Tambah jenis izin' });
    expect(dlg.parentElement).toBe(document.body);

    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.queryByRole('dialog', { name: 'Tambah jenis izin' })).toBeNull();
  });

  it('migrated PayrollConfirmationModals mounts via portal, closes PDF preview on Escape, and respects busy guard', () => {
    const period: PayrollPeriod = {
      id: 'per-1',
      period_start: '2026-11-01',
      period_end: '2026-11-30',
      status: 'draft',
      finalized_by: null,
      finalized_at: null,
      created_at: '2026-11-30T00:00:00Z',
      updated_at: '2026-11-30T00:00:00Z',
    };
    const record: PayrollRecord = {
      id: 'rec-1',
      period_id: 'per-1',
      employee_id: 'emp-1',
      employee_code_snapshot: 'E2E-001',
      name_snapshot: 'Andi Uji',
      department_id: 'dept-1',
      department_name_snapshot: 'Engineering',
      base_salary: 8000000,
      fixed_allowance: 1000000,
      meal_rate: 50000,
      present_days: 20,
      meal_total: 1000000,
      overtime: 0,
      bonus: 0,
      deduction: 0,
      gross: 10000000,
      net: 10000000,
      payment_status: 'unpaid',
      paid_at: null,
    };

    const onCancelFinalize = vi.fn();
    const onClosePreview = vi.fn();

    const { rerender } = render(
      <PayrollConfirmationModals
        monthInput="2026-11"
        showRegenerateConfirm={false}
        generating={false}
        onCancelRegenerate={vi.fn()}
        onConfirmRegenerate={vi.fn()}
        showFinalizeConfirm={true}
        finalizing={true}
        selectedPeriod={period}
        recordsCount={1}
        totalNet={10000000}
        activeCurrency="IDR"
        onCancelFinalize={onCancelFinalize}
        onConfirmFinalize={vi.fn()}
        previewUrl={null}
        selectedRecord={record}
        selectedBreakdown={null}
        onClosePreview={onClosePreview}
      />,
    );

    const finDlg = screen.getByRole('dialog', { name: 'Konfirmasi finalisasi payroll' });
    expect(finDlg.parentElement).toBe(document.body);
    // While finalizing=true, Escape must NOT dismiss confirmation modal
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(onCancelFinalize).not.toHaveBeenCalled();

    // PDF preview modal mounts in portal and closes cleanly on Escape
    rerender(
      <PayrollConfirmationModals
        monthInput="2026-11"
        showRegenerateConfirm={false}
        generating={false}
        onCancelRegenerate={vi.fn()}
        onConfirmRegenerate={vi.fn()}
        showFinalizeConfirm={false}
        finalizing={false}
        selectedPeriod={period}
        recordsCount={1}
        totalNet={10000000}
        activeCurrency="IDR"
        onCancelFinalize={onCancelFinalize}
        onConfirmFinalize={vi.fn()}
        previewUrl="blob:https://peopleinsight.test/slip.pdf"
        selectedRecord={record}
        selectedBreakdown={null}
        onClosePreview={onClosePreview}
      />,
    );

    const pdfDlg = screen.getByRole('dialog', { name: 'Pratinjau slip gaji PDF' });
    expect(pdfDlg.parentElement).toBe(document.body);
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(onClosePreview).toHaveBeenCalledTimes(1);
  });

  it('NotificationBell remains an anchored dropdown popover (not fixed inset-0) and closes on Escape', async () => {
    render(
      <AuthContext.Provider value={makeAuthState()}>
        <NotificationBell />
      </AuthContext.Provider>,
    );

    const trigger = screen.getByRole('button', { name: /Notifikasi/i });
    fireEvent.click(trigger);

    const popover = await screen.findByRole('dialog', { name: 'Pusat Notifikasi' });
    expect(popover.className).toContain('absolute');
    expect(popover.className).not.toContain('fixed inset-0');

    fireEvent.keyDown(document, { key: 'Escape' });
    await waitFor(() => {
      expect(screen.queryByRole('dialog', { name: 'Pusat Notifikasi' })).toBeNull();
    });
  });

  it('static guard: 0 raw non-portal role="dialog" + fixed inset-0 overlays remain anywhere in src/features/**', () => {
    const featuresDir = resolve(process.cwd(), 'src/features');
    const tsxFiles = collectTsxFiles(featuresDir);
    const offenders: string[] = [];

    for (const file of tsxFiles) {
      const content = readFileSync(file, 'utf8');
      // Detect any raw role="dialog" overlay paired with fixed inset-0 outside src/components/ui/modal.tsx
      const hasRawDialogOverlay =
        /role="dialog"[\s\S]{0,220}fixed inset-0|fixed inset-0[\s\S]{0,220}role="dialog"/.test(
          content,
        );
      if (hasRawDialogOverlay) {
        offenders.push(file);
      }
    }

    expect(offenders).toEqual([]);
  });
});
