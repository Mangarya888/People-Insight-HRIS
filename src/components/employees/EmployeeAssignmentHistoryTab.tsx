import * as React from 'react';
import { Building2, CalendarRange, MapPin, Plus, Tag, Wallet } from 'lucide-react';
import { StatusChip } from '@/components/common/StatusChip';
import { RecordAssignmentModal } from '@/components/employees/RecordAssignmentModal';
import { Button } from '@/components/ui/button';
import { formatCurrency, formatDateID } from '@/lib/format';
import { mapFriendlyError } from '@/lib/friendlyErrors';
import {
  getEmployeeAssignmentHistory,
  listCompanyOfficeLocations,
  type EmployeeAssignmentHistoryItem,
  type OfficeLocationOption,
} from '@/services/employeeAssignmentService';
import type { Department, Employee } from '@/types/domain';

interface EmployeeAssignmentHistoryTabProps {
  employee: Employee;
  activeCompanyId?: string | null;
  activeCurrency: string;
  departments: Department[];
  canRecordAssignment: boolean;
  onAssignmentRecorded?: (message: string) => Promise<void> | void;
}

const EMP_STATUS_LABEL: Record<string, string> = {
  permanent: 'Tetap',
  contract: 'Kontrak',
  intern: 'Magang',
  probation: 'Masa Percobaan',
  active: 'Aktif',
  inactive: 'Nonaktif',
};

export function EmployeeAssignmentHistoryTab({
  employee,
  activeCompanyId = null,
  activeCurrency,
  departments,
  canRecordAssignment,
  onAssignmentRecorded,
}: EmployeeAssignmentHistoryTabProps) {
  const [loading, setLoading] = React.useState(true);
  const [errorMsg, setErrorMsg] = React.useState<string | null>(null);
  const [history, setHistory] = React.useState<EmployeeAssignmentHistoryItem[]>([]);
  const [officeLocations, setOfficeLocations] = React.useState<OfficeLocationOption[]>([]);
  const [modalOpen, setModalOpen] = React.useState(false);

  const loadHistory = React.useCallback(async () => {
    setLoading(true);
    setErrorMsg(null);
    try {
      const [rows, offices] = await Promise.all([
        getEmployeeAssignmentHistory(employee.id),
        listCompanyOfficeLocations(activeCompanyId ?? employee.company_id).catch(
          () => [] as OfficeLocationOption[],
        ),
      ]);
      setHistory(rows);
      setOfficeLocations(offices);
    } catch (err) {
      setErrorMsg(mapFriendlyError(err, 'Gagal memuat riwayat penugasan karyawan.'));
    } finally {
      setLoading(false);
    }
  }, [employee.id, employee.company_id, activeCompanyId]);

  React.useEffect(() => {
    void loadHistory();
  }, [loadHistory]);

  const latestAssignment = history[0] ?? null;

  return (
    <div className="space-y-4" data-testid="employee-assignment-history-tab">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="text-sm font-semibold text-foreground">
            Riwayat Penugasan Efektif ({loading ? '…' : history.length})
          </h3>
          <p className="text-xs text-muted-foreground">
            Kronologi mutasi departemen, jabatan, Cost Center, dan penyesuaian gaji pokok.
          </p>
        </div>
        {canRecordAssignment ? (
          <Button
            type="button"
            size="sm"
            onClick={() => setModalOpen(true)}
            data-testid="btn-record-assignment"
          >
            <Plus className="h-3.5 w-3.5" aria-hidden="true" />
            Catat Mutasi / Promosi
          </Button>
        ) : null}
      </div>

      {errorMsg ? (
        <div
          role="alert"
          className="rounded-lg border border-[var(--danger-border)] bg-[var(--danger-bg)] px-3.5 py-2.5 text-xs text-[var(--danger-text)]"
        >
          {errorMsg}
        </div>
      ) : null}

      {loading ? (
        <div className="space-y-2.5" aria-busy="true">
          <div className="skeleton-shimmer h-24 w-full rounded-lg" />
          <div className="skeleton-shimmer h-20 w-full rounded-lg" />
        </div>
      ) : history.length === 0 ? (
        <p className="rounded-lg border border-dashed border-border px-4 py-6 text-center text-xs text-muted-foreground">
          Belum ada catatan riwayat penugasan untuk karyawan ini.
        </p>
      ) : (
        <ol className="relative space-y-3 border-l-2 border-border pl-4">
          {history.map((item) => {
            const isCurrent = item.effective_to === null;
            return (
              <li
                key={item.id}
                data-testid="assignment-history-item"
                className="relative rounded-lg border border-border bg-secondary/25 p-3.5 text-xs space-y-2"
              >
                <span
                  aria-hidden="true"
                  className={`absolute -left-[23px] top-4 h-2.5 w-2.5 rounded-full border-2 border-card ${
                    isCurrent ? 'bg-primary' : 'bg-muted-foreground/50'
                  }`}
                />
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="min-w-0 space-y-0.5">
                    <p className="text-sm font-semibold text-foreground break-words">
                      {item.job_title || '—'}
                    </p>
                    <p className="flex items-center gap-1.5 text-[11px] text-muted-foreground tabular-nums">
                      <CalendarRange className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                      <span>
                        {formatDateID(item.effective_from)} –{' '}
                        {item.effective_to ? formatDateID(item.effective_to) : 'Aktif'}
                      </span>
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="inline-flex items-center gap-1 rounded-md border border-border bg-card px-2 py-0.5 font-mono text-[11px] font-medium text-foreground">
                      <Tag className="h-3 w-3 text-primary" aria-hidden="true" />
                      {item.cost_center_code}
                    </span>
                    <StatusChip
                      label={isCurrent ? 'Aktif' : 'Selesai'}
                      tone={isCurrent ? 'success' : 'neutral'}
                    />
                  </div>
                </div>

                <dl className="grid grid-cols-1 gap-1.5 border-t border-border/70 pt-2 sm:grid-cols-2">
                  <div className="flex items-center gap-1.5 text-muted-foreground min-w-0">
                    <Building2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                    <span className="truncate text-foreground">
                      {item.department_name ?? '—'}
                      {item.department_code ? ` (${item.department_code})` : ''}
                    </span>
                  </div>
                  <div className="flex items-center gap-1.5 text-muted-foreground min-w-0">
                    <MapPin className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                    <span className="truncate">
                      {item.office_location_name ?? 'Lokasi default perusahaan'}
                    </span>
                  </div>
                  <div className="flex items-center gap-1.5 text-muted-foreground tabular-nums">
                    <Wallet className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                    <span className="font-medium text-foreground">
                      {formatCurrency(item.base_salary, item.currency || activeCurrency)}
                    </span>
                  </div>
                  <div className="text-muted-foreground">
                    Status:{' '}
                    <span className="font-medium text-foreground">
                      {EMP_STATUS_LABEL[item.employment_status ?? ''] ??
                        item.employment_status ??
                        '—'}
                    </span>
                  </div>
                </dl>

                {item.change_reason ? (
                  <p className="rounded-md bg-card px-2.5 py-1.5 text-[11px] text-muted-foreground break-words">
                    Alasan: <span className="text-foreground">{item.change_reason}</span>
                  </p>
                ) : null}
              </li>
            );
          })}
        </ol>
      )}

      <RecordAssignmentModal
        open={modalOpen}
        employee={employee}
        latestAssignment={latestAssignment}
        departments={departments}
        officeLocations={officeLocations}
        activeCurrency={activeCurrency}
        onClose={() => setModalOpen(false)}
        onSaved={async (msg) => {
          await loadHistory();
          if (onAssignmentRecorded) {
            await onAssignmentRecorded(msg);
          }
        }}
      />
    </div>
  );
}
