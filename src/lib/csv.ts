export const IMPORT_REQUIRED_HEADERS = [
  'employee_code',
  'full_name',
  'department_code',
  'position',
  'hire_date',
  'employment_type',
] as const;

export interface ParsedCsvImportRow {
  rowNumber: number;
  employee_code: string;
  full_name: string;
  department_code: string;
  position: string;
  hire_date: string;
  employment_type: string;
  valid: boolean;
  reason: string | null;
}

/**
 * Parse RFC-4180 CSV text into string matrix.
 */
export function parseCsvMatrix(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let inQuotes = false;

  const normalized = text.replace(/^\uFEFF/, '');
  for (let i = 0; i < normalized.length; i++) {
    const ch = normalized[i];
    if (inQuotes) {
      if (ch === '"') {
        if (normalized[i + 1] === '"') {
          cell += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        cell += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      row.push(cell);
      cell = '';
    } else if (ch === '\r') {
      if (normalized[i + 1] === '\n') i++;
      row.push(cell);
      rows.push(row);
      row = [];
      cell = '';
    } else if (ch === '\n') {
      row.push(cell);
      rows.push(row);
      row = [];
      cell = '';
    } else {
      cell += ch;
    }
  }

  if (cell.length > 0 || row.length > 0) {
    row.push(cell);
    rows.push(row);
  }

  return rows.filter((r) => r.some((v) => v.trim() !== ''));
}

export function isValidIsoCalendarDate(dateStr: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) return false;
  const parsed = new Date(`${dateStr}T00:00:00Z`);
  if (Number.isNaN(parsed.getTime())) return false;
  return parsed.toISOString().slice(0, 10) === dateStr;
}

export function previewEmployeeImportCsv(
  csvText: string,
  activeDepartmentCodes: Set<string>,
  existingEmployeeCodes: Set<string>,
): { headerError: string | null; rows: ParsedCsvImportRow[] } {
  const matrix = parseCsvMatrix(csvText);
  if (matrix.length < 2) {
    return {
      headerError: 'File CSV harus memiliki baris header dan minimal 1 baris data.',
      rows: [],
    };
  }

  const headers = matrix[0].map((h) => h.trim().toLowerCase());
  const missingHeaders = IMPORT_REQUIRED_HEADERS.filter((h) => !headers.includes(h));
  if (missingHeaders.length > 0) {
    return {
      headerError: `Header wajib tidak lengkap: ${missingHeaders.join(', ')}`,
      rows: [],
    };
  }

  const dataRows = matrix.slice(1);
  if (dataRows.length > 1000) {
    return {
      headerError: 'Maksimum 1000 baris per file import CSV.',
      rows: [],
    };
  }

  const idx = Object.fromEntries(headers.map((h, i) => [h, i])) as Record<string, number>;

  // Count duplicate codes inside batch
  const codeCounts = new Map<string, number>();
  for (const r of dataRows) {
    const c = (r[idx.employee_code] ?? '').trim().toUpperCase();
    if (c) codeCounts.set(c, (codeCounts.get(c) ?? 0) + 1);
  }

  const parsed: ParsedCsvImportRow[] = dataRows.map((r, i) => {
    const code = (r[idx.employee_code] ?? '').trim().toUpperCase();
    const name = (r[idx.full_name] ?? '').trim();
    const dept = (r[idx.department_code] ?? '').trim().toUpperCase();
    const pos = (r[idx.position] ?? '').trim();
    const hire = (r[idx.hire_date] ?? '').trim();
    const type = (r[idx.employment_type] ?? '').trim().toLowerCase();

    let reason: string | null = null;
    if (code.length < 2 || code.length > 30) {
      reason = 'employee_code harus 2-30 karakter';
    } else if ((codeCounts.get(code) ?? 0) > 1) {
      reason = 'employee_code duplikat di dalam file CSV';
    } else if (existingEmployeeCodes.has(code)) {
      reason = 'employee_code sudah ada di database';
    } else if (name.length < 2 || name.length > 100) {
      reason = 'full_name harus 2-100 karakter';
    } else if (!activeDepartmentCodes.has(dept)) {
      reason = 'department_code tidak ditemukan atau nonaktif';
    } else if (pos.length < 2 || pos.length > 100) {
      reason = 'position harus 2-100 karakter';
    } else if (!isValidIsoCalendarDate(hire)) {
      reason = 'hire_date harus tanggal kalender valid YYYY-MM-DD';
    } else if (!['permanent', 'contract', 'intern'].includes(type)) {
      reason = 'employment_type harus permanent, contract, atau intern';
    }

    return {
      rowNumber: i + 2,
      employee_code: code,
      full_name: name,
      department_code: dept,
      position: pos,
      hire_date: hire,
      employment_type: type,
      valid: reason === null,
      reason,
    };
  });

  return { headerError: null, rows: parsed };
}

/**
 * Neutralize spreadsheet formula injection (=, +, -, @, tab, CR) and quote per RFC 4180.
 */
export function sanitizeCsvCell(value: unknown): string {
  if (value === null || value === undefined) return '';
  let str = String(value);
  if (/^[=+\-@\t\r]/.test(str)) {
    str = `'${str}`;
  }
  if (/[",\r\n]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export function buildSafeCsv(
  headers: string[],
  rows: Record<string, unknown>[],
): string {
  const headerLine = headers.map((h) => sanitizeCsvCell(h)).join(',');
  const dataLines = rows.map((row) =>
    headers.map((h) => sanitizeCsvCell(row[h])).join(','),
  );
  return [headerLine, ...dataLines].join('\r\n');
}

export function triggerCsvDownload(filename: string, csvContent: string) {
  const blob = new Blob([`\uFEFF${csvContent}`], {
    type: 'text/csv;charset=utf-8;',
  });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}
