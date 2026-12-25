import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import * as React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';
import { AppShell } from '@/app/layouts/AppShell';
import { AuthContext, type AuthState } from '@/features/auth/useAuth';
import type { SessionContext } from '@/types/domain';

vi.mock('@/features/notifications/NotificationBell', () => ({
  NotificationBell: () => <div data-testid="notif-bell" />,
}));

function makeAuth(): AuthState {
  const ctx: SessionContext = {
    user_id: 'u-1',
    role: 'admin',
    employee_id: null,
    employee_code: null,
    full_name: 'Admin A11y',
    employee_status: null,
    department_name: null,
  };
  return {
    loading: false,
    permissionsLoading: false,
    context: ctx,
    permissions: null,
    permissionsError: null,
    companies: [],
    activeCompanyId: null,
    companySwitchNonce: 0,
    switchingCompany: false,
    authNotice: null,
    signIn: vi.fn().mockResolvedValue({ ok: true }),
    signOut: vi.fn().mockResolvedValue(undefined),
    refreshContext: vi.fn().mockResolvedValue(undefined),
    refreshPermissions: vi.fn().mockResolvedValue(undefined),
    switchCompany: vi.fn().mockResolvedValue({ ok: true }),
    clearNotice: vi.fn(),
  };
}

describe('Sprint 2A — [A11Y-P1-2] Accessible <Modal> Primitive & AppShell Skip-to-Content', () => {
  it('renders skip-to-content link targeting <main id="main-content" tabIndex={-1}> in AppShell', () => {
    render(
      <AuthContext.Provider value={makeAuth()}>
        <MemoryRouter>
          <AppShell role="admin" pageTitle="Ringkasan">
            <h1>Konten Utama</h1>
          </AppShell>
        </MemoryRouter>
      </AuthContext.Provider>,
    );

    const skipLink = screen.getByRole('link', { name: /Lewati ke konten utama/i });
    expect(skipLink).toHaveAttribute('href', '#main-content');
    expect(skipLink.className).toContain('sr-only');
    expect(skipLink.className).toContain('focus:not-sr-only');

    const mainEl = screen.getByRole('main');
    expect(mainEl).toHaveAttribute('id', 'main-content');
    expect(mainEl).toHaveAttribute('tabindex', '-1');
  });

  it('implements role=dialog, aria-modal, aria-labelledby, Escape close, Tab/Shift+Tab focus trap, and focus restoration in <Modal>', async () => {
    const mod = await import('@/components/ui/modal');
    const Modal = mod.Modal;

    function ModalHarness() {
      const [open, setOpen] = React.useState(false);
      return (
        <div>
          <button type="button" onClick={() => setOpen(true)}>
            Buka Modal Uji
          </button>
          <Modal open={open} onClose={() => setOpen(false)} title="Konfirmasi Pengujian">
            <input aria-label="Nama uji" />
            <button type="button" onClick={() => setOpen(false)}>
              Simpan Uji
            </button>
          </Modal>
        </div>
      );
    }

    render(<ModalHarness />);
    const triggerBtn = screen.getByRole('button', { name: 'Buka Modal Uji' });
    triggerBtn.focus();
    expect(document.activeElement).toBe(triggerBtn);

    fireEvent.click(triggerBtn);

    const dialog = screen.getByRole('dialog');
    expect(dialog).toHaveAttribute('aria-modal', 'true');
    const labelledBy = dialog.getAttribute('aria-labelledby');
    expect(labelledBy).toBeTruthy();
    const heading = document.getElementById(labelledBy!);
    expect(heading?.textContent).toContain('Konfirmasi Pengujian');

    // Focus trap: Tab from last focusable wraps to first; Shift+Tab from first wraps to last
    const closeBtn = screen.getByRole('button', { name: /Tutup/i });
    const saveBtn = screen.getByRole('button', { name: 'Simpan Uji' });

    saveBtn.focus();
    fireEvent.keyDown(document, { key: 'Tab' });
    expect(document.activeElement).toBe(closeBtn);

    closeBtn.focus();
    fireEvent.keyDown(document, { key: 'Tab', shiftKey: true });
    expect(document.activeElement).toBe(saveBtn);

    // Escape closes modal and restores focus to trigger button
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(document.activeElement).toBe(triggerBtn);
  });

  it('migrates all 15 inline role="dialog" modals across the 5 target pages to <Modal>', () => {
    const migratedPages = [
      'src/features/attendance/EmployeeAttendanceCorrectionsPage.tsx',
      'src/features/leaves/EmployeeLeavesPage.tsx',
      'src/features/overtime/EmployeeOvertimePage.tsx',
      'src/features/payroll/EmployeePayrollPage.tsx',
      'src/features/employees/AdminEmployeesPage.tsx',
    ];

    for (const relPath of migratedPages) {
      const src = readFileSync(resolve(process.cwd(), relPath), 'utf8');
      expect(src, `${relPath} must import Modal primitive`).toContain("@/components/ui/modal");
      expect(
        src.includes('role="dialog"'),
        `${relPath} should not contain raw inline role="dialog" after migrating to <Modal>`,
      ).toBe(false);
    }
  });
});
