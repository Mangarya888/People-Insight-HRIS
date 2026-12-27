import type * as React from 'react';
import {
  BookOpenCheck,
  Building2,
  CalendarClock,
  CalendarDays,
  ChartNoAxesCombined,
  ClipboardCheck,
  Clock,
  Database,
  FileCheck2,
  FolderLock,
  GitBranch,
  Globe,
  Home,
  Hourglass,
  LayoutDashboard,
  Network,
  Settings,
  ShieldCheck,
  User,
  UsersRound,
  Wallet,
  Webhook,
} from 'lucide-react';
import type { PermissionScopeQuery } from '@/features/rbac/usePermission';

export interface NavItem {
  label: string;
  labelSuffix?: string;
  keywords?: string;
  to: string;
  icon: React.ComponentType<{ className?: string }>;
  group?: string;
  requiredPermissions?: string[];
  requiredScope?: PermissionScopeQuery;
}

export const SIDEBAR_COLLAPSE_STORAGE_KEY = 'pi_sidebar_collapsed';

export const ADMIN_GROUP_ORDER = [
  'Utama',
  'Karyawan & Organisasi',
  'Operasional & Penggajian',
  'Sistem & Pengaturan',
] as const;

export const COLLAPSIBLE_ADMIN_GROUPS = new Set<string>(['Sistem & Pengaturan']);

export const ADMIN_NAV_ITEMS: NavItem[] = [
  // 1. Utama
  {
    label: 'Ringkasan SDM',
    keywords: 'beranda home dashboard ikhtisar ringkasan',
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
    keywords: 'analitik laporan grafik chart kpi report export workforce',
    to: '/admin/analytics',
    icon: ChartNoAxesCombined,
    group: 'Utama',
    requiredPermissions: ['reports.view'],
    requiredScope: 'company',
  },
  {
    label: 'Dashboard Grup',
    keywords: 'grup holding konsolidasi multi-company group',
    to: '/admin/group-dashboard',
    icon: Globe,
    group: 'Utama',
    requiredPermissions: ['reports.view', 'organization.view', 'payroll.approve', 'access_control.view'],
  },

  // 2. Karyawan & Organisasi
  {
    label: 'Karyawan',
    keywords: 'karyawan pegawai staf employee directory onboarding offboarding',
    to: '/admin/employees',
    icon: UsersRound,
    group: 'Karyawan & Organisasi',
    requiredPermissions: ['employee.view', 'employee.create', 'employee.update', 'employee.manage'],
  },
  {
    label: 'Dokumen',
    keywords: 'dokumen berkas ktp cv verifikasi document',
    to: '/admin/documents',
    icon: FolderLock,
    group: 'Karyawan & Organisasi',
    requiredPermissions: ['employee.manage'],
  },
  {
    label: 'Struktur Organisasi',
    keywords: 'struktur bagan departemen divisi cabang jabatan grade org chart',
    to: '/admin/organization',
    icon: Network,
    group: 'Karyawan & Organisasi',
    requiredPermissions: ['organization.view', 'organization.manage'],
  },
  {
    label: 'Perusahaan',
    keywords: 'perusahaan entitas company grup cabang',
    to: '/admin/companies',
    icon: Building2,
    group: 'Karyawan & Organisasi',
    requiredPermissions: ['organization.view', 'organization.manage', 'access_control.manage'],
  },

  // 3. Operasional & Penggajian
  {
    label: 'Absensi',
    keywords: 'absen absensi hadir kehadiran check-in check-out clock attendance',
    to: '/admin/attendance',
    icon: Clock,
    group: 'Operasional & Penggajian',
    requiredPermissions: ['attendance.view', 'attendance.manage'],
  },
  {
    label: 'Koreksi Absensi',
    keywords: 'koreksi perbaikan lupa absen correction',
    to: '/admin/attendance-corrections',
    icon: FileCheck2,
    group: 'Operasional & Penggajian',
    requiredPermissions: ['attendance.manage', 'attendance.approve'],
  },
  {
    label: 'Shift & Jadwal',
    keywords: 'shift jadwal rotasi kalender schedule',
    to: '/admin/workforce-scheduling',
    icon: CalendarClock,
    group: 'Operasional & Penggajian',
    requiredPermissions: ['attendance.manage'],
  },
  {
    label: 'Izin & Cuti',
    keywords: 'cuti izin sakit tahunan leave',
    to: '/admin/leaves',
    icon: CalendarDays,
    group: 'Operasional & Penggajian',
    requiredPermissions: ['leave.view', 'leave.approve', 'leave.manage'],
  },
  {
    label: 'Kebijakan Cuti',
    keywords: 'kebijakan saldo kuota akrual leave policy',
    to: '/admin/leave-management',
    icon: BookOpenCheck,
    group: 'Operasional & Penggajian',
    requiredPermissions: ['leave.manage'],
  },
  {
    label: 'Lembur',
    keywords: 'lembur overtime jam tambahan',
    to: '/admin/overtime',
    icon: Hourglass,
    group: 'Operasional & Penggajian',
    requiredPermissions: ['overtime.view', 'overtime.approve'],
  },
  {
    label: 'Payroll',
    labelSuffix: ' & Pajak',
    keywords: 'gaji slip pajak pph bpjs thr salary payslip bank batch',
    to: '/admin/payroll',
    icon: Wallet,
    group: 'Operasional & Penggajian',
    requiredPermissions: ['payroll.view', 'payroll.manage', 'payroll.approve'],
  },

  // 4. Sistem & Pengaturan
  {
    label: 'Alur Persetujuan',
    keywords: 'alur persetujuan workflow approval sla',
    to: '/admin/approval-workflows',
    icon: GitBranch,
    group: 'Sistem & Pengaturan',
    requiredPermissions: ['access_control.view', 'access_control.manage', 'organization.manage'],
  },
  {
    label: 'Monitoring Persetujuan',
    keywords: 'monitoring antrean persetujuan approval sla eskalasi',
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
    requiredScope: 'company',
  },
  {
    label: 'Hak Akses',
    keywords: 'hak akses rbac role peran izin delegasi permission',
    to: '/admin/access-control',
    icon: ShieldCheck,
    group: 'Sistem & Pengaturan',
    requiredPermissions: ['access_control.view', 'access_control.manage'],
  },
  {
    label: 'Integrasi & Reliabilitas',
    keywords: 'integrasi webhook api key outbox audit reliabilitas',
    to: '/admin/integrations',
    icon: Webhook,
    group: 'Sistem & Pengaturan',
    requiredPermissions: ['access_control.manage', 'organization.manage'],
  },
  {
    label: 'Manajemen Data',
    keywords: 'data csv impor import etl ekspor export laporan',
    to: '/admin/data',
    icon: Database,
    group: 'Sistem & Pengaturan',
    requiredPermissions: ['reports.export', 'employee.create', 'attendance.manage'],
  },
  {
    label: 'Pengaturan Kantor',
    keywords: 'pengaturan kantor lokasi gps geofence radius jam kerja settings',
    to: '/admin/settings',
    icon: Settings,
    group: 'Sistem & Pengaturan',
    requiredPermissions: ['attendance.manage', 'access_control.manage'],
  },
];

export const EMPLOYEE_NAV_ITEMS: NavItem[] = [
  {
    label: 'Beranda',
    keywords: 'home dashboard ringkasan',
    to: '/employee/dashboard',
    icon: Home,
    group: 'Layanan Mandiri',
  },
  {
    label: 'Persetujuan Tim',
    keywords: 'persetujuan approval delegasi inbox tim',
    to: '/employee/approvals',
    icon: ClipboardCheck,
    group: 'Layanan Mandiri',
  },
  {
    label: 'Absensi',
    keywords: 'absen hadir check-in check-out clock',
    to: '/employee/attendance',
    icon: Clock,
    group: 'Layanan Mandiri',
  },
  {
    label: 'Koreksi Absensi',
    keywords: 'koreksi lupa absen correction',
    to: '/employee/attendance-corrections',
    icon: FileCheck2,
    group: 'Layanan Mandiri',
  },
  {
    label: 'Lembur',
    keywords: 'lembur overtime',
    to: '/employee/overtime',
    icon: Hourglass,
    group: 'Layanan Mandiri',
  },
  {
    label: 'Izin & Cuti',
    keywords: 'cuti izin sakit leave',
    to: '/employee/leaves',
    icon: CalendarDays,
    group: 'Layanan Mandiri',
  },
  {
    label: 'Profil',
    keywords: 'profil biodata dokumen ktp cv',
    to: '/employee/profile',
    icon: User,
    group: 'Layanan Mandiri',
  },
  {
    label: 'Gaji & Slip',
    keywords: 'gaji slip payslip payroll pajak pdf',
    to: '/employee/payroll',
    icon: Wallet,
    group: 'Layanan Mandiri',
  },
  {
    label: 'Pengaturan',
    keywords: 'pengaturan akun password settings',
    to: '/employee/settings',
    icon: Settings,
    group: 'Layanan Mandiri',
  },
];

export const EMPLOYEE_BOTTOM_NAV = [
  EMPLOYEE_NAV_ITEMS[0],
  EMPLOYEE_NAV_ITEMS[2],
  EMPLOYEE_NAV_ITEMS[5],
  EMPLOYEE_NAV_ITEMS[6],
];

export function formatPendingBadgeCount(count?: number): string | null {
  if (!count || count <= 0) return null;
  return count > 99 ? '99+' : String(count);
}

export function getFullNavItemLabel(item: NavItem): string {
  return `${item.label}${item.labelSuffix ?? ''}`;
}
