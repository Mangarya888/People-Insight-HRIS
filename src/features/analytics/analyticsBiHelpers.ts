export const ANALYTICS_REVERSED_DATE_MSG =
  'Tanggal selesai tidak boleh sebelum tanggal mulai.';

export function isAnalyticsDateRangeValid(startDate: string, endDate: string): boolean {
  if (!startDate || !endDate) return false;
  return endDate >= startDate;
}

export interface AttendanceRecapRow {
  employee_code: string;
  full_name: string;
  department_name: string;
  present_days: number;
  late_days: number;
  total_late_minutes: number;
  leave_days: number;
  absent_days: number;
  incomplete_days: number;
}

export interface AttendanceRiskItem {
  employee_code: string;
  full_name: string;
  department_name: string;
  late_days: number;
  absent_days: number;
  total_late_minutes: number;
  risk_score: number;
}

export interface DeltaDisplay {
  label: string;
  tone: 'positive' | 'negative' | 'neutral';
}

export interface ExpiringContractRadarItem {
  employee_id: string;
  employee_code: string;
  full_name: string;
  department_name: string;
  contract_type: 'permanent' | 'contract' | 'intern' | 'probation';
  contract_number: string | null;
  end_date: string;
  days_remaining: number;
}

export interface RawContractExpiryRow {
  id: string;
  employee_id: string;
  contract_number: string | null;
  contract_type: 'permanent' | 'contract' | 'intern' | 'probation';
  status: 'scheduled' | 'active' | 'expired' | 'terminated';
  valid_from: string;
  valid_to: string | null;
}

export interface RawEmployeeExpiryRow {
  id: string;
  employee_code: string;
  full_name: string;
  employment_type: 'permanent' | 'contract' | 'intern';
  end_date: string | null;
  department?: { name: string } | { name: string }[] | null;
}

function toFiniteNumber(val: unknown): number {
  const num = Number(val);
  return Number.isFinite(num) ? num : 0;
}

function formatSignedPercentId(diff: number): string {
  const sign = diff > 0 ? '+' : '';
  return `${sign}${diff.toLocaleString('id-ID', {
    minimumFractionDigits: 1,
    maximumFractionDigits: 1,
  })}%`;
}

export function normalizeAttendanceRecapRows(
  raw: Record<string, unknown>[] | null | undefined,
): AttendanceRecapRow[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .map((row) => ({
      employee_code: String(row.employee_code ?? '').trim(),
      full_name: String(row.full_name ?? '').trim(),
      department_name: String(row.department_name ?? 'Tanpa Departemen').trim() || 'Tanpa Departemen',
      present_days: toFiniteNumber(row.present_days),
      late_days: toFiniteNumber(row.late_days),
      total_late_minutes: toFiniteNumber(row.total_late_minutes),
      leave_days: toFiniteNumber(row.leave_days),
      absent_days: toFiniteNumber(row.absent_days),
      incomplete_days: toFiniteNumber(row.incomplete_days),
    }))
    .filter((row) => row.employee_code.length > 0 || row.full_name.length > 0);
}

export function filterAttendanceRecapByDepartment(
  rows: AttendanceRecapRow[],
  departmentFilter: string | null,
): AttendanceRecapRow[] {
  const needle = (departmentFilter ?? '').trim().toLowerCase();
  if (!needle) return rows;
  return rows.filter((row) => row.department_name.trim().toLowerCase() === needle);
}

export function computeTopAttendanceRisks(
  rows: AttendanceRecapRow[],
  limit = 5,
): AttendanceRiskItem[] {
  return rows
    .map((row) => ({
      employee_code: row.employee_code,
      full_name: row.full_name,
      department_name: row.department_name,
      late_days: row.late_days,
      absent_days: row.absent_days,
      total_late_minutes: row.total_late_minutes,
      risk_score: row.late_days + row.absent_days,
    }))
    .filter((item) => item.risk_score > 0)
    .sort((a, b) => {
      if (b.risk_score !== a.risk_score) return b.risk_score - a.risk_score;
      if (b.absent_days !== a.absent_days) return b.absent_days - a.absent_days;
      if (b.late_days !== a.late_days) return b.late_days - a.late_days;
      return a.full_name.localeCompare(b.full_name, 'id-ID');
    })
    .slice(0, Math.max(1, limit));
}

export function computeOvertimePayrollRatio(
  overtimeCost: number | null | undefined,
  grossPayroll: number | null | undefined,
): { pct: number | null; formatted: string } {
  if (
    grossPayroll === null ||
    grossPayroll === undefined ||
    !Number.isFinite(grossPayroll) ||
    grossPayroll <= 0 ||
    overtimeCost === null ||
    overtimeCost === undefined ||
    !Number.isFinite(overtimeCost) ||
    overtimeCost < 0
  ) {
    return { pct: null, formatted: '—' };
  }
  const pct = Number(((overtimeCost / grossPayroll) * 100).toFixed(1));
  return {
    pct,
    formatted: `${pct.toLocaleString('id-ID', {
      minimumFractionDigits: 1,
      maximumFractionDigits: 1,
    })}%`,
  };
}

export function computeMonthlyTurnoverDelta(
  monthlyGrowth?: { month: string; headcount: number; exits: number }[] | null,
): DeltaDisplay {
  if (!monthlyGrowth || monthlyGrowth.length < 2) {
    return { label: '—', tone: 'neutral' };
  }
  const prev = monthlyGrowth[monthlyGrowth.length - 2];
  const latest = monthlyGrowth[monthlyGrowth.length - 1];
  const prevRate = prev.headcount > 0 ? (prev.exits / prev.headcount) * 100 : 0;
  const latestRate = latest.headcount > 0 ? (latest.exits / latest.headcount) * 100 : 0;
  const diff = Number((latestRate - prevRate).toFixed(1));
  if (diff === 0) {
    return { label: '0,0% vs bulan lalu', tone: 'neutral' };
  }
  return {
    label: `${formatSignedPercentId(diff)} vs bulan lalu`,
    tone: diff < 0 ? 'positive' : 'negative',
  };
}

export function computeMonthlyOvertimeCostDelta(
  monthlyTrends?: { month: string; approved_cost: number }[] | null,
): DeltaDisplay {
  if (!monthlyTrends || monthlyTrends.length < 2) {
    return { label: '—', tone: 'neutral' };
  }
  const prev = Number(monthlyTrends[monthlyTrends.length - 2].approved_cost) || 0;
  const latest = Number(monthlyTrends[monthlyTrends.length - 1].approved_cost) || 0;
  if (prev === 0 && latest === 0) {
    return { label: '0,0% vs bulan lalu', tone: 'neutral' };
  }
  if (prev <= 0) {
    return { label: '—', tone: 'neutral' };
  }
  const pct = Number((((latest - prev) / prev) * 100).toFixed(1));
  if (pct === 0) {
    return { label: '0,0% vs bulan lalu', tone: 'neutral' };
  }
  return {
    label: `${formatSignedPercentId(pct)} vs bulan lalu`,
    tone: pct < 0 ? 'positive' : 'negative',
  };
}

export function computeMonthlyGrossPayrollDelta(
  monthlyPayroll?: { bulan: string; gross: number }[] | null,
): DeltaDisplay {
  if (!monthlyPayroll || monthlyPayroll.length < 2) {
    return { label: '—', tone: 'neutral' };
  }
  const prev = Number(monthlyPayroll[monthlyPayroll.length - 2].gross) || 0;
  const latest = Number(monthlyPayroll[monthlyPayroll.length - 1].gross) || 0;
  if (prev === 0 && latest === 0) {
    return { label: '0,0% vs bulan lalu', tone: 'neutral' };
  }
  if (prev <= 0) {
    return { label: '—', tone: 'neutral' };
  }
  const pct = Number((((latest - prev) / prev) * 100).toFixed(1));
  return {
    label: `${formatSignedPercentId(pct)} vs bulan lalu`,
    tone: 'neutral',
  };
}

export function computeCountDelta(
  currentVal: number | null | undefined,
  previousVal: number | null | undefined,
  lowerIsBetter = true,
  comparisonLabel = 'periode lalu',
): DeltaDisplay {
  if (
    currentVal === null ||
    currentVal === undefined ||
    previousVal === null ||
    previousVal === undefined ||
    !Number.isFinite(currentVal) ||
    !Number.isFinite(previousVal)
  ) {
    return { label: '—', tone: 'neutral' };
  }
  const diff = currentVal - previousVal;
  if (diff === 0) {
    return { label: `0 vs ${comparisonLabel}`, tone: 'neutral' };
  }
  const sign = diff > 0 ? '+' : '';
  const isGood = lowerIsBetter ? diff < 0 : diff > 0;
  return {
    label: `${sign}${diff} vs ${comparisonLabel}`,
    tone: isGood ? 'positive' : 'negative',
  };
}

function daysBetweenIsoDates(fromIso: string, toIso: string): number | null {
  const fromMs = Date.parse(`${fromIso.slice(0, 10)}T00:00:00Z`);
  const toMs = Date.parse(`${toIso.slice(0, 10)}T00:00:00Z`);
  if (Number.isNaN(fromMs) || Number.isNaN(toMs)) return null;
  return Math.round((toMs - fromMs) / 86_400_000);
}

function extractDeptName(dept: RawEmployeeExpiryRow['department']): string {
  if (!dept) return 'Tanpa Departemen';
  if (Array.isArray(dept)) return dept[0]?.name || 'Tanpa Departemen';
  return dept.name || 'Tanpa Departemen';
}

export function buildExpiringContractsRadar(
  contracts: RawContractExpiryRow[],
  employees: RawEmployeeExpiryRow[],
  referenceDateIso: string,
  maxDays = 60,
): ExpiringContractRadarItem[] {
  const employeeMap = new Map<string, RawEmployeeExpiryRow>();
  for (const emp of employees) {
    employeeMap.set(emp.id, emp);
  }

  const byEmployee = new Map<string, ExpiringContractRadarItem>();

  for (const c of contracts) {
    if (c.status !== 'active' || !c.valid_to) continue;
    const emp = employeeMap.get(c.employee_id);
    if (!emp) continue;
    const daysRemaining = daysBetweenIsoDates(referenceDateIso, c.valid_to);
    if (daysRemaining === null || daysRemaining < 0 || daysRemaining > maxDays) continue;

    const existing = byEmployee.get(emp.id);
    if (!existing || daysRemaining < existing.days_remaining) {
      byEmployee.set(emp.id, {
        employee_id: emp.id,
        employee_code: emp.employee_code,
        full_name: emp.full_name,
        department_name: extractDeptName(emp.department),
        contract_type: c.contract_type,
        contract_number: c.contract_number,
        end_date: c.valid_to,
        days_remaining: daysRemaining,
      });
    }
  }

  for (const emp of employees) {
    if (!emp.end_date) continue;
    const daysRemaining = daysBetweenIsoDates(referenceDateIso, emp.end_date);
    if (daysRemaining === null || daysRemaining < 0 || daysRemaining > maxDays) continue;

    const existing = byEmployee.get(emp.id);
    if (!existing || daysRemaining < existing.days_remaining) {
      byEmployee.set(emp.id, {
        employee_id: emp.id,
        employee_code: emp.employee_code,
        full_name: emp.full_name,
        department_name: extractDeptName(emp.department),
        contract_type: emp.employment_type,
        contract_number: null,
        end_date: emp.end_date,
        days_remaining: daysRemaining,
      });
    }
  }

  return Array.from(byEmployee.values()).sort((a, b) => {
    if (a.days_remaining !== b.days_remaining) return a.days_remaining - b.days_remaining;
    return a.full_name.localeCompare(b.full_name, 'id-ID');
  });
}
