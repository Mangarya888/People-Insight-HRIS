import * as React from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import {
  CalendarDays,
  ChartNoAxesCombined,
  Clock,
  Database,
  FolderLock,
  Home,
  LayoutDashboard,
  LogOut,
  Menu,
  Settings,
  SlidersHorizontal,
  User,
  UsersRound,
  Wallet,
  X,
} from 'lucide-react';
import { cn } from '@/lib/utils';
import { getInitials } from '@/lib/format';
import { useAuth } from '@/features/auth/useAuth';
import type { UserRole } from '@/types/domain';

interface NavItem {
  label: string;
  to: string;
  icon: React.ComponentType<{ className?: string }>;
  group?: string;
  availableInG1?: boolean;
}

const ADMIN_NAV_ITEMS: NavItem[] = [
  { label: 'Ringkasan', to: '/admin/dashboard', icon: LayoutDashboard, group: 'Utama', availableInG1: true },
  { label: 'Karyawan', to: '/admin/employees', icon: UsersRound, group: 'SDM', availableInG1: true },
  { label: 'Absensi', to: '/admin/attendance', icon: Clock, group: 'SDM', availableInG1: true },
  { label: 'Pengajuan izin', to: '/admin/leaves', icon: CalendarDays, group: 'SDM', availableInG1: true },
  { label: 'Kebijakan cuti', to: '/admin/leave-management', icon: SlidersHorizontal, group: 'SDM', availableInG1: true },
  { label: 'Dokumen', to: '/admin/documents', icon: FolderLock, group: 'SDM', availableInG1: true },
  { label: 'Payroll', to: '/admin/payroll', icon: Wallet, group: 'Keuangan', availableInG1: true },
  { label: 'Analitik', to: '/admin/analytics', icon: ChartNoAxesCombined, group: 'Data', availableInG1: true },
  { label: 'Manajemen data', to: '/admin/data', icon: Database, group: 'Data', availableInG1: true },
  { label: 'Pengaturan', to: '/admin/settings', icon: Settings, group: 'Sistem', availableInG1: true },
];

const EMPLOYEE_NAV_ITEMS: NavItem[] = [
  { label: 'Beranda', to: '/employee/dashboard', icon: Home, availableInG1: true },
  { label: 'Absensi', to: '/employee/attendance', icon: Clock, availableInG1: true },
  { label: 'Izin', to: '/employee/leaves', icon: CalendarDays, availableInG1: true },
  { label: 'Profil', to: '/employee/profile', icon: User, availableInG1: true },
  { label: 'Gaji & slip', to: '/employee/payroll', icon: Wallet, availableInG1: true },
  { label: 'Pengaturan', to: '/employee/settings', icon: Settings, availableInG1: true },
];

const EMPLOYEE_BOTTOM_NAV = EMPLOYEE_NAV_ITEMS.slice(0, 4);

interface AppShellProps {
  role: UserRole;
  pageTitle: string;
  children: React.ReactNode;
}

export function AppShell({ role, pageTitle, children }: AppShellProps) {
  const location = useLocation();
  const navigate = useNavigate();
  const { context, signOut } = useAuth();
  const [drawerOpen, setDrawerOpen] = React.useState(false);

  const userName =
    context?.full_name ?? (role === 'admin' ? 'HR Admin' : 'Karyawan');
  const roleLabel = role === 'admin' ? 'HR Admin' : 'Karyawan';
  const navItems = role === 'admin' ? ADMIN_NAV_ITEMS : EMPLOYEE_NAV_ITEMS;

  React.useEffect(() => {
    setDrawerOpen(false);
  }, [location.pathname]);

  const handleLogout = async () => {
    await signOut();
    navigate('/login', { replace: true });
  };

  const groupedAdminNav = React.useMemo(() => {
    const groups: { name: string; items: NavItem[] }[] = [];
    for (const item of ADMIN_NAV_ITEMS) {
      const groupName = item.group ?? 'Menu';
      const existing = groups.find((g) => g.name === groupName);
      if (existing) {
        existing.items.push(item);
      } else {
        groups.push({ name: groupName, items: [item] });
      }
    }
    return groups;
  }, []);

  const renderSidebarContent = () => (
    <div className="flex h-full flex-col bg-sidebar text-sidebar-foreground">
      <div className="flex h-16 items-center justify-between border-b border-sidebar-border px-5">
        <Link
          to={role === 'admin' ? '/admin/dashboard' : '/employee/dashboard'}
          className="flex items-center gap-2.5 focus-visible:outline-2 focus-visible:outline-sidebar-ring rounded"
        >
          <UsersRound className="h-5 w-5 text-brand-sage" aria-hidden="true" />
          <span className="text-base font-bold tracking-tight text-white">
            PeopleInsight
          </span>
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
          <div className="space-y-5">
            {groupedAdminNav.map((group) => (
              <div key={group.name}>
                <p className="mb-1.5 px-3 text-[11px] font-medium uppercase tracking-wider text-sidebar-muted">
                  {group.name}
                </p>
                <ul className="space-y-0.5">
                  {group.items.map((item) => {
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
                          {!item.availableInG1 ? (
                            <span className="text-[10px] text-sidebar-muted">G2–G5</span>
                          ) : null}
                        </Link>
                      </li>
                    );
                  })}
                </ul>
              </div>
            ))}
          </div>
        ) : (
          <ul className="space-y-1">
            {navItems.map((item) => {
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
                    {!item.availableInG1 ? (
                      <span className="text-[10px] text-sidebar-muted">G2–G4</span>
                    ) : null}
                  </Link>
                </li>
              );
            })}
          </ul>
        )}
      </nav>

      <div className="border-t border-sidebar-border p-3 space-y-2">
        <div className="flex items-center gap-3 rounded-lg px-2 py-2">
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-sidebar-primary text-xs font-semibold text-white">
            {getInitials(userName)}
          </div>
          <div className="min-w-0 flex-1">
            <p className="truncate text-sm font-medium text-white">{userName}</p>
            <p className="text-xs text-sidebar-muted">{roleLabel}</p>
          </div>
        </div>
        <button
          type="button"
          onClick={handleLogout}
          className="flex w-full items-center justify-center gap-2 rounded-md border border-sidebar-border px-3 py-2 text-xs font-medium text-sidebar-foreground hover:bg-sidebar-accent"
        >
          <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
          <span>Keluar</span>
        </button>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen bg-background text-foreground">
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
        <header className="sticky top-0 z-20 flex h-14 md:h-16 items-center justify-between border-b border-border bg-card px-4 md:px-6 lg:px-8">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setDrawerOpen(true)}
              className="lg:hidden inline-flex h-11 w-11 items-center justify-center rounded-lg text-foreground hover:bg-secondary"
              aria-label="Buka menu navigasi"
            >
              <Menu className="h-5 w-5" aria-hidden="true" />
            </button>
            <div className="min-w-0">
              <p className="truncate text-sm font-semibold text-foreground">{pageTitle}</p>
              <p className="hidden sm:block truncate text-[11px] text-muted-foreground">
                Mode simulasi akademik · Zona waktu WITA
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2.5">
            <span className="hidden md:inline-flex items-center rounded-md border border-border bg-secondary px-2.5 py-1 text-xs font-medium text-foreground">
              {roleLabel}
            </span>
            <button
              type="button"
              onClick={handleLogout}
              className="inline-flex h-9 items-center gap-2 rounded-lg border border-border bg-card px-3 text-xs font-medium text-foreground hover:bg-secondary"
            >
              <span className="flex h-6 w-6 items-center justify-center rounded-full bg-primary text-[11px] font-semibold text-primary-foreground">
                {getInitials(userName)}
              </span>
              <span className="hidden sm:inline">Keluar</span>
            </button>
          </div>
        </header>

        <main
          className={cn(
            'mx-auto w-full max-w-[1440px] flex-1 px-4 py-5 md:px-6 md:py-6 xl:px-8 xl:py-7',
            role === 'employee' ? 'pb-24 lg:pb-8' : 'pb-8',
          )}
        >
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
                      'flex min-h-[56px] flex-col items-center justify-center gap-1 px-1 py-2 text-[11px] font-medium transition-colors',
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
