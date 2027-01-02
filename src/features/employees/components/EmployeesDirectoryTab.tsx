import * as React from 'react';
import { CalendarClock, KeyRound, Pencil, Plus, RotateCcw, Search, Tag, UserPlus, UsersRound } from 'lucide-react';
import { AdminPaginationFooter } from '@/components/common/AdminPaginationFooter';
import { StatusChip } from '@/components/common/StatusChip';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { EMPLOYMENT_LABEL } from '@/features/employees/components/employeeConstants';
import { formatDateID, getInitials } from '@/lib/format';
import { mapFriendlyError } from '@/lib/friendlyErrors';
import type { PaginationMeta } from '@/lib/pagination';
import type { EmployeeAccountStatus } from '@/services/accountLifecycleService';
import {
  getEmployeeAssignmentAsOf,
  type EmployeeAssignmentAsOfRow,
} from '@/services/employeeAssignmentService';
import type { Department, Employee } from '@/types/domain';

interface EmployeesDirectoryTabProps {
  employees: Employee[];
  departments: Department[];
  activeCompanyId?: string | null;
  searchParams?: URLSearchParams;
  onSearchParamsChange?: (next: URLSearchParams) => void;
  canCreateEmployee: boolean;
  canManageAccounts?: boolean;
  accountStatuses?: Record<string, EmployeeAccountStatus>;
  accountStatusesLoading?: boolean;
  pageMeta: PaginationMeta;
  loadingMore: boolean;
  onLoadMore: () => void;
  onOpenCreate: () => void;
  onSelectDetail: (emp: Employee) => void;
  onOpenEdit: (emp: Employee) => void;
  onManageAccount?: (emp: Employee) => void;
}

function parseEmployeeStatusParam(raw: string | null): 'all' | 'active' | 'inactive' {
  if (raw === 'active' || raw === 'inactive') return raw;
  return 'all';
}

function parseIsoDateParam(raw: string | null): string {
  if (!raw) return '';
  return /^\d{4}-\d{2}-\d{2}$/.test(raw) ? raw : '';
}

export function EmployeesDirectoryTab({
  employees,
  departments,
  activeCompanyId = null,
  searchParams,
  onSearchParamsChange,
  canCreateEmployee,
  canManageAccounts = false,
  accountStatuses = {},
  accountStatusesLoading = false,
  pageMeta,
  loadingMore,
  onLoadMore,
  onOpenCreate,
  onSelectDetail,
  onOpenEdit,
  onManageAccount,
}: EmployeesDirectoryTabProps) {
  const urlQ = searchParams?.get('q') ?? '';
  const urlDept = searchParams?.get('dept') || 'all';
  const urlStatus = parseEmployeeStatusParam(searchParams?.get('status') ?? null);
  const urlAsOf = parseIsoDateParam(searchParams?.get('as_of') ?? null);

  const [search, setSearchState] = React.useState(() => urlQ);
  const [departmentFilter, setDepartmentFilterState] = React.useState(() => urlDept);
  const [statusFilter, setStatusFilterState] = React.useState<string>(() => urlStatus);
  const [asOfDate, setAsOfDateState] = React.useState<string>(() => urlAsOf);
  const [asOfLoading, setAsOfLoading] = React.useState(false);
  const [asOfError, setAsOfError] = React.useState<string | null>(null);
  const [asOfRows, setAsOfRows] = React.useState<EmployeeAssignmentAsOfRow[] | null>(null);

  React.useEffect(() => {
    if (!searchParams) return;
    setSearchState(urlQ);
    setDepartmentFilterState(urlDept);
    setStatusFilterState(urlStatus);
    setAsOfDateState(urlAsOf);
  }, [searchParams, urlQ, urlDept, urlStatus, urlAsOf]);

  React.useEffect(() => {
    if (!asOfDate) {
      setAsOfRows(null);
      setAsOfError(null);
      setAsOfLoading(false);
      return;
    }
    let cancelled = false;
    setAsOfLoading(true);
    setAsOfError(null);
    void getEmployeeAssignmentAsOf(activeCompanyId, asOfDate)
      .then((rows) => {
        if (!cancelled) setAsOfRows(rows);
      })
      .catch((err) => {
        if (!cancelled) {
          setAsOfRows([]);
          setAsOfError(mapFriendlyError(err, 'Gagal memuat snapshot penugasan per tanggal.'));
        }
      })
      .finally(() => {
        if (!cancelled) setAsOfLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [asOfDate, activeCompanyId]);

  const updateUrlParams = React.useCallback(
    (patch: { q?: string; dept?: string; status?: string; as_of?: string }) => {
      if (!searchParams || !onSearchParamsChange) return;
      const next = new URLSearchParams(searchParams);
      if (patch.q !== undefined) {
        if (patch.q.trim()) next.set('q', patch.q);
        else next.delete('q');
      }
      if (patch.dept !== undefined) {
        if (patch.dept && patch.dept !== 'all') next.set('dept', patch.dept);
        else next.delete('dept');
      }
      if (patch.status !== undefined) {
        if (patch.status && patch.status !== 'all') next.set('status', patch.status);
        else next.delete('status');
      }
      if (patch.as_of !== undefined) {
        if (patch.as_of) next.set('as_of', patch.as_of);
        else next.delete('as_of');
      }
      onSearchParamsChange(next);
    },
    [searchParams, onSearchParamsChange],
  );

  const setSearch = (value: string) => {
    setSearchState(value);
    updateUrlParams({ q: value });
  };

  const setDepartmentFilter = (value: string) => {
    setDepartmentFilterState(value);
    updateUrlParams({ dept: value });
  };

  const setStatusFilter = (value: string) => {
    setStatusFilterState(value);
    updateUrlParams({ status: value });
  };

  const setAsOfDate = (value: string) => {
    setAsOfDateState(value);
    updateUrlParams({ as_of: value });
  };

  const asOfByEmployeeId = React.useMemo(() => {
    if (!asOfRows) return null;
    return new Map(asOfRows.map((row) => [row.employee_id, row]));
  }, [asOfRows]);

  const isSnapshotMode = Boolean(asOfDate);

  const filteredEmployees = React.useMemo(() => {
    const q = search.trim().toLowerCase();
    return employees.filter((emp) => {
      const snap = isSnapshotMode ? asOfByEmployeeId?.get(emp.id) : undefined;
      if (isSnapshotMode && asOfByEmployeeId && !snap) {
        return false;
      }
      const effectiveDeptId = snap ? snap.department_id : emp.department_id;
      const effectiveTitle = (snap?.job_title ?? emp.position).toLowerCase();
      const effectiveCostCenter = (snap?.cost_center_code ?? '').toLowerCase();
      const matchesQuery =
        !q ||
        emp.full_name.toLowerCase().includes(q) ||
        emp.employee_code.toLowerCase().includes(q) ||
        effectiveTitle.includes(q) ||
        effectiveCostCenter.includes(q);
      const matchesDept = departmentFilter === 'all' || effectiveDeptId === departmentFilter;
      const matchesStatus = statusFilter === 'all' || emp.status === statusFilter;
      return matchesQuery && matchesDept && matchesStatus;
    });
  }, [employees, search, departmentFilter, statusFilter, isSnapshotMode, asOfByEmployeeId]);

  const resetFilters = () => {
    setSearchState('');
    setDepartmentFilterState('all');
    setStatusFilterState('all');
    setAsOfDateState('');
    updateUrlParams({ q: '', dept: 'all', status: 'all', as_of: '' });
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-col gap-3 md:flex-row md:items-center">
        <div className="relative flex-1 max-w-sm">
          <Search
            className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground"
            aria-hidden="true"
          />
          <Input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Cari nama atau kode karyawan..."
            aria-label="Cari nama atau kode karyawan"
            className="pl-9"
          />
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            id="emp-dir-department-filter"
            name="employee_department_filter"
            aria-label="Filter departemen"
            value={departmentFilter}
            onChange={(e) => setDepartmentFilter(e.target.value)}
            className="min-h-[44px] md:min-h-[40px] rounded-lg border border-input bg-card pl-3 pr-9 text-base md:text-sm text-foreground"
          >
            <option value="all">Semua departemen</option>
            {departments.map((d) => (
              <option key={d.id} value={d.id}>
                {d.name}
              </option>
            ))}
          </select>

          <select
            id="emp-dir-status-filter"
            name="employee_status_filter"
            aria-label="Filter status"
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="min-h-[44px] md:min-h-[40px] rounded-lg border border-input bg-card pl-3 pr-9 text-base md:text-sm text-foreground"
          >
            <option value="all">Semua status</option>
            <option value="active">Aktif</option>
            <option value="inactive">Nonaktif</option>
          </select>

          <div className="inline-flex items-center gap-1.5">
            <label htmlFor="emp-dir-as-of-filter" className="sr-only">
              Per Tanggal (as_of)
            </label>
            <Input
              id="emp-dir-as-of-filter"
              type="date"
              aria-label="Per Tanggal (as_of)"
              title="Lihat snapshot penugasan, Cost Center, dan jabatan karyawan per tanggal tertentu"
              value={asOfDate}
              onChange={(e) => setAsOfDate(e.target.value)}
              className="min-h-[44px] md:min-h-[40px] w-40 text-[16px] md:text-sm"
            />
          </div>

          {search || departmentFilter !== 'all' || statusFilter !== 'all' || asOfDate ? (
            <Button variant="ghost" size="sm" onClick={resetFilters}>
              Reset
            </Button>
          ) : null}
        </div>
      </div>

      {isSnapshotMode ? (
        <div
          role="status"
          data-testid="employees-as-of-banner"
          className="flex flex-wrap items-center justify-between gap-2.5 rounded-lg border border-[var(--info-border)] bg-[var(--info-bg)] px-3.5 py-2.5 text-xs text-[var(--info-text)]"
        >
          <div className="flex items-center gap-2 min-w-0">
            <CalendarClock className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>
              <strong>Mode Snapshot per {formatDateID(asOfDate)}</strong>
              {asOfLoading
                ? ' — Memuat penugasan efektif…'
                : ` — Menampilkan ${filteredEmployees.length} karyawan dengan penugasan aktif pada tanggal ini.`}
            </span>
          </div>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => setAsOfDate('')}
            className="bg-card text-foreground"
          >
            <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
            Kembali ke Hari Ini
          </Button>
        </div>
      ) : null}

      {asOfError ? (
        <div
          role="alert"
          className="rounded-lg border border-[var(--danger-border)] bg-[var(--danger-bg)] px-3.5 py-2.5 text-xs text-[var(--danger-text)]"
        >
          {asOfError}
        </div>
      ) : null}

      <div className="rounded-[10px] border border-border bg-card overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[760px] text-left text-sm">
            <thead>
              <tr className="border-b border-border bg-secondary/50 text-xs font-medium text-muted-foreground">
                <th className="h-11 px-4">Kode</th>
                <th className="h-11 px-4">Karyawan</th>
                <th className="h-11 px-4">Departemen</th>
                {isSnapshotMode ? <th className="h-11 px-4">Cost Center</th> : null}
                <th className="h-11 px-4">Jabatan</th>
                <th className="h-11 px-4">Bergabung</th>
                <th className="h-11 px-4">Jenis</th>
                <th className="h-11 px-4">Status</th>
                <th className="h-11 px-4">Status Akun</th>
                <th className="h-11 px-4 text-right whitespace-nowrap">Aksi</th>
              </tr>
            </thead>
            <tbody className={filteredEmployees.length > 0 ? 'divide-y divide-border' : undefined}>
              {filteredEmployees.length === 0 ? (
                <tr className="border-0">
                  <td colSpan={isSnapshotMode ? 10 : 9} className="px-4 py-10 text-center">
                    <div className="mx-auto max-w-md space-y-2.5">
                      <div className="mx-auto flex h-10 w-10 items-center justify-center rounded-full bg-accent text-primary">
                        <UsersRound className="h-5 w-5" aria-hidden="true" />
                      </div>
                      <p className="text-sm font-medium text-foreground">
                        {employees.length === 0
                          ? 'Belum ada data karyawan.'
                          : 'Tidak ada karyawan yang sesuai filter.'}
                      </p>
                      <p className="text-xs text-muted-foreground">
                        {employees.length === 0
                          ? 'Mulai dengan menambahkan data karyawan pertama dan menautkannya ke akun pengguna.'
                          : 'Coba sesuaikan kata kunci pencarian atau reset filter departemen & status.'}
                      </p>
                      <div className="flex justify-center gap-2 pt-1">
                        {employees.length === 0 && canCreateEmployee ? (
                          <Button size="sm" onClick={onOpenCreate}>
                            <Plus className="h-4 w-4" aria-hidden="true" />
                            Tambah karyawan
                          </Button>
                        ) : search || departmentFilter !== 'all' || statusFilter !== 'all' ? (
                          <Button variant="outline" size="sm" onClick={resetFilters}>
                            Reset filter
                          </Button>
                        ) : null}
                      </div>
                    </div>
                  </td>
                </tr>
              ) : (
                filteredEmployees.map((emp) => {
                  const snap = isSnapshotMode ? asOfByEmployeeId?.get(emp.id) : undefined;
                  const acct = emp.profile_id ? accountStatuses[emp.profile_id] : undefined;
                  const hasAccount = Boolean(emp.profile_id);
                  const isSuspended = Boolean(acct?.is_suspended);
                  const isAdminAccount =
                    acct?.role === 'company_admin' ||
                    acct?.role === 'group_admin' ||
                    acct?.role === 'global_super_admin';

                  return (
                    <tr key={emp.id} className="hover:bg-secondary/40">
                      <td className="px-4 py-3 font-medium tabular-nums">{emp.employee_code}</td>
                      <td className="px-4 py-3">
                        <div className="flex items-center gap-2.5">
                          <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-accent text-xs font-semibold text-foreground">
                            {getInitials(emp.full_name)}
                          </span>
                          <span className="font-medium text-foreground">{emp.full_name}</span>
                        </div>
                      </td>
                      <td className="px-4 py-3 text-muted-foreground">
                        {snap?.department_name ?? emp.department?.name ?? '—'}
                      </td>
                      {isSnapshotMode ? (
                        <td className="px-4 py-3">
                          <span className="inline-flex items-center gap-1 rounded-md border border-border bg-secondary/50 px-2 py-0.5 font-mono text-xs font-medium text-foreground">
                            <Tag className="h-3 w-3 text-primary" aria-hidden="true" />
                            {snap?.cost_center_code ?? 'GEN-000'}
                          </span>
                        </td>
                      ) : null}
                      <td className="px-4 py-3">{snap?.job_title ?? emp.position}</td>
                      <td className="px-4 py-3 tabular-nums text-muted-foreground">
                        {formatDateID(emp.hire_date)}
                      </td>
                      <td className="px-4 py-3 text-muted-foreground">
                        {EMPLOYMENT_LABEL[emp.employment_type]}
                      </td>
                      <td className="px-4 py-3">
                        <StatusChip
                          label={emp.status === 'active' ? 'Aktif' : 'Nonaktif'}
                          tone={emp.status === 'active' ? 'success' : 'neutral'}
                          variant={emp.status === 'active' ? 'subtle' : 'badge'}
                        />
                      </td>
                      <td className="px-4 py-3">
                        <div className="flex flex-wrap items-center gap-1">
                          {!hasAccount ? (
                            <StatusChip label="Belum Ada Akun" tone="neutral" variant="badge" />
                          ) : accountStatusesLoading && !acct ? (
                            <span
                              data-testid="account-status-loading-pill"
                              aria-busy="true"
                              className="inline-flex items-center gap-1.5 rounded-full border border-border bg-secondary/60 px-2 py-0.5 text-[11px] font-medium text-muted-foreground"
                            >
                              <span
                                className="h-1.5 w-1.5 rounded-full bg-primary/60 animate-pulse"
                                aria-hidden="true"
                              />
                              Memuat…
                            </span>
                          ) : isSuspended ? (
                            <StatusChip label="Ditangguhkan" tone="danger" variant="badge" />
                          ) : (
                            <StatusChip label="Aktif" tone="success" variant="subtle" />
                          )}
                          {hasAccount && isAdminAccount ? (
                            <StatusChip label="Admin" tone="info" variant="badge" />
                          ) : null}
                        </div>
                      </td>
                      <td className="px-4 py-3 text-right whitespace-nowrap">
                        <div className="inline-flex items-center justify-end gap-1.5">
                          {canManageAccounts && onManageAccount ? (
                            !hasAccount && emp.status === 'active' ? (
                              <Button
                                variant="outline"
                                size="sm"
                                onClick={() => onManageAccount(emp)}
                              >
                                <UserPlus className="h-3.5 w-3.5" aria-hidden="true" />
                                Buat Akun
                              </Button>
                            ) : hasAccount ? (
                              <Button
                                variant="outline"
                                size="sm"
                                onClick={() => onManageAccount(emp)}
                              >
                                <KeyRound className="h-3.5 w-3.5" aria-hidden="true" />
                                Kelola Akun
                              </Button>
                            ) : null
                          ) : null}
                          <Button
                            variant="outline"
                            size="sm"
                            onClick={() => onSelectDetail(emp)}
                          >
                            Detail
                          </Button>
                          <Button
                            variant="ghost"
                            size="sm"
                            aria-label={`Edit ${emp.full_name}`}
                            onClick={() => onOpenEdit(emp)}
                          >
                            <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                          </Button>
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>
      <AdminPaginationFooter
        loadedCount={employees.length}
        totalCount={pageMeta.totalCount}
        hasMore={pageMeta.hasMore}
        loadingMore={loadingMore}
        onLoadMore={onLoadMore}
        itemLabel="karyawan"
        pageSize={pageMeta.pageSize}
      />
    </div>
  );
}
