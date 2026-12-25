import * as React from 'react';
import { AppShell } from '@/app/layouts/AppShell';
import { PageHeader } from '@/components/common/PageHeader';
import { useAuth } from '@/features/auth/useAuth';
import { listDepartments, listEmployees } from '@/features/employees/employeeService';
import { AdminShiftsPage } from '@/features/workforce/AdminShiftsPage';
import { ScheduleCalendar } from '@/features/workforce/ScheduleCalendar';
import { ShiftTemplateManager } from '@/features/workforce/ShiftTemplateManager';
import {
  listEmployeeSchedules,
  listScheduleChangeLogs,
  listShiftTemplates,
  listShifts,
  listWorkforcePolicies,
} from '@/features/workforce/workforceService';
import { formatDateID } from '@/lib/format';
import { getTodayWitaISO } from '@/lib/geo';
import type {
  Department,
  Employee,
  EmployeeSchedule,
  ScheduleChangeLog,
  Shift,
  ShiftTemplate,
  WorkforcePolicy,
} from '@/types/domain';

type SchedulingTab = 'calendar' | 'shifts' | 'templates' | 'history';

function getDateWindow(anchor: string, mode: 'week' | 'month'): { startDate: string; endDate: string } {
  const base = new Date(`${anchor}T00:00:00Z`);
  if (Number.isNaN(base.getTime())) return { startDate: anchor, endDate: anchor };
  if (mode === 'week') {
    const end = new Date(base.getTime() + 6 * 86_400_000);
    return { startDate: anchor, endDate: end.toISOString().slice(0, 10) };
  }
  const y = base.getUTCFullYear();
  const m = base.getUTCMonth();
  const first = new Date(Date.UTC(y, m, 1));
  const last = new Date(Date.UTC(y, m + 1, 0));
  return { startDate: first.toISOString().slice(0, 10), endDate: last.toISOString().slice(0, 10) };
}

export function AdminSchedulingPage() {
  const { activeCompanyId } = useAuth();
  const [tab, setTab] = React.useState<SchedulingTab>('calendar');
  const [viewMode, setViewMode] = React.useState<'week' | 'month'>('week');
  const [anchorDate, setAnchorDate] = React.useState(getTodayWitaISO());
  const [loading, setLoading] = React.useState(true);
  const [errorMsg, setErrorMsg] = React.useState<string | null>(null);

  const [policies, setPolicies] = React.useState<WorkforcePolicy[]>([]);
  const [shifts, setShifts] = React.useState<Shift[]>([]);
  const [templates, setTemplates] = React.useState<ShiftTemplate[]>([]);
  const [schedules, setSchedules] = React.useState<EmployeeSchedule[]>([]);
  const [logs, setLogs] = React.useState<ScheduleChangeLog[]>([]);
  const [employees, setEmployees] = React.useState<Employee[]>([]);
  const [departments, setDepartments] = React.useState<Department[]>([]);

  const loadAll = React.useCallback(async () => {
    setLoading(true);
    setErrorMsg(null);
    const { startDate, endDate } = getDateWindow(anchorDate, viewMode);
    try {
      const [pols, shs, tpls, scheds, chLogs, emps, depts] = await Promise.all([
        listWorkforcePolicies(),
        listShifts(),
        listShiftTemplates(),
        listEmployeeSchedules({ startDate, endDate }),
        listScheduleChangeLogs(),
        listEmployees(activeCompanyId),
        listDepartments(),
      ]);
      setPolicies(pols);
      setShifts(shs);
      setTemplates(tpls);
      setSchedules(scheds);
      setLogs(chLogs);
      setEmployees(emps);
      setDepartments(depts);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal memuat data penjadwalan.');
    } finally {
      setLoading(false);
    }
  }, [activeCompanyId, anchorDate, viewMode]);

  React.useEffect(() => {
    void loadAll();
  }, [loadAll]);

  return (
    <AppShell role="admin" pageTitle="Penjadwalan & Shift">
      <div className="space-y-6">
        <PageHeader
          title="Manajemen Shift & Penjadwalan Kerja"
          description="Atur kebijakan jam kerja, shift reguler/malam/fleksibel, template rotasi, dan kalender jadwal karyawan."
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
              { id: 'history', label: `Riwayat Perubahan (${logs.length})` },
            ] as const
          ).map((item) => (
            <button
              key={item.id}
              type="button"
              role="tab"
              aria-selected={tab === item.id}
              onClick={() => setTab(item.id)}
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
          <div className="overflow-x-auto rounded-xl border border-border bg-card">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-border bg-secondary/40 text-xs uppercase text-muted-foreground">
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
        )}
      </div>
    </AppShell>
  );
}
