import { APPROVAL_MODULE_LABELS } from '@/features/approvals/approvalEngineService';
import { formatDateID } from '@/lib/format';
import { formatTimeInTimezone } from '@/lib/geo';
import type { ApprovalModuleType, ApprovalMonitoringRow } from '@/types/domain';

export interface ApprovalMttaResult {
  hours: number | null;
  decidedCount: number;
  formatted: string;
}

export interface ApprovalBottleneckDatum {
  moduleType: ApprovalModuleType;
  moduleLabel: string;
  menunggu: number;
  melewatiSla: number;
  total: number;
}

export const APPROVAL_SLA_EXPORT_COLUMNS = [
  { key: 'module_label', label: 'Modul' },
  { key: 'workflow_name', label: 'Workflow' },
  { key: 'requester_code', label: 'Kode Pemohon' },
  { key: 'requester_name', label: 'Nama Pemohon' },
  { key: 'department_name', label: 'Departemen' },
  { key: 'current_step_order', label: 'Tahap' },
  { key: 'overall_status', label: 'Status' },
  { key: 'is_overdue', label: 'Melewati SLA' },
  { key: 'escalated_count', label: 'Jumlah Eskalasi' },
  { key: 'created_at_local', label: 'Dibuat' },
  { key: 'due_at_local', label: 'Batas SLA' },
  { key: 'completed_at_local', label: 'Selesai' },
  { key: 'resolution_hours', label: 'Waktu Proses (Jam)' },
] as const;

const MODULE_ORDER: ApprovalModuleType[] = [
  'leave',
  'overtime',
  'attendance_correction',
  'payroll',
];

function computeRowResolutionHours(row: ApprovalMonitoringRow): number | null {
  if (row.overall_status !== 'approved' && row.overall_status !== 'rejected') {
    return null;
  }
  if (!row.completed_at || !row.created_at) return null;
  const startMs = Date.parse(row.created_at);
  const endMs = Date.parse(row.completed_at);
  if (Number.isNaN(startMs) || Number.isNaN(endMs) || endMs < startMs) return null;
  return Number(((endMs - startMs) / 3_600_000).toFixed(2));
}

export function computeApprovalMttaHours(rows: ApprovalMonitoringRow[]): ApprovalMttaResult {
  const durations: number[] = [];
  for (const row of rows) {
    const hrs = computeRowResolutionHours(row);
    if (hrs !== null) {
      durations.push(hrs);
    }
  }

  if (durations.length === 0) {
    return { hours: null, decidedCount: 0, formatted: '—' };
  }

  const avg = durations.reduce((sum, val) => sum + val, 0) / durations.length;
  const rounded = Number(avg.toFixed(1));
  return {
    hours: rounded,
    decidedCount: durations.length,
    formatted: `${rounded.toLocaleString('id-ID', {
      minimumFractionDigits: 1,
      maximumFractionDigits: 1,
    })} jam`,
  };
}

export function buildApprovalBottleneckByModule(
  rows: ApprovalMonitoringRow[],
): ApprovalBottleneckDatum[] {
  const bucket = new Map<ApprovalModuleType, { menunggu: number; melewatiSla: number; total: number }>();

  for (const row of rows) {
    const cur = bucket.get(row.module_type) ?? { menunggu: 0, melewatiSla: 0, total: 0 };
    cur.total += 1;
    if (row.overall_status === 'pending') cur.menunggu += 1;
    if (row.is_overdue) cur.melewatiSla += 1;
    bucket.set(row.module_type, cur);
  }

  return MODULE_ORDER.filter((m) => bucket.has(m))
    .map((m) => {
      const counts = bucket.get(m)!;
      return {
        moduleType: m,
        moduleLabel: APPROVAL_MODULE_LABELS[m],
        menunggu: counts.menunggu,
        melewatiSla: counts.melewatiSla,
        total: counts.total,
      };
    })
    .sort((a, b) => {
      if (b.melewatiSla !== a.melewatiSla) return b.melewatiSla - a.melewatiSla;
      return b.menunggu - a.menunggu;
    });
}

function formatLocalTimestamp(iso: string | null, timezone: string): string {
  if (!iso) return '—';
  return `${formatDateID(iso)} ${formatTimeInTimezone(iso, timezone)}`;
}

export function buildApprovalSlaExportRows(
  rows: ApprovalMonitoringRow[],
  timezone: string,
): Record<string, unknown>[] {
  return rows.map((row) => {
    const hrs = computeRowResolutionHours(row);
    return {
      module_label: APPROVAL_MODULE_LABELS[row.module_type] ?? row.module_type,
      workflow_name: `${row.workflow_name} (v${row.workflow_version})`,
      requester_code: row.requester_code,
      requester_name: row.requester_name,
      department_name: row.department_name ?? '—',
      current_step_order: row.current_step_order,
      overall_status: row.overall_status,
      is_overdue: row.is_overdue ? 'Ya' : 'Tidak',
      escalated_count: row.escalated_count,
      created_at_local: formatLocalTimestamp(row.created_at, timezone),
      due_at_local: formatLocalTimestamp(row.current_step_due_at, timezone),
      completed_at_local: formatLocalTimestamp(row.completed_at, timezone),
      resolution_hours: hrs !== null ? Number(hrs.toFixed(1)) : '',
    };
  });
}
