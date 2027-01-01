import * as React from 'react';
import { useSearchParams } from 'react-router-dom';
import { CalendarPlus, Copy, History } from 'lucide-react';
import { AppShell } from '@/app/layouts/AppShell';
import { PageHeader } from '@/components/common/PageHeader';
import { Button } from '@/components/ui/button';
import { Modal } from '@/components/ui/modal';
import { useAuth } from '@/features/auth/useAuth';
import { listDepartments } from '@/features/employees/employeeService';
import { AdminShiftsPage } from '@/features/workforce/AdminShiftsPage';
import * as companyHolidayService from '@/features/workforce/companyHolidayService';
import { BulkShiftAssignModal } from '@/features/workforce/components/BulkShiftAssignModal';
import { CompanyHolidaysTab } from '@/features/workforce/components/CompanyHolidaysTab';
import { CopyScheduleModal } from '@/features/workforce/components/CopyScheduleModal';
import {
  getMondayOfIsoWeek,
  shiftIsoDateDays,
} from '@/features/workforce/components/rosterMatrixHelpers';
import { ScheduleCalendar } from '@/features/workforce/ScheduleCalendar';
import { ShiftTemplateManager } from '@/features/workforce/ShiftTemplateManager';
import {
  listAllActiveEmployeesForScheduling,
  listEmployeeSchedules,
  listScheduleChangeLogs,
  listShiftTemplates,
  listShifts,
  listWorkforcePolicies,
} from '@/features/workforce/workforceService';
import { formatDateID } from '@/lib/format';
import { getTodayInTimezoneISO } from '@/lib/geo';
import type {
  CompanyHoliday,
  Department,
  Employee,
  EmployeeSchedule,
  ScheduleChangeLog,
  Shift,
  ShiftTemplate,
  WorkforcePolicy,
} from '@/types/domain';

type SchedulingTab = 'calendar' | 'shifts' | 'templates' | 'holidays';

function parseSchedulingTabParam(raw: string | null): SchedulingTab | null {
  if (raw === 'calendar' || raw === 'shifts' || raw === 'templates' || raw === 'holidays') {
    return raw;
  }
  return null;
}

function getDateWindow(anchor: string, mode: 'week' | 'month'): { startDate: string; endDate: string } {
  const base = new Date(`${anchor}T00:00:00Z`);
  if (Number.isNaN(base.getTime())) return { startDate: anchor, endDate: anchor };
  if (mode === 'week') {
    const mondayIso = getMondayOfIsoWeek(anchor);
    // Include Sunday before Monday so standby replacement fatigue check sees yesterday's night shift on Monday
    return {
      startDate: shiftIsoDateDays(mondayIso, -1),
      endDate: shiftIsoDateDays(mondayIso, 6),
    };
  }
  const y = base.getUTCFullYear();
  const m = base.getUTCMonth();
  const first = new Date(Date.UTC(y, m, 1));
  const last = new Date(Date.UTC(y, m + 1, 0));
  return {
    startDate: shiftIsoDateDays(first.toISOString().slice(0, 10), -1),
    endDate: last.toISOString().slice(0, 10),
  };
}

export function AdminSchedulingPage() {
  const { activeCompanyId, companies } = useAuth();
  const [searchParams, setSearchParams] = useSearchParams();
  const activeCompany = (companies ?? []).find((c) => c.id === activeCompanyId) ?? null;
  const activeTimezone = activeCompany?.timezone ?? 'Asia/Makassar';
  const todayLocalISO = getTodayInTimezoneISO(activeTimezone);

  const urlTabParam = parseSchedulingTabParam(searchParams.get('tab'));
  const [tab, setTab] = React.useState<SchedulingTab>(() => urlTabParam ?? 'calendar');

  React.useEffect(() => {
    if (urlTabParam) {
      setTab(urlTabParam);
    }
  }, [urlTabParam]);

  const handleTabChange = (next: SchedulingTab) => {
    setTab(next);
    const nextParams = new URLSearchParams(searchParams);
    if (next === 'calendar') {
      nextParams.delete('tab');
    } else {
      nextParams.set('tab', next);
    }
    setSearchParams(nextParams, { replace: true });
  };
  const [viewMode, setViewMode] = React.useState<'week' | 'month'>('week');
  const [anchorDate, setAnchorDate] = React.useState(todayLocalISO);
  const [deptFilter, setDeptFilter] = React.useState('');
  const [bulkModalOpen, setBulkModalOpen] = React.useState(false);
  const [copyModalOpen, setCopyModalOpen] = React.useState(false);
  const [historyDrawerOpen, setHistoryDrawerOpen] = React.useState(false);
  const [loading, setLoading] = React.useState(true);
  const [errorMsg, setErrorMsg] = React.useState<string | null>(null);

  const [policies, setPolicies] = React.useState<WorkforcePolicy[]>([]);
  const [shifts, setShifts] = React.useState<Shift[]>([]);
  const [templates, setTemplates] = React.useState<ShiftTemplate[]>([]);
  const [schedules, setSchedules] = React.useState<EmployeeSchedule[]>([]);
  const [logs, setLogs] = React.useState<ScheduleChangeLog[]>([]);
  const [employees, setEmployees] = React.useState<Employee[]>([]);
  const [departments, setDepartments] = React.useState<Department[]>([]);
  const [holidays, setHolidays] = React.useState<CompanyHoliday[]>([]);

  React.useEffect(() => {
    setAnchorDate(getTodayInTimezoneISO(activeTimezone));
    setDeptFilter('');
  }, [activeCompanyId, activeTimezone]);

  const loadAll = React.useCallback(async () => {
    setLoading(true);
    setErrorMsg(null);
    const { startDate, endDate } = getDateWindow(anchorDate, viewMode);
    const loadHolidaysSafe = async (): Promise<CompanyHoliday[]> => {
      try {
        return await companyHolidayService.listCompanyHolidays();
      } catch {
        return [];
      }
    };
    try {
      const [pols, shs, tpls, scheds, chLogs, emps, depts, hols] = await Promise.all([
        listWorkforcePolicies(),
        listShifts(),
        listShiftTemplates(),
        listEmployeeSchedules({
          startDate,
          endDate,
          departmentId: deptFilter || null,
        }),
        listScheduleChangeLogs(),
        listAllActiveEmployeesForScheduling(activeCompanyId),
        listDepartments(),
        loadHolidaysSafe(),
      ]);
      setPolicies(pols);
      setShifts(shs);
      setTemplates(tpls);
      setSchedules(scheds);
      setLogs(chLogs);
      setEmployees(emps);
      setDepartments(depts);
      setHolidays(hols);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal memuat data penjadwalan.');
    } finally {
      setLoading(false);
    }
  }, [activeCompanyId, anchorDate, viewMode, deptFilter]);

  React.useEffect(() => {
    void loadAll();
  }, [loadAll]);

  return (
    <AppShell role="admin" pageTitle="Shift & Jadwal">
      <div className="space-y-6">
        <PageHeader
          title="Shift & Jadwal"
          description="Atur kebijakan jam kerja, shift reguler/malam/fleksibel, template rotasi, dan kalender jadwal karyawan."
          action={
            <div className="flex flex-wrap items-center gap-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setHistoryDrawerOpen(true)}
              >
                <History className="mr-1.5 h-4 w-4" aria-hidden="true" />
                Riwayat ({loading && logs.length === 0 ? '…' : logs.length})
              </Button>
              <Button type="button" variant="outline" size="sm" onClick={() => setCopyModalOpen(true)}>
                <Copy className="mr-1.5 h-4 w-4" aria-hidden="true" />
                Salin Jadwal
              </Button>
              <Button type="button" size="sm" onClick={() => setBulkModalOpen(true)}>
                <CalendarPlus className="mr-1.5 h-4 w-4" aria-hidden="true" />
                Atur Shift Massal
              </Button>
            </div>
          }
        />

        {errorMsg ? (
          <div
            role="alert"
            className="rounded-lg border border-[var(--danger-border)] bg-[var(--danger-bg)] px-4 py-3 text-sm text-[var(--danger-text)]"
          >
            {errorMsg}
          </div>
        ) : null}

        <div className="flex flex-wrap gap-2 border-b border-border" role="tablist">
          {(
            [
              { id: 'calendar', label: 'Kalender Jadwal' },
              { id: 'shifts', label: 'Shift & Kebijakan' },
              { id: 'templates', label: 'Template Rotasi' },
              {
                id: 'holidays',
                label: `Hari Libur Perusahaan (${loading && holidays.length === 0 ? '…' : holidays.filter((h) => h.is_active).length})`,
              },
            ] as const
          ).map((item) => (
            <button
              key={item.id}
              type="button"
              role="tab"
              aria-selected={tab === item.id}
              onClick={() => handleTabChange(item.id)}
              className={`border-b-2 px-3 py-2 text-xs font-medium sm:text-sm ${
                tab === item.id
                  ? 'border-primary text-primary'
                  : 'border-transparent text-muted-foreground hover:text-foreground'
              }`}
            >
              {item.label}
            </button>
          ))}
        </div>

        {tab === 'calendar' ? (
          <ScheduleCalendar
            schedules={schedules}
            employees={employees}
            departments={departments}
            holidays={holidays}
            departmentFilter={deptFilter}
            onDepartmentFilterChange={setDeptFilter}
            shifts={shifts}
            viewMode={viewMode}
            anchorDate={anchorDate}
            onViewModeChange={setViewMode}
            onAnchorDateChange={setAnchorDate}
            loading={loading}
            onRefresh={loadAll}
          />
        ) : tab === 'shifts' ? (
          <AdminShiftsPage
            shifts={shifts}
            policies={policies}
            timeZone={activeTimezone}
            loading={loading}
            onRefresh={loadAll}
          />
        ) : tab === 'templates' ? (
          <ShiftTemplateManager
            templates={templates}
            shifts={shifts}
            employees={employees}
            departments={departments}
            loading={loading}
            onRefresh={loadAll}
          />
        ) : (
          <CompanyHolidaysTab
            holidays={holidays}
            defaultYear={Number(todayLocalISO.slice(0, 4)) || new Date().getFullYear()}
            loading={loading}
            onRefresh={loadAll}
          />
        )}

        <Modal
          open={historyDrawerOpen}
          onClose={() => setHistoryDrawerOpen(false)}
          variant="drawer"
          size="xl"
          title={`Riwayat Perubahan Jadwal (${logs.length})`}
          subtitle="Log audit perubahan shift dan rotasi karyawan."
          closeButtonLabel="Tutup riwayat perubahan jadwal"
        >
          <div className="overflow-x-auto rounded-xl border border-border bg-card">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-border bg-secondary/40 text-xs font-medium text-muted-foreground">
                <tr>
                  <th className="px-4 py-3">Waktu Ubah</th>
                  <th className="px-4 py-3">Karyawan</th>
                  <th className="px-4 py-3">Tanggal Jadwal</th>
                  <th className="px-4 py-3">Perubahan Shift</th>
                  <th className="px-4 py-3">Versi</th>
                  <th className="px-4 py-3">Alasan</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {logs.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="px-4 py-8 text-center text-muted-foreground">
                      Belum ada riwayat perubahan jadwal.
                    </td>
                  </tr>
                ) : (
                  logs.map((log) => (
                    <tr key={log.id} className="hover:bg-secondary/20">
                      <td className="px-4 py-3 text-xs text-muted-foreground">
                        {formatDateID(log.created_at)}
                      </td>
                      <td className="px-4 py-3 font-medium text-foreground">
                        {log.employee?.full_name ?? log.employee_id}
                      </td>
                      <td className="px-4 py-3 text-muted-foreground">
                        {formatDateID(log.work_date)}
                      </td>
                      <td className="px-4 py-3 text-xs text-foreground">
                        {log.old_shift ? log.old_shift.code : log.old_is_day_off ? 'Libur' : 'Baru'}{' '}
                        → {log.new_is_day_off ? 'Libur' : (log.new_shift?.code ?? 'Shift')}
                      </td>
                      <td className="px-4 py-3 text-xs text-muted-foreground">v{log.version}</td>
                      <td className="px-4 py-3 text-muted-foreground">{log.reason ?? '—'}</td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </Modal>

        <BulkShiftAssignModal
          open={bulkModalOpen}
          onClose={() => setBulkModalOpen(false)}
          companyId={activeCompanyId}
          defaultStartDate={anchorDate}
          employees={employees}
          departments={departments}
          shifts={shifts}
          onApplied={loadAll}
        />

        <CopyScheduleModal
          open={copyModalOpen}
          onClose={() => setCopyModalOpen(false)}
          companyId={activeCompanyId}
          todayIso={todayLocalISO}
          employees={employees}
          departments={departments}
          onApplied={loadAll}
        />
      </div>
    </AppShell>
  );
}
