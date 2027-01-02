import * as React from 'react';
import { Link, Navigate, Outlet, useLocation, useNavigate } from 'react-router-dom';
import {
  Building2,
  ChevronDown,
  ChevronsUpDown,
  ClipboardCheck,
  Home,
  KeyRound,
  LogOut,
  Menu,
  PanelLeftClose,
  PanelLeftOpen,
  RefreshCw,
  Search,
  Settings,
  User,
  X,
} from 'lucide-react';
import {
  ADMIN_GROUP_ORDER,
  ADMIN_NAV_ITEMS,
  ADMIN_QUICK_JUMP_ALIASES,
  COLLAPSIBLE_ADMIN_GROUPS,
  EMPLOYEE_BOTTOM_NAV,
  EMPLOYEE_NAV_ITEMS,
  formatPendingBadgeCount,
  getFullNavItemLabel,
  type NavItem,
  SIDEBAR_COLLAPSE_STORAGE_KEY,
} from '@/app/layouts/navigationConfig';
import { BrandLogo } from '@/components/common/BrandLogo';
import { ErrorBoundary } from '@/components/common/ErrorBoundary';
import { QuickJumpPalette, type QuickJumpItem } from '@/components/common/QuickJumpPalette';
import { MembershipRevokedGate } from '@/features/auth/ProtectedRoute';
import { useAuth } from '@/features/auth/useAuth';
import { NotificationBell } from '@/features/notifications/NotificationBell';
import {
  evaluateOperationalPermissions,
  hasOperationalConsoleAccess,
} from '@/features/rbac/usePermission';
import { useSidebarPendingCounts } from '@/hooks/useSidebarPendingCounts';
import { getInitials, resolveActiveCompanyRoleLabel } from '@/lib/format';
import { supabase } from '@/lib/supabase';
import { cn } from '@/lib/utils';
import type { UserRole } from '@/types/domain';

function readSidebarCollapsed(): boolean {
  try {
    const raw = window.localStorage.getItem(SIDEBAR_COLLAPSE_STORAGE_KEY);
    return raw === '1' || raw === 'true';
  } catch {
    return false;
  }
}

function persistSidebarCollapsed(collapsed: boolean): void {
  try {
    window.localStorage.setItem(SIDEBAR_COLLAPSE_STORAGE_KEY, collapsed ? '1' : '0');
  } catch {
    // Ignore storage errors in restricted environments
  }
}

interface PersistentShellContextValue {
  setPageTitle: (title: string) => void;
}

const PersistentShellContext = React.createContext<PersistentShellContextValue | null>(null);

const ROUTE_PAGE_TITLES: Record<string, string> = {
  // 20 /admin/* routes (aligned 1:1 with navigationConfig.ts)
  '/admin/dashboard': 'Ringkasan SDM',
  '/admin/analytics': 'Analitik & Laporan',
  '/admin/workforce-analytics': 'Analitik & Laporan',
  '/admin/group-dashboard': 'Dashboard Grup',
  '/admin/employees': 'Karyawan',
  '/admin/documents': 'Dokumen',
  '/admin/organization': 'Struktur Organisasi',
  '/admin/companies': 'Perusahaan',
  '/admin/attendance': 'Absensi',
  '/admin/attendance-corrections': 'Koreksi Absensi',
  '/admin/workforce-scheduling': 'Shift & Jadwal',
  '/admin/leaves': 'Izin & Cuti',
  '/admin/leave-management': 'Kebijakan Cuti',
  '/admin/overtime': 'Lembur',
  '/admin/payroll': 'Payroll & Pajak',
  '/admin/approval-workflows': 'Alur Persetujuan',
  '/admin/approval-monitoring': 'Monitoring Persetujuan',
  '/admin/access-control': 'Hak Akses',
  '/admin/integrations': 'Integrasi & Reliabilitas',
  '/admin/data': 'Manajemen Data',
  '/admin/settings': 'Pengaturan Kantor',

  // 9 /employee/* routes (aligned 1:1 with navigationConfig.ts)
  '/employee/dashboard': 'Beranda',
  '/employee/approvals': 'Persetujuan Tim',
  '/employee/attendance': 'Absensi',
  '/employee/attendance-corrections': 'Koreksi Absensi',
  '/employee/overtime': 'Lembur',
  '/employee/leaves': 'Izin & Cuti',
  '/employee/profile': 'Profil',
  '/employee/payroll': 'Gaji & Slip',
  '/employee/settings': 'Pengaturan',
};

interface AppShellProps {
  role: UserRole;
  pageTitle: string;
  children: React.ReactNode;
}

interface AppShellInnerProps extends AppShellProps {
  isPersistent?: boolean;
}

export function MainContentSkeleton() {
  return (
    <div
      className="space-y-6 py-1"
      role="status"
      aria-busy="true"
      aria-label="Memuat konten halaman"
    >
      <div className="space-y-2">
        <div className="skeleton-shimmer h-7 w-56 rounded-md" />
        <div className="skeleton-shimmer h-4 w-80 max-w-full rounded-md" />
      </div>
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {[0, 1, 2, 3].map((idx) => (
          <div
            key={idx}
            className="rounded-[10px] border border-border bg-card p-5 space-y-3"
          >
            <div className="skeleton-shimmer h-3.5 w-24 rounded" />
            <div className="skeleton-shimmer h-7 w-20 rounded" />
            <div className="skeleton-shimmer h-3 w-32 rounded" />
          </div>
        ))}
      </div>
      <div className="rounded-[10px] border border-border bg-card p-5 space-y-3">
        <div className="skeleton-shimmer h-5 w-44 rounded" />
        <div className="skeleton-shimmer h-10 w-full rounded-md" />
        <div className="skeleton-shimmer h-10 w-full rounded-md" />
        <div className="skeleton-shimmer h-10 w-full rounded-md" />
      </div>
    </div>
  );
}

export function AppShell({ role, pageTitle, children }: AppShellProps) {
  const persistentShell = React.useContext(PersistentShellContext);

  React.useEffect(() => {
    if (persistentShell) {
      persistentShell.setPageTitle(pageTitle);
    }
  }, [persistentShell, pageTitle]);

  if (persistentShell) {
    return <>{children}</>;
  }

  return (
    <AppShellInner role={role} pageTitle={pageTitle} isPersistent={false}>
      {children}
    </AppShellInner>
  );
}

export function PersistentAppShell({ role }: { role: UserRole }) {
  const location = useLocation();
  const {
    loading,
    permissionsLoading,
    context,
    permissions,
    activeCompanyId,
    membershipRevoked,
  } = useAuth();

  const pathnameRef = React.useRef(location.pathname);
  pathnameRef.current = location.pathname;

  const [overrideTitleState, setOverrideTitleState] = React.useState<{
    path: string;
    title: string;
  } | null>(null);

  const setPageTitle = React.useCallback((title: string) => {
    const currentPath = pathnameRef.current;
    setOverrideTitleState((prev) =>
      prev && prev.path === currentPath && prev.title === title
        ? prev
        : { path: currentPath, title },
    );
  }, []);

  React.useEffect(() => {
    setOverrideTitleState((prev) => (prev && prev.path !== location.pathname ? null : prev));
  }, [location.pathname]);

  const prevScrollPathRef = React.useRef(location.pathname);
  React.useEffect(() => {
    if (prevScrollPathRef.current === location.pathname) {
      return;
    }
    prevScrollPathRef.current = location.pathname;
    if (typeof window.scrollTo === 'function') {
      try {
        window.scrollTo({ top: 0, behavior: 'instant' });
      } catch {
        // Ignore in restricted or non-browser test environments
      }
    }
  }, [location.pathname]);

  const contextValue = React.useMemo<PersistentShellContextValue>(
    () => ({ setPageTitle }),
    [setPageTitle],
  );

  if (loading || (permissionsLoading && !permissions)) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-background p-6">
        <div className="space-y-2 text-center" aria-busy="true">
          <div className="mx-auto h-8 w-8 animate-spin rounded-full border-2 border-primary border-t-transparent" />
          <p className="text-sm text-muted-foreground">Memeriksa sesi dan hak akses…</p>
        </div>
      </div>
    );
  }

  if (!context) {
    return <Navigate to="/login" replace />;
  }

  if (membershipRevoked) {
    return <MembershipRevokedGate />;
  }

  if (role === 'employee' && context.role !== 'employee') {
    return <Navigate to="/403" replace />;
  }

  if (role === 'admin' && !hasOperationalConsoleAccess(permissions, context.role, activeCompanyId)) {
    return <Navigate to="/403" replace />;
  }

  const activeOverrideTitle =
    overrideTitleState && overrideTitleState.path === location.pathname
      ? overrideTitleState.title
      : null;
  const resolvedTitle =
    activeOverrideTitle ??
    ROUTE_PAGE_TITLES[location.pathname] ??
    (role === 'admin' ? 'Ringkasan SDM' : 'Beranda');

  return (
    <AppShellInner role={role} pageTitle={resolvedTitle} isPersistent>
      <PersistentShellContext.Provider value={contextValue}>
        <ErrorBoundary variant="section" resetKey={location.pathname}>
          <React.Suspense fallback={<MainContentSkeleton />}>
            <div key={location.pathname} className="pi-fade-in">
              <Outlet />
            </div>
          </React.Suspense>
        </ErrorBoundary>
      </PersistentShellContext.Provider>
    </AppShellInner>
  );
}

function AppShellInner({ role, pageTitle, children, isPersistent = false }: AppShellInnerProps) {
  const location = useLocation();
  const navigate = useNavigate();
  const {
    context,
    permissions,
    permissionsError,
    companies,
    activeCompanyId,
    membershipRevoked,
    companySwitchNonce,
    switchingCompany,
    refreshPermissions,
    switchCompany,
    signOut,
  } = useAuth();

  const [drawerOpen, setDrawerOpen] = React.useState(false);
  const mobileMenuTriggerRef = React.useRef<HTMLButtonElement | null>(null);

  React.useEffect(() => {
    if (!drawerOpen) return;
    const trigger = mobileMenuTriggerRef.current;
    const handleDrawerKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        setDrawerOpen(false);
      }
    };
    document.addEventListener('keydown', handleDrawerKeyDown);
    return () => {
      document.removeEventListener('keydown', handleDrawerKeyDown);
      if (trigger && trigger.isConnected) {
        try {
          trigger.focus({ preventScroll: true });
        } catch {
          trigger.focus();
        }
      }
    };
  }, [drawerOpen]);
  const [sidebarCollapsed, setSidebarCollapsed] = React.useState<boolean>(() =>
    readSidebarCollapsed(),
  );
  const [profileMenuOpen, setProfileMenuOpen] = React.useState(false);
  const [quickJumpOpen, setQuickJumpOpen] = React.useState(false);
  const [switchError, setSwitchError] = React.useState<string | null>(null);
  const [switchNotice, setSwitchNotice] = React.useState<string | null>(null);
  const [mustChangePassword, setMustChangePassword] = React.useState(false);

  React.useEffect(() => {
    let active = true;
    const client = supabase;
    if (!context?.user_id || !client?.auth || typeof client.auth.getSession !== 'function') {
      setMustChangePassword((prev) => (prev ? false : prev));
      return;
    }

    const syncFromMetadata = (meta: unknown) => {
      const next = Boolean(
        meta &&
          typeof meta === 'object' &&
          (meta as Record<string, unknown>).must_change_password === true,
      );
      if (active) {
        setMustChangePassword((prev) => (prev === next ? prev : next));
      }
    };

    void client.auth
      .getSession()
      .then(({ data }) => {
        syncFromMetadata(data.session?.user?.user_metadata);
      })
      .catch(() => {
        if (active) setMustChangePassword((prev) => (prev ? false : prev));
      });

    if (typeof client.auth.onAuthStateChange !== 'function') {
      return () => {
        active = false;
      };
    }

    const { data: subscription } = client.auth.onAuthStateChange((_event, session) => {
      syncFromMetadata(session?.user?.user_metadata);
    });

    return () => {
      active = false;
      subscription?.subscription?.unsubscribe();
    };
  }, [context?.user_id]);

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

  const toggleSidebarCollapse = () => {
    setSidebarCollapsed((prev) => {
      const next = !prev;
      persistSidebarCollapsed(next);
      return next;
    });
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

  const roleLabel = resolveActiveCompanyRoleLabel(permissions, activeCompanyId, effectiveRole);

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
        { scope: item.requiredScope ?? 'any', activeCompanyId },
      );
    });
  }, [permissions, effectiveRole, activeCompanyId]);

  const canQueryAdminPending = React.useMemo(
    () =>
      evaluateOperationalPermissions(
        permissions,
        effectiveRole,
        [
          'access_control.view',
          'leave.manage',
          'leave.approve',
          'attendance.manage',
          'attendance.approve',
          'overtime.approve',
          'payroll.approve',
        ],
        { scope: 'any', activeCompanyId },
      ),
    [permissions, effectiveRole, activeCompanyId],
  );

  const canQueryApprovalMonitoring = React.useMemo(
    () =>
      evaluateOperationalPermissions(
        permissions,
        effectiveRole,
        [
          'access_control.view',
          'leave.manage',
          'attendance.manage',
          'payroll.approve',
          'reports.view',
        ],
        { scope: 'company', activeCompanyId },
      ),
    [permissions, effectiveRole, activeCompanyId],
  );

  const pendingCounts = useSidebarPendingCounts({
    role,
    userId: context?.user_id,
    companyId: activeCompanyId,
    companySwitchNonce,
    canQueryAdminPending,
    canQueryApprovalMonitoring,
  });

  React.useEffect(() => {
    setDrawerOpen(false);
    setProfileMenuOpen(false);
  }, [location.pathname]);

  React.useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (
        (event.ctrlKey || event.metaKey) &&
        !event.altKey &&
        !event.shiftKey &&
        event.key.toLowerCase() === 'k'
      ) {
        event.preventDefault();
        setQuickJumpOpen((prev) => !prev);
      } else if (event.key === 'Escape' && profileMenuOpen) {
        setProfileMenuOpen(false);
      }
    };
    document.addEventListener('keydown', handleKeyDown);
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, [profileMenuOpen]);

  const handleLogout = async () => {
    setProfileMenuOpen(false);
    await signOut();
    navigate('/login', { replace: true });
  };

  const handleCompanyChange = async (nextCompanyId: string) => {
    if (!switchCompany) return;
    setSwitchError(null);
    const targetCompany = (companies ?? []).find((c) => c.id === nextCompanyId);
    const res = await switchCompany(nextCompanyId);
    if (!res.ok && res.error) {
      setSwitchError(res.error);
      setSwitchNotice(null);
      return;
    }
    if (targetCompany) {
      setSwitchNotice(`Beralih ke ${targetCompany.display_name}`);
    }
  };

  React.useEffect(() => {
    if (!switchNotice) return;
    const timer = window.setTimeout(() => setSwitchNotice(null), 3500);
    return () => window.clearTimeout(timer);
  }, [switchNotice]);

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

  const quickJumpItems = React.useMemo<QuickJumpItem[]>(() => {
    const quickActions: QuickJumpItem[] = [
      {
        id: 'action-toggle-sidebar',
        label: 'Toggle Sidebar Mini-Rail',
        group: 'Aksi Cepat',
        keywords: 'sidebar collapse mini-rail ciutkan perluas navigasi',
        icon: sidebarCollapsed ? PanelLeftOpen : PanelLeftClose,
        onAction: () => toggleSidebarCollapse(),
      },
      {
        id: 'action-sign-out',
        label: 'Keluar dari Sesi',
        group: 'Aksi Cepat',
        keywords: 'logout keluar sign out sesi',
        icon: LogOut,
        onAction: () => void handleLogout(),
      },
    ];

    if (role === 'admin') {
      const list: QuickJumpItem[] = visibleAdminItems.map((item) => ({
        label: getFullNavItemLabel(item),
        to: item.to,
        group: item.group ?? 'Menu',
        keywords: item.keywords ?? '',
        icon: item.icon,
      }));
      for (const alias of ADMIN_QUICK_JUMP_ALIASES) {
        if (
          !alias.requiredPermissions ||
          evaluateOperationalPermissions(
            permissions,
            effectiveRole,
            alias.requiredPermissions,
            {
              scope: alias.requiredScope ?? 'any',
              activeCompanyId,
            },
          )
        ) {
          list.push({
            label: getFullNavItemLabel(alias),
            to: alias.to,
            group: alias.group ?? 'Pintasan Modul',
            keywords: alias.keywords ?? '',
            icon: alias.icon,
          });
        }
      }
      if (effectiveRole === 'employee') {
        list.push(
          {
            label: 'Beranda Karyawan',
            to: '/employee/dashboard',
            group: 'Layanan Mandiri',
            icon: Home,
          },
          {
            label: 'Persetujuan Tim',
            to: '/employee/approvals',
            group: 'Layanan Mandiri',
            icon: ClipboardCheck,
          },
        );
      }
      return [...list, ...quickActions];
    }

    const list: QuickJumpItem[] = EMPLOYEE_NAV_ITEMS.map((item) => ({
      label: getFullNavItemLabel(item),
      to: item.to,
      group: item.group ?? 'Layanan Mandiri',
      keywords: item.keywords ?? '',
      icon: item.icon,
    }));
    if (hasOperationalNav) {
      for (const item of visibleAdminItems) {
        list.push({
          label: getFullNavItemLabel(item),
          to: item.to,
          group: 'Modul Operasional',
          keywords: item.keywords ?? '',
          icon: item.icon,
        });
      }
    }
    return [...list, ...quickActions];
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [role, visibleAdminItems, effectiveRole, hasOperationalNav, sidebarCollapsed]);

  const canAccessAdminSettings = visibleAdminItems.some((item) => item.to === '/admin/settings');

  const renderNavItem = (item: NavItem, collapsed: boolean) => {
    const Icon = item.icon;
    const active = location.pathname === item.to;
    const fullLabel = getFullNavItemLabel(item);
    const badgeText = formatPendingBadgeCount(pendingCounts[item.to]);

    return (
      <li key={item.to}>
        <Link
          to={item.to}
          aria-current={active ? 'page' : undefined}
          aria-label={collapsed ? fullLabel : undefined}
          title={collapsed ? fullLabel : undefined}
          className={cn(
            'relative flex items-center rounded-lg text-sm font-medium transition-colors duration-100 focus:outline-none focus-visible:outline-2 focus-visible:outline-sidebar-ring',
            collapsed ? 'justify-center px-2 py-2' : 'justify-between gap-2 px-3 py-1.5',
            active
              ? 'bg-sidebar-accent text-white font-semibold'
              : 'text-sidebar-foreground hover:bg-sidebar-accent/70 hover:text-white',
          )}
        >
          {active ? (
            <span
              aria-hidden="true"
              data-active-indicator="true"
              className="absolute left-0 top-1.5 bottom-1.5 w-[3px] rounded-r-full bg-[var(--brand-celadon)]"
            />
          ) : null}
          <span className={cn('flex min-w-0 items-center', collapsed ? 'justify-center' : 'gap-2.5')}>
            <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
            {collapsed ? (
              <span className="sr-only">{fullLabel}</span>
            ) : (
              <span className="truncate">
                <span>{item.label}</span>
                {item.labelSuffix ? <span>{item.labelSuffix}</span> : null}
              </span>
            )}
          </span>
          {badgeText ? (
            collapsed ? (
              <span
                data-collapsed-badge-dot="true"
                title="Menunggu tindakan HR"
                className="absolute right-2 top-1.5 h-1.5 w-1.5 rounded-full bg-[var(--brand-celadon)]"
              >
                <span className="sr-only">{badgeText} menunggu tindakan HR</span>
              </span>
            ) : (
              <span
                title="Menunggu tindakan HR"
                className="inline-flex shrink-0 min-w-[20px] items-center justify-center rounded-full bg-sidebar-primary px-1.5 py-0.5 text-[10px] font-semibold leading-none text-white tabular-nums"
              >
                {badgeText}
              </span>
            )
          ) : null}
        </Link>
      </li>
    );
  };

  const renderSidebarContent = (surface: 'desktop' | 'mobile') => {
    const collapsed = surface === 'desktop' && sidebarCollapsed;
    const switcherId =
      surface === 'desktop' ? 'active-company-switcher' : 'mobile-active-company-switcher';
    const switcherName =
      surface === 'desktop' ? 'active_company_id' : 'mobile_active_company_id';
    const switcherAria =
      surface === 'desktop' ? 'Pilih perusahaan aktif' : 'Pilih perusahaan aktif (mobile)';

    return (
      <div className="flex h-full flex-col bg-sidebar text-sidebar-foreground">
        {/* Brand Header + Collapse / Close Toggle */}
        <div
          className={cn(
            'flex h-16 shrink-0 items-center border-b border-sidebar-border',
            collapsed ? 'justify-center px-2' : 'justify-between px-4',
          )}
        >
          <Link
            to={role === 'admin' ? '/admin/dashboard' : '/employee/dashboard'}
            className="inline-flex items-center focus-visible:outline-2 focus-visible:outline-sidebar-ring rounded"
            title={collapsed ? 'PeopleInsight' : undefined}
          >
            <BrandLogo variant="light" size="sm" showWordmark={!collapsed} />
          </Link>
          {surface === 'desktop' ? (
            !collapsed ? (
              <button
                type="button"
                onClick={toggleSidebarCollapse}
                aria-label="Ciutkan sidebar navigasi"
                aria-expanded="true"
                title="Ciutkan sidebar"
                className="hidden lg:inline-flex h-8 w-8 items-center justify-center rounded-md text-sidebar-muted hover:bg-sidebar-accent hover:text-white focus-visible:outline-2 focus-visible:outline-sidebar-ring"
              >
                <PanelLeftClose className="h-4 w-4" aria-hidden="true" />
              </button>
            ) : null
          ) : (
            <button
              type="button"
              onClick={() => setDrawerOpen(false)}
              className="lg:hidden inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-md text-sidebar-foreground hover:bg-sidebar-accent focus-visible:outline-2 focus-visible:outline-sidebar-ring"
              aria-label="Tutup menu navigasi"
            >
              <X className="h-5 w-5" />
            </button>
          )}
        </div>

        {/* Expand button when collapsed on desktop */}
        {collapsed ? (
          <div className="flex justify-center border-b border-sidebar-border py-2">
            <button
              type="button"
              onClick={toggleSidebarCollapse}
              aria-label="Perluas sidebar navigasi"
              aria-expanded="false"
              title="Perluas sidebar"
              className="inline-flex h-8 w-8 items-center justify-center rounded-md text-sidebar-muted hover:bg-sidebar-accent hover:text-white focus-visible:outline-2 focus-visible:outline-sidebar-ring"
            >
              <PanelLeftOpen className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>
        ) : null}

        {/* Sidebar Workspace Switcher */}
        {companies && companies.length > 0 && switchCompany ? (
          <div
            className={cn(
              'shrink-0 border-b border-sidebar-border',
              collapsed ? 'flex justify-center px-2 py-2' : 'px-3 py-2',
            )}
          >
            {collapsed ? (
              <button
                type="button"
                onClick={toggleSidebarCollapse}
                aria-label={`Workspace aktif: ${activeCompany?.display_name ?? 'Perusahaan'}`}
                title={`${activeCompany?.display_name ?? 'Perusahaan'} (${companyContextLabel})`}
                className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-sidebar-border bg-sidebar-accent/50 text-sidebar-foreground hover:bg-sidebar-accent hover:text-white"
              >
                <Building2 className="h-4 w-4" aria-hidden="true" />
              </button>
            ) : (
              <div className="space-y-1">
                <label
                  htmlFor={switcherId}
                  className="block px-1 text-[10px] font-semibold uppercase tracking-wider text-sidebar-muted"
                >
                  Workspace Perusahaan
                </label>
                <select
                  id={switcherId}
                  name={switcherName}
                  aria-label={switcherAria}
                  value={activeCompanyId ?? companies[0]?.id ?? ''}
                  disabled={switchingCompany}
                  onChange={(e) => void handleCompanyChange(e.target.value)}
                  className="sidebar-select h-9 w-full truncate rounded-lg border border-sidebar-border bg-sidebar-accent/60 px-2.5 text-xs font-medium text-white focus:border-[var(--brand-celadon)] focus:outline-none focus:ring-1 focus:ring-[var(--brand-celadon)]"
                >
                  {companies.map((c) => (
                    <option key={c.id} value={c.id} className="bg-sidebar text-white">
                      {c.display_name} ({c.currency})
                    </option>
                  ))}
                </select>
                <p className="truncate px-1 text-[11px] text-sidebar-muted tabular-nums">
                  {companyContextLabel}
                </p>
              </div>
            )}
          </div>
        ) : !collapsed ? (
          <div className="shrink-0 border-b border-sidebar-border px-4 py-2">
            <p className="truncate text-[11px] text-sidebar-muted tabular-nums">
              {companyContextLabel}
            </p>
          </div>
        ) : null}

        {/* Scrollable Navigation (Custom Dark Scrollbar) */}
        <nav
          className={cn(
            'sidebar-scroll overscroll-contain flex-1 overflow-y-auto pt-3.5 pb-4 scroll-pt-4',
            collapsed ? 'px-2' : 'px-2.5',
          )}
          aria-label="Navigasi utama"
        >
          {role === 'admin' ? (
            <div className={collapsed ? 'space-y-2' : 'space-y-3'}>
              {groupedAdminNav.map((group, groupIdx) => {
                const isCollapsible = COLLAPSIBLE_ADMIN_GROUPS.has(group.name);
                const isExpanded = collapsed || !isCollapsible || Boolean(expandedGroups[group.name]);
                const listId = `${surface}-sidebar-group-${group.name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`;

                return (
                  <div key={group.name}>
                    {collapsed ? (
                      groupIdx > 0 ? (
                        <div
                          className="mx-2 my-2 h-px bg-sidebar-border/80"
                          aria-hidden="true"
                        />
                      ) : null
                    ) : isCollapsible ? (
                      <button
                        type="button"
                        aria-expanded={isExpanded}
                        aria-controls={listId}
                        onClick={() => toggleSidebarGroup(group.name)}
                        className="mb-1 flex w-full items-center justify-between rounded-md px-2.5 py-1 text-[11px] font-semibold uppercase tracking-wider text-sidebar-muted hover:bg-sidebar-accent/50 hover:text-sidebar-foreground focus-visible:outline-2 focus-visible:outline-sidebar-ring"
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
                      <p className="mb-1 px-2.5 text-[11px] font-semibold uppercase tracking-wider text-sidebar-muted">
                        {group.name}
                      </p>
                    )}
                    <ul
                      id={listId}
                      hidden={!isExpanded}
                      className={cn('space-y-0.5', !isExpanded && 'hidden')}
                    >
                      {group.items.map((item) => renderNavItem(item, collapsed))}
                    </ul>
                  </div>
                );
              })}
              {effectiveRole === 'employee' ? (
                <div className="border-t border-sidebar-border pt-3">
                  {!collapsed ? (
                    <p className="mb-1 px-2.5 text-[11px] font-semibold uppercase tracking-wider text-sidebar-muted">
                      Layanan Mandiri
                    </p>
                  ) : null}
                  <ul className="space-y-0.5">
                    {renderNavItem(
                      { label: 'Beranda Karyawan', to: '/employee/dashboard', icon: Home },
                      collapsed,
                    )}
                    {renderNavItem(
                      {
                        label: 'Persetujuan Tim',
                        to: '/employee/approvals',
                        icon: ClipboardCheck,
                      },
                      collapsed,
                    )}
                  </ul>
                </div>
              ) : null}
            </div>
          ) : (
            <div className="space-y-4">
              <ul className="space-y-0.5">
                {EMPLOYEE_NAV_ITEMS.map((item) => renderNavItem(item, collapsed))}
              </ul>

              {hasOperationalNav && visibleAdminItems.length > 0 ? (
                <div className="border-t border-sidebar-border pt-3">
                  {!collapsed ? (
                    <p className="mb-1 px-2.5 text-[11px] font-semibold uppercase tracking-wider text-sidebar-muted">
                      Modul Operasional
                    </p>
                  ) : null}
                  <ul className="space-y-0.5">
                    {visibleAdminItems.map((item) => renderNavItem(item, collapsed))}
                  </ul>
                </div>
              ) : null}
            </div>
          )}
        </nav>

        {/* Interactive Profile Footer */}
        <div
          className={cn(
            'relative shrink-0 border-t border-sidebar-border p-2.5',
            role === 'employee' && 'pb-5',
          )}
        >
          {profileMenuOpen ? (
            <div
              role="menu"
              aria-label="Opsi profil pengguna"
              className={cn(
                'absolute bottom-full z-40 mb-2 rounded-xl border border-border bg-card p-1.5 text-card-foreground shadow-lg',
                collapsed ? 'left-2 w-56' : 'inset-x-2.5',
              )}
            >
              <div className="border-b border-border px-2.5 py-2">
                <p className="truncate text-xs font-semibold text-foreground">{userName}</p>
                <p className="truncate text-[11px] text-muted-foreground">{roleLabel}</p>
              </div>
              <div className="py-1">
                {role === 'employee' ? (
                  <Link
                    to="/employee/profile"
                    role="menuitem"
                    onClick={() => setProfileMenuOpen(false)}
                    className="flex items-center gap-2 rounded-lg px-2.5 py-1.5 text-xs font-medium text-foreground hover:bg-secondary"
                  >
                    <User className="h-3.5 w-3.5 text-muted-foreground" aria-hidden="true" />
                    <span>Profil &amp; Dokumen</span>
                  </Link>
                ) : null}
                {role === 'employee' || canAccessAdminSettings ? (
                  <Link
                    to={role === 'admin' ? '/admin/settings' : '/employee/settings'}
                    role="menuitem"
                    onClick={() => setProfileMenuOpen(false)}
                    className="flex items-center gap-2 rounded-lg px-2.5 py-1.5 text-xs font-medium text-foreground hover:bg-secondary"
                  >
                    <Settings className="h-3.5 w-3.5 text-muted-foreground" aria-hidden="true" />
                    <span>{role === 'admin' ? 'Pengaturan Kantor' : 'Pengaturan'}</span>
                  </Link>
                ) : null}
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => void handleLogout()}
                  className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-xs font-medium text-[var(--danger-text)] hover:bg-[var(--danger-bg)]"
                >
                  <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Keluar dari akun</span>
                </button>
              </div>
            </div>
          ) : null}

          <div
            className={cn(
              'flex items-center gap-1.5',
              collapsed ? 'flex-col justify-center' : 'justify-between',
            )}
          >
            <button
              type="button"
              onClick={() => setProfileMenuOpen((prev) => !prev)}
              aria-label={`Menu profil ${userName}`}
              aria-haspopup="menu"
              aria-expanded={profileMenuOpen}
              title={collapsed ? `${userName} (${roleLabel})` : undefined}
              className={cn(
                'flex min-w-0 items-center rounded-lg p-1.5 text-left transition-colors hover:bg-sidebar-accent focus-visible:outline-2 focus-visible:outline-sidebar-ring',
                collapsed ? 'justify-center' : 'flex-1 gap-2.5',
              )}
            >
              <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-sidebar-primary text-xs font-semibold text-white">
                {getInitials(userName)}
              </div>
              {!collapsed ? (
                <>
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-xs font-semibold text-white">{userName}</p>
                    <p className="truncate text-[11px] text-sidebar-muted">{roleLabel}</p>
                  </div>
                  <ChevronsUpDown
                    className="h-3.5 w-3.5 shrink-0 text-sidebar-muted"
                    aria-hidden="true"
                  />
                </>
              ) : null}
            </button>
            <button
              type="button"
              onClick={() => void handleLogout()}
              aria-label="Keluar dari sesi"
              title="Keluar"
              className={cn(
                'inline-flex shrink-0 items-center justify-center rounded-lg text-sidebar-muted hover:bg-sidebar-accent hover:text-white focus-visible:outline-2 focus-visible:outline-sidebar-ring',
                surface === 'mobile' ? 'min-h-[44px] min-w-[44px]' : 'h-8 w-8',
              )}
            >
              <LogOut className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>
        </div>
      </div>
    );
  };

  if (membershipRevoked) {
    return <MembershipRevokedGate />;
  }

  return (
    <div className="min-h-screen bg-background text-foreground">
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-[60] focus:rounded-lg focus:bg-primary focus:px-4 focus:py-2.5 focus:text-sm focus:font-medium focus:text-primary-foreground focus:shadow-lg"
      >
        Lewati ke konten utama
      </a>

      {/* Desktop Collapsible Sidebar (248px <-> 72px) */}
      <aside
        className={cn(
          'hidden lg:fixed lg:inset-y-0 lg:left-0 lg:z-30 lg:block will-change-[width] transition-[width] duration-200',
          sidebarCollapsed ? 'lg:w-[72px]' : 'lg:w-[248px]',
        )}
      >
        {renderSidebarContent('desktop')}
      </aside>

      {/* Mobile / Tablet Drawer */}
      {drawerOpen ? (
        <div
          className="fixed inset-0 z-50 lg:hidden"
          role="dialog"
          aria-modal="true"
          aria-label="Menu navigasi"
        >
          <div className="fixed inset-0 bg-black/40" onClick={() => setDrawerOpen(false)} />
          <aside className="fixed inset-y-0 left-0 z-50 w-[264px] max-w-[85vw]">
            {renderSidebarContent('mobile')}
          </aside>
        </div>
      ) : null}

      {/* Main Content Column */}
      <div
        className={cn(
          'flex min-h-screen flex-col transition-[padding] duration-200',
          sidebarCollapsed ? 'lg:pl-[72px]' : 'lg:pl-[248px]',
        )}
      >
        <header className="sticky top-0 z-20 flex h-14 md:h-16 items-center justify-between gap-2 border-b border-border bg-card px-3 sm:px-4 md:px-6 lg:px-8">
          <div className="flex items-center gap-2 sm:gap-3 min-w-0 flex-1">
            <button
              ref={mobileMenuTriggerRef}
              type="button"
              onClick={() => setDrawerOpen(true)}
              className="lg:hidden inline-flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center rounded-lg text-foreground hover:bg-secondary focus-visible:outline-2 focus-visible:outline-ring"
              aria-label="Buka menu navigasi"
            >
              <Menu className="h-5 w-5" aria-hidden="true" />
            </button>
            <div className="min-w-0 flex-1">
              <p className="min-w-0 truncate text-sm font-semibold leading-tight text-foreground lg:hidden">
                {pageTitle}
              </p>
              <div className="hidden lg:flex items-center gap-1.5 text-xs text-muted-foreground min-w-0">
                {activeGroupForPath ? (
                  <>
                    <span className="truncate">{activeGroupForPath}</span>
                    <span aria-hidden="true" className="text-border-strong">
                      /
                    </span>
                  </>
                ) : null}
                <span className="truncate font-semibold text-foreground">{pageTitle}</span>
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setQuickJumpOpen(true)}
              aria-label="Buka navigasi cepat (Ctrl+K)"
              className="hidden lg:inline-flex h-9 items-center gap-2 rounded-lg border border-border bg-secondary/70 px-3 text-xs font-medium text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring"
            >
              <Search className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span>Cari menu…</span>
              <kbd className="inline-flex items-center rounded border border-border bg-card px-1.5 py-0.5 font-mono text-[10px] text-muted-foreground">
                Ctrl K
              </kbd>
            </button>
            <NotificationBell />
          </div>
        </header>

        <main
          id="main-content"
          tabIndex={-1}
          className={cn(
            'mx-auto w-full max-w-[1440px] flex-1 px-4 py-5 md:px-6 md:py-6 xl:px-8 xl:py-7 focus:outline-none',
            role === 'employee' ? 'pb-24 lg:pb-8' : 'pb-8',
          )}
        >
          {switchNotice ? (
            <div
              role="status"
              className="mb-4 rounded-lg border border-[var(--info-border)] bg-[var(--info-bg)] px-4 py-2 text-xs font-medium text-[var(--info-text)]"
            >
              {switchNotice}
            </div>
          ) : null}
          {mustChangePassword &&
          location.pathname !== '/admin/settings' &&
          location.pathname !== '/employee/settings' ? (
            <div
              role="status"
              className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-lg border border-[var(--info-border)] bg-[var(--info-bg)] px-4 py-3 text-xs text-[var(--info-text)]"
            >
              <div className="flex items-start gap-2.5 min-w-0">
                <KeyRound className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                <span>
                  Anda masuk dengan kata sandi sementara dari HR. Demi keamanan, segera perbarui
                  kata sandi Anda.
                </span>
              </div>
              <Link
                to={
                  role === 'admin' && canAccessAdminSettings
                    ? '/admin/settings'
                    : '/employee/settings'
                }
                className="inline-flex shrink-0 items-center rounded-md bg-primary px-3 py-1.5 text-xs font-medium text-primary-foreground hover:bg-[var(--primary-hover)] focus-visible:outline-2 focus-visible:outline-ring"
              >
                Ganti Kata Sandi
              </Link>
            </div>
          ) : null}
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
          {isPersistent ? (
            children
          ) : (
            <ErrorBoundary
              variant="section"
              resetKey={`${location.pathname}-${companySwitchNonce ?? 0}`}
            >
              <React.Fragment key={companySwitchNonce ?? 0}>{children}</React.Fragment>
            </ErrorBoundary>
          )}
        </main>
      </div>

      {/* Quick Jump Command Palette (Ctrl+K / Cmd+K) */}
      <QuickJumpPalette
        open={quickJumpOpen}
        onClose={() => setQuickJumpOpen(false)}
        items={quickJumpItems}
        onSelect={(to) => {
          setQuickJumpOpen(false);
          navigate(to);
        }}
      />

      {/* Employee Mobile Bottom Navigation */}
      {role === 'employee' ? (
        <nav
          aria-label="Navigasi bawah karyawan"
          className="fixed inset-x-0 bottom-0 z-30 overflow-x-hidden border-t border-border bg-card/95 pb-[env(safe-area-inset-bottom)] backdrop-blur-xs lg:hidden"
        >
          <ul className="grid grid-cols-4">
            {EMPLOYEE_BOTTOM_NAV.map((item) => {
              const Icon = item.icon;
              const active = location.pathname === item.to;
              return (
                <li key={item.to} className="min-w-0">
                  <Link
                    to={item.to}
                    aria-current={active ? 'page' : undefined}
                    className={cn(
                      'relative flex min-h-[60px] min-w-[44px] touch-manipulation flex-col items-center justify-center gap-1 px-1 py-2 text-[12px] leading-4 font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-ring',
                      active
                        ? 'text-primary font-semibold'
                        : 'text-muted-foreground hover:text-foreground',
                    )}
                  >
                    {active ? (
                      <span
                        aria-hidden="true"
                        data-bottom-nav-indicator="true"
                        className="absolute inset-x-3 top-0 h-[3px] rounded-b-full bg-primary"
                      />
                    ) : null}
                    <Icon className="h-5 w-5 shrink-0" aria-hidden="true" />
                    <span className="truncate max-w-full">{item.label}</span>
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
