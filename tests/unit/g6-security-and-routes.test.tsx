import { render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it } from 'vitest';
import { AppRouter } from '@/app/router';
import { AuthProvider } from '@/features/auth/AuthContext';

describe('Gate G6 Route Protection & Error Pages', () => {
  it('renders /403 access denied page cleanly', async () => {
    render(
      <MemoryRouter initialEntries={['/403']}>
        <AuthProvider>
          <AppRouter />
        </AuthProvider>
      </MemoryRouter>,
    );

    await waitFor(() => {
      expect(
        screen.getByRole('heading', { name: 'Anda tidak memiliki akses ke halaman ini' }),
      ).toBeInTheDocument();
    });
  });

  it('renders 404 page on unknown route', async () => {
    render(
      <MemoryRouter initialEntries={['/tidak-ada-route-ini']}>
        <AuthProvider>
          <AppRouter />
        </AuthProvider>
      </MemoryRouter>,
    );

    await waitFor(() => {
      expect(
        screen.getByRole('heading', { name: 'Halaman tidak tersedia' }),
      ).toBeInTheDocument();
    });
  });

  it.each([
    '/admin/dashboard',
    '/admin/payroll',
    '/admin/analytics',
    '/admin/data',
    '/employee/dashboard',
    '/employee/attendance',
    '/employee/payroll',
  ])('blocks unauthenticated access on %s and redirects to /login', async (route) => {
    render(
      <MemoryRouter initialEntries={[route]}>
        <AuthProvider>
          <AppRouter />
        </AuthProvider>
      </MemoryRouter>,
    );

    await waitFor(
      () => {
        expect(
          screen.getByRole('heading', { level: 1, name: /^Selamat (pagi|siang|sore|petang|malam)\.?$/i }),
        ).toBeInTheDocument();
      },
      { timeout: 4000 },
    );
  });
});
