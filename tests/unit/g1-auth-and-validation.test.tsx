import { render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it } from 'vitest';
import { AppRouter } from '@/app/router';
import { AuthProvider } from '@/features/auth/AuthContext';
import {
  changePasswordSchema,
  departmentSchema,
  employeeSchema,
} from '@/features/employees/employeeSchemas';
import { mapFriendlyError } from '@/lib/friendlyErrors';

describe('Gate G1 Auth Guards & Validation', () => {
  it('renders /login without public signup or prototype bypass', async () => {
    render(
      <MemoryRouter initialEntries={['/login']}>
        <AuthProvider>
          <AppRouter />
        </AuthProvider>
      </MemoryRouter>,
    );

    await waitFor(() => {
      expect(
        screen.getByRole('heading', { level: 1, name: /^Selamat (pagi|siang|sore|petang|malam)\.?$/i }),
      ).toBeInTheDocument();
    });
    expect(screen.getByRole('button', { name: /^Masuk$/i })).toBeInTheDocument();
    expect(screen.queryByText(/Pratinjau HR Admin/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/Daftar akun/i)).not.toBeInTheDocument();
  });

  it('redirects unauthenticated access on /admin/employees to /login', async () => {
    render(
      <MemoryRouter initialEntries={['/admin/employees']}>
        <AuthProvider>
          <AppRouter />
        </AuthProvider>
      </MemoryRouter>,
    );

    await waitFor(() => {
      expect(
        screen.getByRole('heading', { level: 1, name: /^Selamat (pagi|siang|sore|petang|malam)\.?$/i }),
      ).toBeInTheDocument();
    });
  });

  it('validates employee, department, and password schemas', () => {
    const badEmp = employeeSchema.safeParse({
      employee_code: 'PI-001',
      full_name: 'Andi Pratama',
      department_id: '11111111-1111-1111-1111-111111111111',
      position: 'Engineer',
      hire_date: '2026-05-10',
      end_date: '2026-05-01',
      employment_type: 'permanent',
      profile_id: '',
    });
    expect(badEmp.success).toBe(false);

    const goodDept = departmentSchema.safeParse({
      code: 'ENG',
      name: 'Teknologi Informasi',
      is_active: true,
    });
    expect(goodDept.success).toBe(true);

    const mismatchPw = changePasswordSchema.safeParse({
      new_password: 'Password123!',
      confirm_password: 'DifferentPassword!',
    });
    expect(mismatchPw.success).toBe(false);
  });

  it('maps server error codes cleanly without exposing SQL', () => {
    expect(mapFriendlyError(new Error('FORBIDDEN'))).toContain('tidak memiliki akses');
    expect(mapFriendlyError(new Error('ACCOUNT_INACTIVE'))).toContain('tidak aktif');
    expect(
      mapFriendlyError(new Error('VALIDATION_FAILED: Kode karyawan sudah digunakan.')),
    ).toBe('Kode karyawan sudah digunakan.');
  });
});
