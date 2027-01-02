import * as React from 'react';
import { CalendarRange, FileSignature, MailCheck, UserX } from 'lucide-react';
import { EmployeeAssignmentHistoryTab } from '@/components/employees/EmployeeAssignmentHistoryTab';
import { StatusChip, type StatusTone } from '@/components/common/StatusChip';
import { Button } from '@/components/ui/button';
import { Modal } from '@/components/ui/modal';
import { EMPLOYMENT_LABEL } from '@/features/employees/components/employeeConstants';
import {
  type EmployeeLifecycleDetail,
  getEmployeeLifecycle,
} from '@/features/employees/employeeService';
import { formatDateID, maskNikDemo } from '@/lib/format';
import type { Department, Employee } from '@/types/domain';

const CONTRACT_TYPE_LABEL: Record<string, string> = {
  permanent: 'Tetap',
  contract: 'Kontrak',
  intern: 'Magang',
  probation: 'Masa Percobaan',
};

const CONTRACT_STATUS_META: Record<string, { label: string; tone: StatusTone }> = {
  active: { label: 'Aktif', tone: 'success' },
  scheduled: { label: 'Terjadwal', tone: 'info' },
  expired: { label: 'Berakhir', tone: 'neutral' },
  terminated: { label: 'Dihentikan', tone: 'danger' },
};

const INVITATION_STATUS_META: Record<string, { label: string; tone: StatusTone }> = {
  created: { label: 'Dibuat', tone: 'neutral' },
  sent: { label: 'Terkirim', tone: 'info' },
  linked: { label: 'Tertaut', tone: 'success' },
  failed: { label: 'Gagal', tone: 'danger' },
  expired: { label: 'Kedaluwarsa', tone: 'warning' },
  superseded: { label: 'Digantikan', tone: 'neutral' },
};

interface EmployeeDetailDrawerProps {
  selectedEmployee: Employee | null;
  employeeById: Map<string, Employee>;
  departments?: Department[];
  activeCompanyId?: string | null;
  activeCurrency?: string;
  canUpdateEmployee: boolean;
  canManageEmployee: boolean;
  onClose: () => void;
  onEditEmployee: (emp: Employee) => void;
  onRequestDeactivate: (emp: Employee) => void;
  onAssignmentRecorded?: (msg: string) => Promise<void> | void;
}

export function EmployeeDetailDrawer({
  selectedEmployee,
  employeeById,
  departments = [],
  activeCompanyId = null,
  activeCurrency = 'IDR',
  canUpdateEmployee,
  canManageEmployee,
  onClose,
  onEditEmployee,
  onRequestDeactivate,
  onAssignmentRecorded,
}: EmployeeDetailDrawerProps) {
  const [drawerTab, setDrawerTab] = React.useState<'overview' | 'assignments'>('overview');
  const [lifecycleLoading, setLifecycleLoading] = React.useState(false);
  const [lifecycleDetail, setLifecycleDetail] = React.useState<EmployeeLifecycleDetail | null>(
    null,
  );

  const selectedEmployeeId = selectedEmployee?.id ?? null;

  React.useEffect(() => {
    setDrawerTab('overview');
  }, [selectedEmployeeId]);

  React.useEffect(() => {
    if (!selectedEmployeeId) {
      setLifecycleDetail(null);
      setLifecycleLoading(false);
      return;
    }
    let cancelled = false;
    setLifecycleLoading(true);
    setLifecycleDetail(null);
    void getEmployeeLifecycle(selectedEmployeeId)
      .then((detail) => {
        if (!cancelled) setLifecycleDetail(detail);
      })
      .catch(() => {
        if (!cancelled) {
          setLifecycleDetail({ contracts: [], assignments: [], invitations: [] });
        }
      })
      .finally(() => {
        if (!cancelled) setLifecycleLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [selectedEmployeeId]);

  const manager =
    selectedEmployee?.manager_id ? employeeById.get(selectedEmployee.manager_id) : undefined;

  return (
    <Modal
      open={Boolean(selectedEmployee)}
      onClose={onClose}
      variant="drawer"
      title={selectedEmployee?.full_name ?? 'Detail karyawan'}
      subtitle={
        selectedEmployee
          ? `${selectedEmployee.employee_code} · ${selectedEmployee.position}`
          : undefined
      }
      closeButtonLabel="Tutup detail karyawan"
    >
      {selectedEmployee ? (
        <div className="space-y-4">
          <div
            role="tablist"
            aria-label="Tab detail karyawan"
            className="flex items-center gap-4 border-b border-border"
          >
            <button
              type="button"
              role="tab"
              aria-selected={drawerTab === 'overview'}
              onClick={() => setDrawerTab('overview')}
              className={`border-b-2 pb-2 text-xs font-semibold transition-colors ${
                drawerTab === 'overview'
                  ? 'border-primary text-foreground'
                  : 'border-transparent text-muted-foreground hover:text-foreground'
              }`}
            >
              Ringkasan
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={drawerTab === 'assignments'}
              onClick={() => setDrawerTab('assignments')}
              className={`border-b-2 pb-2 text-xs font-semibold transition-colors ${
                drawerTab === 'assignments'
                  ? 'border-primary text-foreground'
                  : 'border-transparent text-muted-foreground hover:text-foreground'
              }`}
            >
              Riwayat Penugasan
            </button>
          </div>

          {drawerTab === 'assignments' ? (
            <EmployeeAssignmentHistoryTab
              employee={selectedEmployee}
              activeCompanyId={activeCompanyId}
              activeCurrency={activeCurrency}
              departments={departments}
              canRecordAssignment={canUpdateEmployee || canManageEmployee}
              onAssignmentRecorded={onAssignmentRecorded}
            />
          ) : (
        <div>
          <dl className="space-y-3 text-sm">
            <div className="flex justify-between gap-4 border-b border-border pb-2">
              <dt className="text-muted-foreground">Departemen</dt>
              <dd className="font-medium text-right">{selectedEmployee.department?.name ?? '—'}</dd>
            </div>
            <div className="flex justify-between gap-4 border-b border-border pb-2">
              <dt className="text-muted-foreground">Atasan langsung</dt>
              <dd className="font-medium text-right">
                {manager ? `${manager.employee_code} · ${manager.full_name}` : 'Tidak ada'}
              </dd>
            </div>
            <div className="flex justify-between gap-4 border-b border-border pb-2">
              <dt className="text-muted-foreground">Tanggal bergabung</dt>
              <dd className="font-medium text-right tabular-nums">
                {formatDateID(selectedEmployee.hire_date)}
              </dd>
            </div>
            <div className="flex justify-between gap-4 border-b border-border pb-2">
              <dt className="text-muted-foreground">Tanggal selesai</dt>
              <dd className="font-medium text-right tabular-nums">
                {formatDateID(selectedEmployee.end_date)}
              </dd>
            </div>
            <div className="flex justify-between gap-4 border-b border-border pb-2">
              <dt className="text-muted-foreground">Jenis kerja</dt>
              <dd className="font-medium text-right">
                {EMPLOYMENT_LABEL[selectedEmployee.employment_type]}
              </dd>
            </div>
            <div className="flex justify-between gap-4 border-b border-border pb-2">
              <dt className="text-muted-foreground">Nomor HP / WhatsApp</dt>
              <dd className="font-medium text-right tabular-nums">
                {selectedEmployee.phone?.trim() || 'Belum diisi'}
              </dd>
            </div>
            <div className="flex justify-between gap-4 border-b border-border pb-2">
              <dt className="text-muted-foreground">NIK (disamarkan)</dt>
              <dd className="font-medium text-right tabular-nums">
                {maskNikDemo(selectedEmployee.nik_demo)}
              </dd>
            </div>
            <div className="flex justify-between gap-4 border-b border-border pb-2">
              <dt className="text-muted-foreground">Akun Login Tertaut</dt>
              <dd className="font-medium text-right">
                {selectedEmployee.profile_id ? 'Tertaut' : 'Belum tertaut'}
              </dd>
            </div>
            <div className="flex justify-between gap-4">
              <dt className="text-muted-foreground">Status akun</dt>
              <dd>
                <StatusChip
                  label={selectedEmployee.status === 'active' ? 'Aktif' : 'Nonaktif'}
                  tone={selectedEmployee.status === 'active' ? 'success' : 'neutral'}
                />
              </dd>
            </div>
          </dl>

          <section
            className="mt-6 border-t border-border pt-4 space-y-3"
            aria-label="Timeline kontrak dan penempatan"
          >
            <div className="flex items-center gap-2">
              <FileSignature className="h-4 w-4 text-primary" aria-hidden="true" />
              <h3 className="text-sm font-semibold text-foreground">Timeline Kontrak Efektif</h3>
            </div>
            {lifecycleLoading ? (
              <div className="space-y-2" aria-busy="true">
                <div className="skeleton-shimmer h-12 w-full rounded-lg" />
                <div className="skeleton-shimmer h-12 w-full rounded-lg" />
              </div>
            ) : (lifecycleDetail?.contracts.length ?? 0) === 0 ? (
              <p className="rounded-lg border border-dashed border-border px-3 py-3 text-xs text-muted-foreground">
                Belum ada kontrak bertanggal efektif yang tercatat.
              </p>
            ) : (
              <ul className="space-y-2">
                {lifecycleDetail?.contracts.map((ctr) => {
                  const meta = CONTRACT_STATUS_META[ctr.status] ?? {
                    label: ctr.status,
                    tone: 'neutral' as StatusTone,
                  };
                  return (
                    <li
                      key={ctr.id}
                      className="rounded-lg border border-border bg-secondary/30 p-3 text-xs space-y-1"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-semibold text-foreground tabular-nums">
                          {ctr.contract_number}
                        </span>
                        <StatusChip label={meta.label} tone={meta.tone} />
                      </div>
                      <p className="text-muted-foreground tabular-nums">
                        {formatDateID(ctr.valid_from)} –{' '}
                        {ctr.valid_to ? formatDateID(ctr.valid_to) : 'Berlaku'}
                        {ctr.is_rehire ? ' · Rehire' : ''}
                      </p>
                      <p className="text-muted-foreground">
                        Jenis: {CONTRACT_TYPE_LABEL[ctr.contract_type] ?? ctr.contract_type}
                      </p>
                    </li>
                  );
                })}
              </ul>
            )}
          </section>

          <section
            className="mt-5 border-t border-border pt-4 space-y-3"
            aria-label="Riwayat penempatan efektif"
          >
            <div className="flex items-center gap-2">
              <CalendarRange className="h-4 w-4 text-primary" aria-hidden="true" />
              <h3 className="text-sm font-semibold text-foreground">Riwayat Penempatan</h3>
            </div>
            {lifecycleLoading ? (
              <div className="skeleton-shimmer h-12 w-full rounded-lg" aria-busy="true" />
            ) : (lifecycleDetail?.assignments.length ?? 0) === 0 ? (
              <p className="rounded-lg border border-dashed border-border px-3 py-3 text-xs text-muted-foreground">
                Belum ada riwayat penugasan tambahan.
              </p>
            ) : (
              <ul className="space-y-2">
                {lifecycleDetail?.assignments.map((asg) => (
                  <li
                    key={asg.id}
                    className="rounded-lg border border-border bg-secondary/30 p-3 text-xs space-y-1"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-medium text-foreground">
                        {asg.position_title_snapshot}
                      </span>
                      <StatusChip
                        label={asg.is_active ? 'Aktif' : 'Selesai'}
                        tone={asg.is_active ? 'success' : 'neutral'}
                      />
                    </div>
                    <p className="text-muted-foreground tabular-nums">
                      {formatDateID(asg.effective_from)} –{' '}
                      {asg.effective_to ? formatDateID(asg.effective_to) : 'Sekarang'} ·{' '}
                      {asg.allocation_pct}% ({asg.assignment_type})
                    </p>
                  </li>
                ))}
              </ul>
            )}
          </section>

          <section
            className="mt-5 border-t border-border pt-4 space-y-3"
            aria-label="Status lifecycle dan undangan"
          >
            <div className="flex items-center gap-2">
              <MailCheck className="h-4 w-4 text-primary" aria-hidden="true" />
              <h3 className="text-sm font-semibold text-foreground">
                Status Lifecycle &amp; Undangan
              </h3>
            </div>
            {lifecycleLoading ? (
              <div className="skeleton-shimmer h-10 w-full rounded-lg" aria-busy="true" />
            ) : (lifecycleDetail?.invitations.length ?? 0) === 0 ? (
              <p className="rounded-lg border border-dashed border-border px-3 py-3 text-xs text-muted-foreground">
                {selectedEmployee.profile_id
                  ? 'Akun sudah tertaut secara langsung (tanpa riwayat undangan).'
                  : 'Belum ada undangan akun yang dikirim.'}
              </p>
            ) : (
              <ul className="space-y-2">
                {lifecycleDetail?.invitations.map((inv) => {
                  const meta = INVITATION_STATUS_META[inv.status] ?? {
                    label: inv.status,
                    tone: 'neutral' as StatusTone,
                  };
                  return (
                    <li
                      key={inv.id}
                      className="flex items-center justify-between gap-2 rounded-lg border border-border bg-secondary/30 p-3 text-xs"
                    >
                      <div className="min-w-0">
                        <p className="truncate font-medium text-foreground">{inv.email}</p>
                        <p className="text-muted-foreground tabular-nums">
                          Versi v{inv.version} · Exp {formatDateID(inv.expires_at)}
                        </p>
                      </div>
                      <StatusChip label={meta.label} tone={meta.tone} />
                    </li>
                  );
                })}
              </ul>
            )}
          </section>

          {selectedEmployee.status === 'active' && (canUpdateEmployee || canManageEmployee) ? (
            <div className="mt-6 border-t border-border pt-4 flex gap-2">
              {canUpdateEmployee ? (
                <Button
                  variant="outline"
                  className="flex-1"
                  onClick={() => {
                    onEditEmployee(selectedEmployee);
                    onClose();
                  }}
                >
                  Edit master
                </Button>
              ) : null}
              {canManageEmployee ? (
                <Button
                  variant="destructive"
                  className="flex-1"
                  onClick={() => onRequestDeactivate(selectedEmployee)}
                >
                  <UserX className="h-4 w-4" aria-hidden="true" />
                  Nonaktifkan
                </Button>
              ) : null}
            </div>
          ) : null}
        </div>
          )}
        </div>
      ) : null}
    </Modal>
  );
}
