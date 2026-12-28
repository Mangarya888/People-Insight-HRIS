import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { LoginPage } from '@/features/auth/LoginPage';
import { AuthContext, type AuthState } from '@/features/auth/useAuth';
import {
  computeDiurnalLighting,
  getFireflyPresence,
  getGreetingAndRhythm,
  getSunGlintPresence,
  resolveIsDarkUI,
  resolveSkyPhase,
} from '@/features/auth/login/diurnalTheme';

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

describe('v2.8.0 Atmospheric Glass Atelier Login', () => {
  beforeEach(() => {
    window.localStorage.clear();
  });

  it('renders single PeopleInsight HRIS wordmark, 1 H1, BI spark-curve, corner ticks, and zero demo quick-fill or clutter', () => {
    const { container } = render(
      <AuthContext.Provider value={makeUnauthState()}>
        <MemoryRouter initialEntries={['/login']}>
          <LoginPage />
        </MemoryRouter>
      </AuthContext.Provider>,
    );

    // 1 desktop wordmark in left column + 1 compact md:hidden wordmark inside card for mobile (<= 767px)
    const desktopLeft = container.querySelector('.pi-at-left') as HTMLElement;
    const card = container.querySelector('[data-testid="login-card"]') as HTMLElement;
    expect(within(desktopLeft).getAllByText('PeopleInsight')).toHaveLength(1);
    expect(within(desktopLeft).getByText('HRIS')).toBeInTheDocument();
    const mobileBrand = card.querySelector('.pi-at-card-mobile-brand') as HTMLElement;
    expect(mobileBrand).toBeTruthy();
    expect(mobileBrand.className).toContain('md:hidden');
    expect(within(mobileBrand).getByText('PeopleInsight')).toBeInTheDocument();
    expect(within(mobileBrand).getByText('HRIS')).toBeInTheDocument();
    expect(screen.getByText('Portal Autentikasi')).toBeInTheDocument();
    expect(screen.getByText('Admin HR')).toBeInTheDocument();
    expect(screen.getByText('Karyawan')).toBeInTheDocument();

    const headings = screen.getAllByRole('heading', { level: 1 });
    expect(headings).toHaveLength(1);
    expect(headings[0].textContent).toMatch(/^Selamat (pagi|siang|sore|petang|malam)$/);

    // Zero demo quick-fill / Live / slider clutter
    expect(screen.queryByRole('button', { name: /Login sebagai/i })).toBeNull();
    expect(screen.queryByText(/Admin Demo/i)).toBeNull();
    expect(screen.queryByText(/\bLive\b/i)).toBeNull();
    expect(container.querySelector('input[type="range"]')).toBeNull();

    // Form & BI structural elements
    expect(screen.getByLabelText(/Email Kerja/i)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /^Masuk$/i })).toBeInTheDocument();
    expect(container.querySelector('[data-testid="login-card"]')).toBeTruthy();
    expect(container.querySelectorAll('.pi-at-card-tick')).toHaveLength(4);
    expect(container.querySelector('.pi-at-diurnal-svg')).toBeTruthy();
    expect(container.querySelector('.pi-at-fireflies-canvas')).toBeTruthy();
  });

  it('toggles standalone SkyPhaseButton cycle and computes crisp diurnal polarity + Sun-Glint/Fireflies handoff', () => {
    const { container } = render(
      <AuthContext.Provider value={makeUnauthState()}>
        <MemoryRouter initialEntries={['/login']}>
          <LoginPage />
        </MemoryRouter>
      </AuthContext.Provider>,
    );

    const root = container.firstElementChild as HTMLElement;
    const skyBtn = screen.getByRole('button', { name: /Putar siklus cahaya 24 jam/i });
    expect(skyBtn).toHaveAttribute('aria-pressed', 'false');

    fireEvent.click(skyBtn);
    expect(skyBtn).toHaveAttribute('aria-pressed', 'true');
    expect(root.className).toContain('is-cycle-active');

    fireEvent.click(skyBtn);
    expect(skyBtn).toHaveAttribute('aria-pressed', 'false');

    // Polarity switch (dark when m < 395 or m >= 1055)
    expect(resolveIsDarkUI(11 * 60)).toBe(false); // 11:00 light
    expect(resolveIsDarkUI(18 * 60 + 24)).toBe(true); // 18:24 dusk -> dark glass
    expect(resolveIsDarkUI(22 * 60)).toBe(true); // 22:00 night -> dark glass

    // 5 sky phases & greeting parity (including 20:35 -> Selamat malam!)
    expect(resolveSkyPhase(7 * 60)).toBe('morning');
    expect(resolveSkyPhase(12 * 60)).toBe('day');
    expect(resolveSkyPhase(17 * 60)).toBe('sunset');
    expect(resolveSkyPhase(18 * 60 + 24)).toBe('evening');
    expect(resolveSkyPhase(19 * 60 + 30)).toBe('night');
    expect(resolveSkyPhase(20 * 60 + 35)).toBe('night');
    expect(resolveSkyPhase(22 * 60)).toBe('night');

    expect(getGreetingAndRhythm(5 * 60 + 30, null).greeting).toBe('Selamat pagi');
    expect(getGreetingAndRhythm(10 * 60 + 29, null).greeting).toBe('Selamat pagi');
    expect(getGreetingAndRhythm(10 * 60 + 30, null).greeting).toBe('Selamat siang');
    expect(getGreetingAndRhythm(15 * 60 + 59, null).greeting).toBe('Selamat siang');
    expect(getGreetingAndRhythm(16 * 60, null).greeting).toBe('Selamat sore');
    expect(getGreetingAndRhythm(17 * 60 + 59, null).greeting).toBe('Selamat sore');
    expect(getGreetingAndRhythm(18 * 60 + 24, null).greeting).toBe('Selamat petang');
    expect(getGreetingAndRhythm(19 * 60 + 29, null).greeting).toBe('Selamat petang');
    expect(getGreetingAndRhythm(19 * 60 + 30, null).greeting).toBe('Selamat malam');
    expect(getGreetingAndRhythm(20 * 60 + 35, null).greeting).toBe('Selamat malam');

    // Raised dark-mode muted contrast tokens & axis-end margin class
    const duskVars = computeDiurnalLighting(18 * 60 + 24).cssVars as Record<string, string>;
    expect(duskVars['--text-muted']).toBe('rgba(196,214,224,0.920)');
    expect(container.querySelector('.pi-at-axis-end')?.textContent).toBe('24');

    // Zero fireflies during pure daytime (06:30–17:15); full at night; sun-glint active midday
    expect(getFireflyPresence(11 * 60)).toBe(0);
    expect(getFireflyPresence(17 * 60 + 15)).toBe(0);
    expect(getFireflyPresence(18 * 60)).toBeGreaterThan(0);
    expect(getFireflyPresence(22 * 60)).toBe(1);
    expect(getSunGlintPresence(11 * 60)).toBe(1);
    expect(getSunGlintPresence(22 * 60)).toBe(0);
  });

  it('toggles collapsible Kendala masuk? help drawer (role="status")', () => {
    render(
      <AuthContext.Provider value={makeUnauthState()}>
        <MemoryRouter initialEntries={['/login']}>
          <LoginPage />
        </MemoryRouter>
      </AuthContext.Provider>,
    );

    expect(screen.queryByText(/Admin HR entitas Anda/i)).toBeNull();
    const helpBtn = screen.getByRole('button', { name: /Kendala masuk\?/i });
    fireEvent.click(helpBtn);
    expect(helpBtn).toHaveAttribute('aria-expanded', 'true');
    const drawer = screen.getByText(/Admin HR entitas Anda/i).closest('[role="status"]');
    expect(drawer).toBeTruthy();

    fireEvent.click(helpBtn);
    expect(screen.queryByText(/Admin HR entitas Anda/i)).toBeNull();
  });

  it('toggles password visibility between password and text with accessible 44px button', () => {
    render(
      <AuthContext.Provider value={makeUnauthState()}>
        <MemoryRouter initialEntries={['/login']}>
          <LoginPage />
        </MemoryRouter>
      </AuthContext.Provider>,
    );

    const pwInput = screen.getByLabelText(/^Kata Sandi$/i) as HTMLInputElement;
    expect(pwInput.type).toBe('password');

    const toggleBtn = screen.getByRole('button', { name: /Tampilkan kata sandi/i });
    expect(toggleBtn).toHaveAttribute('aria-pressed', 'false');
    expect(toggleBtn.className).toContain('pi-at-eye-btn');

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

    fireEvent.click(screen.getByRole('button', { name: /^Masuk$/i }));
    expect(screen.getByRole('alert')).toHaveTextContent(/wajib diisi/i);
    expect(signIn).not.toHaveBeenCalled();

    fireEvent.change(screen.getByLabelText(/Email Kerja/i), {
      target: { value: 'andi@perusahaan.co.id' },
    });
    fireEvent.change(screen.getByLabelText(/^Kata Sandi$/i), {
      target: { value: 'SecretPass123!' },
    });
    fireEvent.click(screen.getByLabelText(/Ingat sesi ini/i));
    fireEvent.click(screen.getByRole('button', { name: /^Masuk$/i }));

    await waitFor(() => {
      expect(signIn).toHaveBeenCalledWith('andi@perusahaan.co.id', 'SecretPass123!');
    });

    const rawStored = Object.values(window.localStorage).join(' ');
    expect(rawStored).toContain('andi@perusahaan.co.id');
    expect(rawStored).not.toContain('SecretPass123!');
  });

  it('renders interactive WIB/WITA/WIT/SGT timezone chips and syncs entity echo pill', () => {
    const { container } = render(
      <AuthContext.Provider value={makeUnauthState()}>
        <MemoryRouter initialEntries={['/login']}>
          <LoginPage />
        </MemoryRouter>
      </AuthContext.Provider>,
    );

    const clockStrip = container.querySelector('[data-testid="multi-zone-clock-strip"]') as HTMLElement;
    expect(clockStrip).toBeTruthy();
    expect(clockStrip.textContent).toContain('WIB');
    expect(clockStrip.textContent).toContain('WITA');
    expect(clockStrip.textContent).toContain('WIT');
    expect(clockStrip.textContent).toContain('SGT');
    expect(clockStrip.querySelectorAll('.tabular-nums').length).toBeGreaterThanOrEqual(4);

    // Click WIB -> entity echo switches to PI-JKT · WIB
    fireEvent.click(within(clockStrip).getByRole('button', { name: /WIB/i }));
    expect(screen.getByText('PI-JKT · WIB')).toBeInTheDocument();

    // Click SGT -> entity echo switches to PI-SG · SGT
    fireEvent.click(within(clockStrip).getByRole('button', { name: /SGT/i }));
    expect(screen.getByText('PI-SG · SGT')).toBeInTheDocument();
  });
});
