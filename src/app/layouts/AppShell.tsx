import * as React from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import {
  Building2,
  CalendarClock,
  CalendarDays,
  ChartNoAxesCombined,
  ChevronDown,
  ClipboardCheck,
  Clock,
  Database,
  FileCheck2,
  FolderLock,
  Home,
  LayoutDashboard,
  LogOut,
  Menu,
  Network,
  RefreshCw,
  Settings,
  ShieldCheck,
  SlidersHorizontal,
  Timer,
  User,
  UsersRound,
  Wallet,
  Webhook,
  X,
} from 'lucide-react';
import { cn } from '@/lib/utils';
import { getInitials } from '@/lib/format';
import { BrandLogo } from '@/components/common/BrandLogo';
import { useAuth } from '@/features/auth/useAuth';
import { NotificationBell } from '@/features/notifications/NotificationBell';
import {
  evaluateOperationalPermissions,
  hasOperationalConsoleAccess,
} from '@/features/rbac/usePermission';
import type { UserRole } from '@/types/domain';

export interface NavItem {
  label: string;
  labelSuffix?: string;
  srAlias?: string;
  to: string;
  icon: React.ComponentType<{ className?: string }>;
  group?: string;
  requiredPermissions?: string[];
}

const ADMIN_GROUP_ORDER = [
  'Utama',
  'Karyawan & Organisasi',
  'Kehadiran & Cuti',
  'Penggajian',
  'Sistem & Pengaturan',
] as const;

const COLLAPSIBLE_ADMIN_GROUPS = new Set<string>(['Sistem & Pengaturan']);

const ADMIN_NAV_ITEMS: NavItem[] = [
  // 1. Utama
  {
    label: 'Ringkasan SDM',
    to: '/admin/dashboard',
    icon: LayoutDashboard,
    group: 'Utama',
    requiredPermissions: [
      'reports.view',
      'employee.view',
      'attendance.view',
      'leave.view',
      'overtime.view',
      'payroll.view',
      'organization.view',
      'access_control.view',
    ],
  },
  {
    label: 'Analitik & Laporan',
    to: '/admin/analytics',
    icon: ChartNoAxesCombined,
    group: 'Utama',
    requiredPermissions: ['reports.view'],
  },
  {
    label: 'Dashboard Grup',
    to: '/admin/group-dashboard',
    icon: Building2,
    group: 'Utama',
    requiredPermissions: ['reports.view', 'organization.view', 'payroll.approve', 'access_control.view'],
  },

  // 2. Karyawan & Organisasi
  {
    label: 'Karyawan',
    to: '/admin/employees',
    icon: UsersRound,
    group: 'Karyawan & Organisasi',
    requiredPermissions: ['employee.view', 'employee.create', 'employee.update', 'employee.manage'],
  },
  {
    label: 'Dokumen',
    to: '/admin/documents',
    icon: FolderLock,
    group: 'Karyawan & Organisasi',
    requiredPermissions: ['employee.manage'],
  },
  {
    label: 'Struktur Organisasi',
    to: '/admin/organization',
    icon: Network,
    group: 'Karyawan & Organisasi',
    requiredPermissions: ['organization.view', 'organization.manage'],
  },
  {
    label: 'Perusahaan',
    to: '/admin/companies',
    icon: Building2,
    group: 'Karyawan & Organisasi',
    requiredPermissions: ['organization.view', 'organization.manage', 'access_control.manage'],
  },

  // 3. Kehadiran & Cuti
  {
    label: 'Absensi',
    to: '/admin/attendance',
    icon: Clock,
    group: 'Kehadiran & Cuti',
    requiredPermissions: ['attendance.view', 'attendance.manage'],
  },
  {
    label: 'Koreksi Absensi',
    to: '/admin/attendance-corrections',
    icon: FileCheck2,
    group: 'Kehadiran & Cuti',
    requiredPermissions: ['attendance.manage', 'attendance.approve'],
  },
  {
    label: 'Shift & Jadwal',
    to: '/admin/workforce-scheduling',
    icon: CalendarClock,
    group: 'Kehadiran & Cuti',
    requiredPermissions: ['attendance.manage'],
  },
  {
    label: 'Izin & Cuti',
    to: '/admin/leaves',
    icon: CalendarDays,
    group: 'Kehadiran & Cuti',
    requiredPermissions: ['leave.view', 'leave.approve', 'leave.manage'],
  },
  {
    label: 'Kebijakan Cuti',
    to: '/admin/leave-management',
    icon: SlidersHorizontal,
    group: 'Kehadiran & Cuti',
    requiredPermissions: ['leave.manage'],
  },
  {
    label: 'Lembur',
    to: '/admin/overtime',
    icon: Timer,
    group: 'Kehadiran & Cuti',
    requiredPermissions: ['overtime.view', 'overtime.approve'],
  },

  // 4. Penggajian
  {
    label: 'Payroll',
    labelSuffix: ' & Pajak',
    to: '/admin/payroll',
    icon: Wallet,
    group: 'Penggajian',
    requiredPermissions: ['payroll.view', 'payroll.manage', 'payroll.approve'],
  },

  // 5. Sistem & Pengaturan
  {
    label: 'Alur Persetujuan',
    to: '/admin/approval-workflows',
    icon: SlidersHorizontal,
    group: 'Sistem & Pengaturan',
    requiredPermissions: ['access_control.view', 'access_control.manage', 'organization.manage'],
  },
  {
    label: 'Monitoring Approval',
    to: '/admin/approval-monitoring',
    icon: ClipboardCheck,
    group: 'Sistem & Pengaturan',
    requiredPermissions: [
      'access_control.view',
      'leave.manage',
      'attendance.manage',
      'payroll.approve',
      'reports.view',
    ],
  },
  {
    label: 'Hak Akses',
    srAlias: 'Kontrol akses',
    to: '/admin/access-control',
    icon: ShieldCheck,
    group: 'Sistem & Pengaturan',
    requiredPermissions: ['access_control.view', 'access_control.manage'],
  },
  {
    label: 'Integrasi & Reliabilitas',
    to: '/admin/integrations',
    icon: Webhook,
    group: 'Sistem & Pengaturan',
    requiredPermissions: ['access_control.manage', 'organization.manage'],
  },
  {
    label: 'Manajemen Data',
    to: '/admin/data',
    icon: Database,
    group: 'Sistem & Pengaturan',
    requiredPermissions: ['reports.export', 'employee.create', 'attendance.manage'],
  },
  {
    label: 'Pengaturan Kantor',
    to: '/admin/settings',
    icon: Settings,
    group: 'Sistem & Pengaturan',
    requiredPermissions: ['attendance.manage', 'access_control.manage'],
  },
];

const EMPLOYEE_NAV_ITEMS: NavItem[] = [
  { label: 'Beranda', to: '/employee/dashboard', icon: Home },
  { label: 'Persetujuan tim', to: '/employee/approvals', icon: ClipboardCheck },
  { label: 'Absensi', to: '/employee/attendance', icon: Clock },
  { label: 'Koreksi absen', to: '/employee/attendance-corrections', icon: FileCheck2 },
  { label: 'Lembur', to: '/employee/overtime', icon: Timer },
  { label: 'Izin', to: '/employee/leaves', icon: CalendarDays },
  { label: 'Profil', to: '/employee/profile', icon: User },
  { label: 'Gaji & slip', to: '/employee/payroll', icon: Wallet },
  { label: 'Pengaturan', to: '/employee/settings', icon: Settings },
];

const EMPLOYEE_BOTTOM_NAV = [
  EMPLOYEE_NAV_ITEMS[0],
  EMPLOYEE_NAV_ITEMS[2],
  EMPLOYEE_NAV_ITEMS[5],
  EMPLOYEE_NAV_ITEMS[6],
];

interface AppShellProps {
  role: UserRole;
  pageTitle: string;
  children: React.ReactNode;
}

function formatDisplayRoleLabel(
  roleName: string | null | undefined,
  effectiveRole: UserRole,
): string {
  const raw = roleName?.trim();
  if (!raw) {
    return effectiveRole === 'admin' ? 'HR Admin' : 'Karyawan';
  }
  if (/company admin/i.test(raw) && /legacy|fallback/i.test(raw)) {
    return 'Admin Perusahaan';
  }
  if (/super admin/i.test(raw) && /legacy|fallback/i.test(raw)) {
    return 'Super Admin';
  }
  const cleaned = raw.replace(/\s*\([^)]*(legacy|fallback)[^)]*\)\s*/gi, '').trim();
  return cleaned || (effectiveRole === 'admin' ? 'Admin Perusahaan' : 'Karyawan');
}

export function AppShell({ role, pageTitle, children }: AppShellProps) {
  const location = useLocation();
  const navigate = useNavigate();
  const {
    context,
    permissions,
    permissionsError,
    companies,
    activeCompanyId,
    companySwitchNonce,
    switchingCompany,
    refreshPermissions,
    switchCompany,
    signOut,
  } = useAuth();
  const [drawerOpen, setDrawerOpen] = React.useState(false);
  const [switchError, setSwitchError] = React.useState<string | null>(null);

  const activeGroupForPath = React.useMemo(() => {
    const matched = ADMIN_NAV_ITEMS.find((item) => item.to === location.pathname);
    return matched?.group ?? null;
  }, [location.pathname]);

  const [expandedGroups, setExpandedGroups] = React.useState<Record<string, boolean>>(() => ({
    'Sistem & Pengaturan': activeGroupForPath === 'Sistem & Pengaturan',
  }));

  React.useEffect(() => {
    if (activeGroupForPath && COLLAPSIBLE_ADMIN_GROUPS.has(activeGroupForPath)) {
      setExpandedGroups((prev) =>
        prev[activeGroupForPath] ? prev : { ...prev, [activeGroupForPath]: true },
      );
    }
  }, [activeGroupForPath]);

  const toggleSidebarGroup = (groupName: string) => {
    setExpandedGroups((prev) => ({
      ...prev,
      [groupName]: !prev[groupName],
    }));
  };

  const effectiveRole = context?.role ?? role;
  const userName =
    context?.full_name ?? (role === 'admin' ? 'HR Admin' : 'Karyawan');
  const activeCompany = React.useMemo(
    () =>
      (companies ?? []).find((c) => c.id === activeCompanyId) ??
      companies?.[0] ??
      null,
    [companies, activeCompanyId],
  );
  const companyContextLabel = activeCompany
    ? `${activeCompany.code} · ${activeCompany.timezone}`
    : 'Multi-entitas · Zona waktu perusahaan';

  React.useEffect(() => {
    setSwitchError(null);
  }, [activeCompanyId]);

  const primaryRbacRole = permissions?.roles.find((r) => r.role_code !== 'employee_self');
  const roleLabel = formatDisplayRoleLabel(primaryRbacRole?.role_name, effectiveRole);

  const hasOperationalNav = hasOperationalConsoleAccess(
    permissions,
    effectiveRole,
    activeCompanyId,
  );

  const visibleAdminItems = React.useMemo(() => {
    return ADMIN_NAV_ITEMS.filter((item) => {
      if (!item.requiredPermissions || item.requiredPermissions.length === 0) {
        return true;
      }
      return evaluateOperationalPermissions(
        permissions,
        effectiveRole,
        item.requiredPermissions,
        { scope: 'any', activeCompanyId },
      );
    });
  }, [permissions, effectiveRole, activeCompanyId]);

  React.useEffect(() => {
    setDrawerOpen(false);
  }, [location.pathname]);

  const handleLogout = async () => {
    await signOut();
    navigate('/login', { replace: true });
  };

  const groupedAdminNav = React.useMemo(() => {
    const byGroup = new Map<string, NavItem[]>();
    for (const item of visibleAdminItems) {
      const groupName = item.group ?? 'Menu';
      const list = byGroup.get(groupName) ?? [];
      list.push(item);
      byGroup.set(groupName, list);
    }
    const ordered: { name: string; items: NavItem[] }[] = [];
    for (const groupName of ADMIN_GROUP_ORDER) {
      const items = byGroup.get(groupName);
      if (items && items.length > 0) {
        ordered.push({ name: groupName, items });
        byGroup.delete(groupName);
      }
    }
    for (const [name, items] of byGroup.entries()) {
      if (items.length > 0) ordered.push({ name, items });
    }
    return ordered;
  }, [visibleAdminItems]);

  const renderSidebarContent = () => (
    <div className="flex h-full flex-col bg-sidebar text-sidebar-foreground">
      <div className="flex h-16 items-center justify-between border-b border-sidebar-border px-5">
        <Link
          to={role === 'admin' ? '/admin/dashboard' : '/employee/dashboard'}
          className="inline-flex items-center focus-visible:outline-2 focus-visible:outline-sidebar-ring rounded"
        >
          <BrandLogo variant="light" size="sm" />
        </Link>
        <button
          type="button"
          onClick={() => setDrawerOpen(false)}
          className="lg:hidden rounded-md p-2 text-sidebar-foreground hover:bg-sidebar-accent focus-visible:outline-2 focus-visible:outline-sidebar-ring"
          aria-label="Tutup menu navigasi"
        >
          <X className="h-5 w-5" />
        </button>
      </div>

      <nav className="flex-1 overflow-y-auto px-3 py-4" aria-label="Navigasi utama">
        {role === 'admin' ? (
          <div className="space-y-4">
            {groupedAdminNav.map((group) => {
              const isCollapsible = COLLAPSIBLE_ADMIN_GROUPS.has(group.name);
              const isExpanded = !isCollapsible || Boolean(expandedGroups[group.name]);
              const listId = `sidebar-group-${group.name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`;
              return (
                <div key={group.name}>
                  {isCollapsible ? (
                    <button
                      type="button"
                      aria-expanded={isExpanded}
                      aria-controls={listId}
                      onClick={() => toggleSidebarGroup(group.name)}
                      className="mb-1 flex w-full items-center justify-between rounded-md px-3 py-1 text-[11px] font-semibold uppercase tracking-wider text-sidebar-muted hover:bg-sidebar-accent/50 hover:text-sidebar-foreground focus-visible:outline-2 focus-visible:outline-sidebar-ring"
                    >
                      <span>{group.name}</span>
                      <ChevronDown
                        className={cn(
                          'h-3.5 w-3.5 shrink-0 transition-transform duration-150',
                          isExpanded ? 'rotate-180' : '',
                        )}
                        aria-hidden="true"
                      />
                    </button>
                  ) : (
                    <p className="mb-1 px-3 text-[11px] font-semibold uppercase tracking-wider text-sidebar-muted">
                      {group.name}
                    </p>
                  )}
                  <ul
                    id={listId}
                    hidden={!isExpanded}
                    className={cn('space-y-0.5', !isExpanded && 'hidden')}
                  >
                    {group.items.map((item) => {
                      const Icon = item.icon;
                      const active = location.pathname === item.to;
                      return (
                        <li key={item.to}>
                          <Link
                            to={item.to}
                            aria-current={active ? 'page' : undefined}
                            className={cn(
                              'flex items-center justify-between rounded-lg px-3 py-2 text-sm font-medium transition-colors duration-150',
                              active
                                ? 'bg-sidebar-primary text-white'
                                : 'text-sidebar-foreground hover:bg-sidebar-accent',
                            )}
                          >
                            <span className="flex min-w-0 items-center gap-3">
                              <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
                              <span className="truncate">
                                <span>{item.label}</span>
                                {item.labelSuffix ? <span>{item.labelSuffix}</span> : null}
                                {item.srAlias ? <span className="sr-only">{item.srAlias}</span> : null}
                              </span>
                            </span>
                          </Link>
                        </li>
                      );
                    })}
                  </ul>
                </div>
              );
            })}
            {effectiveRole === 'employee' ? (
              <div className="border-t border-sidebar-border pt-4">
                <p className="mb-1.5 px-3 text-[11px] font-medium uppercase tracking-wider text-sidebar-muted">
                  Layanan Mandiri
                </p>
                <ul className="space-y-0.5">
                  <li>
                    <Link
                      to="/employee/dashboard"
                      className="flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium text-sidebar-foreground hover:bg-sidebar-accent"
                    >
                      <Home className="h-5 w-5 shrink-0" aria-hidden="true" />
                      <span>Beranda Karyawan</span>
                    </Link>
                  </li>
                  <li>
                    <Link
                      to="/employee/approvals"
                      className="flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium text-sidebar-foreground hover:bg-sidebar-accent"
                    >
                      <ClipboardCheck className="h-5 w-5 shrink-0" aria-hidden="true" />
                      <span>Persetujuan Tim</span>
                    </Link>
                  </li>
                </ul>
              </div>
            ) : null}
          </div>
        ) : (
          <div className="space-y-5">
            <ul className="space-y-1">
              {EMPLOYEE_NAV_ITEMS.map((item) => {
                const Icon = item.icon;
                const active = location.pathname === item.to;
                return (
                  <li key={item.to}>
                    <Link
                      to={item.to}
                      aria-current={active ? 'page' : undefined}
                      className={cn(
                        'flex items-center justify-between rounded-lg px-3 py-2.5 text-sm font-medium transition-colors duration-150',
                        active
                          ? 'bg-sidebar-primary text-white'
                          : 'text-sidebar-foreground hover:bg-sidebar-accent',
                      )}
                    >
                      <span className="flex items-center gap-3">
                        <Icon className="h-5 w-5 shrink-0" aria-hidden="true" />
                        <span>{item.label}</span>
                      </span>
                    </Link>
                  </li>
                );
              })}
            </ul>

            {hasOperationalNav && visibleAdminItems.length > 0 ? (
              <div className="border-t border-sidebar-border pt-4">
                <p className="mb-1.5 px-3 text-[11px] font-medium uppercase tracking-wider text-sidebar-muted">
                  Modul Operasional
                </p>
                <ul className="space-y-0.5">
                  {visibleAdminItems.map((item) => {
                    const Icon = item.icon;
                    const active = location.pathname === item.to;
                    return (
                      <li key={item.to}>
                        <Link
                          to={item.to}
                          aria-current={active ? 'page' : undefined}
                          className={cn(
                            'flex items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium transition-colors duration-150',
                            active
                              ? 'bg-sidebar-primary text-white'
                              : 'text-sidebar-foreground hover:bg-sidebar-accent',
                          )}
                        >
                          <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
                          <span className="truncate">
                            <span>{item.label}</span>
                            {item.labelSuffix ? <span>{item.labelSuffix}</span> : null}
                            {item.srAlias ? <span className="sr-only">{item.srAlias}</span> : null}
                          </span>
                        </Link>
                      </li>
                    );
                  })}
                </ul>
              </div>
            ) : null}
          </div>
        )}
      </nav>

      <div className="border-t border-sidebar-border p-3">
        <div className="flex items-center gap-3 rounded-lg px-2 py-2">
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-sidebar-primary text-xs font-semibold text-white">
            {getInitials(userName)}
          </div>
          <div className="min-w-0 flex-1">
            <p className="truncate text-sm font-medium text-white">{userName}</p>
            <p className="truncate text-xs text-sidebar-muted">{roleLabel}</p>
          </div>
        </div>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen bg-background text-foreground">
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-[60] focus:rounded-lg focus:bg-primary focus:px-4 focus:py-2.5 focus:text-sm focus:font-medium focus:text-primary-foreground focus:shadow-lg"
      >
        Lewati ke konten utama
      </a>

      {/* Desktop Sidebar */}
      <aside className="hidden lg:fixed lg:inset-y-0 lg:left-0 lg:z-30 lg:block lg:w-[248px]">
        {renderSidebarContent()}
      </aside>

      {/* Mobile / Tablet Drawer */}
      {drawerOpen ? (
        <div className="fixed inset-0 z-50 lg:hidden" role="dialog" aria-modal="true" aria-label="Menu navigasi">
          <div
            className="fixed inset-0 bg-black/40"
            onClick={() => setDrawerOpen(false)}
          />
          <aside className="fixed inset-y-0 left-0 z-50 w-[264px] max-w-[85vw]">
            {renderSidebarContent()}
          </aside>
        </div>
      ) : null}

      {/* Main Content Column */}
      <div className="flex min-h-screen flex-col lg:pl-[248px]">
        <header className="sticky top-0 z-20 flex h-14 md:h-16 items-center justify-between gap-2 border-b border-border bg-card px-3 sm:px-4 md:px-6 lg:px-8">
          <div className="flex items-center gap-2 sm:gap-3 min-w-0 flex-1">
            <button
              type="button"
              onClick={() => setDrawerOpen(true)}
              className="lg:hidden inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-lg text-foreground hover:bg-secondary"
              aria-label="Buka menu navigasi"
            >
              <Menu className="h-5 w-5" aria-hidden="true" />
            </button>
            <div className="flex items-center gap-2 min-w-0 flex-1">
              <Link
                to={role === 'admin' ? '/admin/dashboard' : '/employee/dashboard'}
                className="lg:hidden shrink-0 rounded focus-visible:outline-2 focus-visible:outline-ring"
              >
                <BrandLogo variant="dark" size="sm" showWordmark={false} />
              </Link>
              <div className="min-w-0 flex-1">
                <p className="truncate text-xs sm:text-sm font-semibold leading-tight text-foreground lg:hidden">
                  {pageTitle}
                </p>
                <p className="hidden lg:flex items-center gap-1.5 truncate text-xs font-medium text-foreground">
                  <Building2 className="h-3.5 w-3.5 shrink-0 text-primary" aria-hidden="true" />
                  <span className="truncate">{activeCompany?.display_name ?? 'PeopleInsight'}</span>
                </p>
                <p className="hidden sm:block truncate text-[11px] text-muted-foreground tabular-nums">
                  {companyContextLabel}
                </p>
              </div>
            </div>
          </div>

          <div className="flex items-center gap-1.5 sm:gap-2.5 shrink-0">
            <NotificationBell />
            {companies && companies.length > 0 && switchCompany ? (
              <select
                id="active-company-switcher"
                name="active_company_id"
                aria-label="Pilih perusahaan aktif"
                value={activeCompanyId ?? companies[0]?.id ?? ''}
                disabled={switchingCompany}
                onChange={async (e) => {
                  setSwitchError(null);
                  const res = await switchCompany(e.target.value);
                  if (!res.ok && res.error) {
                    setSwitchError(res.error);
                  }
                }}
                className="h-9 max-w-[116px] sm:max-w-[200px] truncate rounded-lg border border-border bg-secondary px-2 sm:px-2.5 text-xs font-medium text-foreground"
              >
                {companies.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.display_name} ({c.currency})
                  </option>
                ))}
              </select>
            ) : null}
            <span className="hidden md:inline-flex items-center rounded-md border border-border bg-secondary px-2.5 py-1 text-xs font-medium text-foreground">
              {roleLabel}
            </span>
            <button
              type="button"
              onClick={handleLogout}
              aria-label="Keluar dari sesi"
              className="inline-flex h-9 items-center gap-1.5 sm:gap-2 rounded-lg border border-border bg-card px-2.5 sm:px-3 text-xs font-medium text-foreground hover:bg-secondary"
            >
              <LogOut className="h-3.5 w-3.5 text-muted-foreground" aria-hidden="true" />
              <span className="hidden sm:inline">Keluar</span>
            </button>
          </div>
        </header>

        <main
          id="main-content"
          tabIndex={-1}
          key={companySwitchNonce ?? 0}
          className={cn(
            'pi-fade-in mx-auto w-full max-w-[1440px] flex-1 px-4 py-5 md:px-6 md:py-6 xl:px-8 xl:py-7 focus:outline-none',
            role === 'employee' ? 'pb-24 lg:pb-8' : 'pb-8',
          )}
        >
          {switchError ? (
            <div
              role="alert"
              className="mb-4 rounded-lg border border-[var(--danger-border)] bg-[var(--danger-bg)] px-4 py-2 text-xs text-[var(--danger-text)]"
            >
              {switchError}
            </div>
          ) : null}
          {permissionsError && refreshPermissions ? (
            <div
              role="status"
              className="mb-4 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border bg-secondary/60 px-4 py-2 text-xs text-muted-foreground"
            >
              <span>Sinkronisasi hak akses RBAC tertunda ({permissionsError}).</span>
              <button
                type="button"
                onClick={() => void refreshPermissions()}
                className="inline-flex items-center gap-1 font-medium text-foreground underline underline-offset-2"
              >
                <RefreshCw className="h-3 w-3" aria-hidden="true" />
                Muat ulang hak akses
              </button>
            </div>
          ) : null}
          {children}
        </main>
      </div>

      {/* Employee Mobile Bottom Navigation */}
      {role === 'employee' ? (
        <nav
          aria-label="Navigasi bawah karyawan"
          className="fixed inset-x-0 bottom-0 z-30 border-t border-border bg-card pb-[env(safe-area-inset-bottom)] lg:hidden"
        >
          <ul className="grid grid-cols-4">
            {EMPLOYEE_BOTTOM_NAV.map((item) => {
              const Icon = item.icon;
              const active = location.pathname === item.to;
              return (
                <li key={item.to}>
                  <Link
                    to={item.to}
                    aria-current={active ? 'page' : undefined}
                    className={cn(
                      'flex min-h-[56px] flex-col items-center justify-center gap-1 px-1 py-2 text-[12px] leading-4 font-medium transition-colors',
                      active
                        ? 'bg-accent text-foreground'
                        : 'text-muted-foreground hover:text-foreground',
                    )}
                  >
                    <Icon className="h-5 w-5" aria-hidden="true" />
                    <span>{item.label}</span>
                  </Link>
                </li>
              );
            })}
          </ul>
        </nav>
      ) : null}
    </div>
  );
}
