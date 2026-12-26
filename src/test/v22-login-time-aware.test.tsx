import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { LoginPage } from '@/features/auth/LoginPage';
import { AuthContext, type AuthState } from '@/features/auth/useAuth';

function makeUnauthState(signIn = vi.fn().mockResolvedValue({ ok: true, role: 'admin' })): AuthState {
  return {
    loading: false,
    permissionsLoading: false,
    context: null,
    permissions: null,
    permissionsError: null,
    companies: [],
    activeCompanyId: null,
    companySwitchNonce: 0,
    switchingCompany: false,
    authNotice: null,
    signIn,
    signOut: vi.fn().mockResolvedValue(undefined),
    refreshContext: vi.fn().mockResolvedValue(undefined),
    refreshPermissions: vi.fn().mockResolvedValue(undefined),
    switchCompany: vi.fn().mockResolvedValue({ ok: true }),
    clearNotice: vi.fn(),
  };
}

describe('v2.2.0 Time-Aware Atmospheric Login', () => {
  beforeEach(() => {
    window.localStorage.clear();
  });

  it('renders exactly 1 BrandLogo, 1 H1 (zero double heading), and zero demo quick-fill buttons', () => {
    const { container } = render(
      <AuthContext.Provider value={makeUnauthState()}>
        <MemoryRouter initialEntries={['/login']}>
          <LoginPage />
        </MemoryRouter>
      </AuthContext.Provider>,
    );

    // Exactly 1 BrandLogo wordmark & subtitle
    expect(screen.getAllByText('PeopleInsight')).toHaveLength(1);
    expect(screen.getAllByText('HRIS & People Analytics')).toHaveLength(1);

    // Exactly 1 H1 and 0 double heading inside card
    const headings = screen.getAllByRole('heading', { level: 1 });
    expect(headings).toHaveLength(1);
    expect(headings[0].textContent).toMatch(/^Selamat (pagi|siang|sore|malam)\.$/);

    // Zero demo quick-fill buttons
    expect(screen.queryByRole('button', { name: /Login sebagai/i })).toBeNull();
    expect(screen.queryByText(/Admin Demo/i)).toBeNull();
    expect(screen.queryByText(/Karyawan Demo/i)).toBeNull();

    // Form starts with Email perusahaan and primary CTA
    expect(screen.getByLabelText(/Email perusahaan/i)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Masuk ke Ruang Kerja/i })).toBeInTheDocument();
    expect(container.querySelector('[data-testid="login-card"]')).toBeTruthy();
  });

  it('switches mood across Pagi, Siang, Sore, and Malam updating H1, .pi-mood-*, and applying .pi-glass-dark only on Malam', () => {
    const { container } = render(
      <AuthContext.Provider value={makeUnauthState()}>
        <MemoryRouter initialEntries={['/login']}>
          <LoginPage />
        </MemoryRouter>
      </AuthContext.Provider>,
    );

    const moodGroup = screen.getByRole('group', { name: /Simulasi suasana waktu/i });
    const root = container.firstElementChild as HTMLElement;
    const card = container.querySelector('[data-testid="login-card"]') as HTMLElement;

    // Pagi
    const pagiBtn = within(moodGroup).getByRole('button', { name: /Pagi/i });
    fireEvent.click(pagiBtn);
    expect(pagiBtn).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByRole('heading', { level: 1, name: 'Selamat pagi.' })).toBeInTheDocument();
    expect(root.className).toContain('pi-mood-morning');
    expect(card.className).toContain('pi-glass-light');
    expect(card.className).not.toContain('pi-glass-dark');

    // Siang
    const siangBtn = within(moodGroup).getByRole('button', { name: /Siang/i });
    fireEvent.click(siangBtn);
    expect(siangBtn).toHaveAttribute('aria-pressed', 'true');
    expect(pagiBtn).toHaveAttribute('aria-pressed', 'false');
    expect(screen.getByRole('heading', { level: 1, name: 'Selamat siang.' })).toBeInTheDocument();
    expect(root.className).toContain('pi-mood-day');
    expect(card.className).toContain('pi-glass-light');
    expect(card.className).not.toContain('pi-glass-dark');

    // Sore
    const soreBtn = within(moodGroup).getByRole('button', { name: /Sore/i });
    fireEvent.click(soreBtn);
    expect(soreBtn).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByRole('heading', { level: 1, name: 'Selamat sore.' })).toBeInTheDocument();
    expect(root.className).toContain('pi-mood-evening');
    expect(card.className).toContain('pi-glass-light');
    expect(card.className).not.toContain('pi-glass-dark');

    // Malam
    const malamBtn = within(moodGroup).getByRole('button', { name: /Malam/i });
    fireEvent.click(malamBtn);
    expect(malamBtn).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByRole('heading', { level: 1, name: 'Selamat malam.' })).toBeInTheDocument();
    expect(root.className).toContain('pi-mood-night');
    expect(card.className).toContain('pi-glass-dark');
    expect(card.className).not.toContain('pi-glass-light');
  });

  it('toggles forgot-password info banner (role="status") and allows dismissing it', () => {
    render(
      <AuthContext.Provider value={makeUnauthState()}>
        <MemoryRouter initialEntries={['/login']}>
          <LoginPage />
        </MemoryRouter>
      </AuthContext.Provider>,
    );

    expect(
      screen.queryByText(/Pengaturan ulang kata sandi dikelola oleh HR Admin perusahaan Anda/i),
    ).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: /Lupa kata sandi\?/i }));
    const infoBanner = screen.getByText(
      /Pengaturan ulang kata sandi dikelola oleh HR Admin perusahaan Anda/i,
    );
    expect(infoBanner.closest('[role="status"]')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: /Tutup info lupa kata sandi/i }));
    expect(
      screen.queryByText(/Pengaturan ulang kata sandi dikelola oleh HR Admin perusahaan Anda/i),
    ).toBeNull();
  });

  it('toggles password visibility between password and text with accessible button', () => {
    render(
      <AuthContext.Provider value={makeUnauthState()}>
        <MemoryRouter initialEntries={['/login']}>
          <LoginPage />
        </MemoryRouter>
      </AuthContext.Provider>,
    );

    const pwInput = screen.getByLabelText(/^Kata sandi$/i) as HTMLInputElement;
    expect(pwInput.type).toBe('password');

    const toggleBtn = screen.getByRole('button', { name: /Tampilkan kata sandi/i });
    expect(toggleBtn).toHaveAttribute('aria-pressed', 'false');
    expect(toggleBtn.className).toContain('w-11');

    fireEvent.click(toggleBtn);
    expect(pwInput.type).toBe('text');
    expect(screen.getByRole('button', { name: /Sembunyikan kata sandi/i })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
  });

  it('shows role="alert" on empty submit without calling signIn, and remembers only email when checked', async () => {
    const signIn = vi.fn().mockResolvedValue({ ok: true, role: 'employee' });
    render(
      <AuthContext.Provider value={makeUnauthState(signIn)}>
        <MemoryRouter initialEntries={['/login']}>
          <LoginPage />
        </MemoryRouter>
      </AuthContext.Provider>,
    );

    fireEvent.click(screen.getByRole('button', { name: /Masuk ke Ruang Kerja/i }));
    expect(screen.getByRole('alert')).toHaveTextContent(/wajib diisi/i);
    expect(signIn).not.toHaveBeenCalled();

    // Fill email + password with remember device checked -> saves only email (never password)
    fireEvent.change(screen.getByLabelText(/Email perusahaan/i), {
      target: { value: 'andi@perusahaan.co.id' },
    });
    fireEvent.change(screen.getByLabelText(/^Kata sandi$/i), {
      target: { value: 'SecretPass123!' },
    });
    fireEvent.click(screen.getByLabelText(/Ingat perangkat ini selama 7 hari/i));
    fireEvent.click(screen.getByRole('button', { name: /Masuk ke Ruang Kerja/i }));

    await waitFor(() => {
      expect(signIn).toHaveBeenCalledWith('andi@perusahaan.co.id', 'SecretPass123!');
    });

    const rawStored = Object.values(window.localStorage).join(' ');
    expect(rawStored).toContain('andi@perusahaan.co.id');
    expect(rawStored).not.toContain('SecretPass123!');
  });

  it('renders multi-zone clock strip for WIB, WITA (with live dot), and WIT using tabular-nums', () => {
    const { container } = render(
      <AuthContext.Provider value={makeUnauthState()}>
        <MemoryRouter initialEntries={['/login']}>
          <LoginPage />
        </MemoryRouter>
      </AuthContext.Provider>,
    );

    const clockStrip = container.querySelector('[data-testid="multi-zone-clock-strip"]');
    expect(clockStrip).toBeTruthy();
    expect(clockStrip?.textContent).toContain('WIB');
    expect(clockStrip?.textContent).toContain('WITA');
    expect(clockStrip?.textContent).toContain('WIT');
    expect(clockStrip?.querySelector('.pi-live-dot')).toBeTruthy();
    expect(clockStrip?.querySelectorAll('.tabular-nums').length).toBeGreaterThanOrEqual(3);
  });
});
