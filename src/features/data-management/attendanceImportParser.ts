import {
  buildSafeCsv,
  isValidIsoCalendarDate,
} from '@/lib/csv';
import {
  buildSafeXlsxBytes,
  formatExcelSerialDate,
  formatExcelSerialTime,
  parseXlsxMatrix,
} from '@/lib/xlsx';

export const ATTENDANCE_IMPORT_MAX_ROWS = 1000;
export const ATTENDANCE_IMPORT_MAX_CSV_BYTES = 1_048_576; // 1 MB
export const ATTENDANCE_IMPORT_MAX_XLSX_BYTES = 2_097_152; // 2 MB

export const ATTENDANCE_TEMPLATE_COLUMNS = [
  'employee_code',
  'work_date',
  'check_in',
  'check_out',
  'notes',
] as const;

type CanonicalAttendanceColumn = (typeof ATTENDANCE_TEMPLATE_COLUMNS)[number];

const HEADER_ALIASES: Record<CanonicalAttendanceColumn, readonly string[]> = {
  employee_code: [
    'employee_code',
    'kode_karyawan',
    'kode',
    'nik_karyawan',
    'emp_code',
    'id_karyawan',
  ],
  work_date: [
    'work_date',
    'tanggal',
    'tanggal_kerja',
    'tgl',
    'tgl_kerja',
    'date',
  ],
  check_in: [
    'check_in',
    'jam_masuk',
    'masuk',
    'waktu_masuk',
    'clock_in',
  ],
  check_out: [
    'check_out',
    'jam_pulang',
    'pulang',
    'waktu_pulang',
    'clock_out',
  ],
  notes: ['notes', 'catatan', 'keterangan', 'note'],
};

const REQUIRED_ATTENDANCE_COLUMNS: readonly CanonicalAttendanceColumn[] = [
  'employee_code',
  'work_date',
  'check_in',
];

export interface ParsedAttendanceImportRow {
  rowNumber: number;
  employee_code: string;
  work_date: string;
  check_in: string;
  check_out: string;
  notes: string;
  valid: boolean;
  reason: string | null;
}

export interface AttendanceImportPreviewResult {
  headerError: string | null;
  rows: ParsedAttendanceImportRow[];
}

function normalizeHeaderName(raw: string): string {
  return raw
    .replace(/^\uFEFF/, '')
    .trim()
    .toLowerCase()
    .replace(/[\s-]+/g, '_');
}

function resolveColumnMap(
  headerRow: string[],
): Partial<Record<CanonicalAttendanceColumn, number>> {
  const normalized = headerRow.map(normalizeHeaderName);
  const colMap: Partial<Record<CanonicalAttendanceColumn, number>> = {};

  for (const canonical of ATTENDANCE_TEMPLATE_COLUMNS) {
    const aliases = HEADER_ALIASES[canonical];
    const foundIdx = normalized.findIndex((h) => aliases.includes(h));
    if (foundIdx >= 0) {
      colMap[canonical] = foundIdx;
    }
  }

  return colMap;
}

function normalizeWorkDateValue(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return '';

  // Standard YYYY-MM-DD (or YYYY/MM/DD)
  const isoLike = /^(\d{4})[-/](\d{1,2})[-/](\d{1,2})$/.exec(trimmed);
  if (isoLike) {
    const yyyy = isoLike[1];
    const mm = isoLike[2].padStart(2, '0');
    const dd = isoLike[3].padStart(2, '0');
    return `${yyyy}-${mm}-${dd}`;
  }

  // Indonesian DD/MM/YYYY or DD-MM-YYYY
  const idLike = /^(\d{1,2})[-/](\d{1,2})[-/](\d{4})$/.exec(trimmed);
  if (idLike) {
    const dd = idLike[1].padStart(2, '0');
    const mm = idLike[2].padStart(2, '0');
    const yyyy = idLike[3];
    return `${yyyy}-${mm}-${dd}`;
  }

  // Raw unstyled Excel date serial number (e.g. 46083 -> 2026-03-02)
  if (/^\d{5}(\.\d+)?$/.test(trimmed)) {
    const serial = Number(trimmed);
    if (serial >= 25_000 && serial <= 75_000) {
      return formatExcelSerialDate(serial);
    }
  }

  return trimmed;
}

function normalizeTimeValue(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return '';

  // Support H:mm, HH:mm, HH:mm:ss, and Indonesian dot notation HH.mm
  const match = /^(\d{1,2})[:.](\d{2})(?::(\d{2}))?$/.exec(trimmed);
  if (match) {
    const hh = match[1].padStart(2, '0');
    const mm = match[2];
    const ss = match[3];
    return ss !== undefined ? `${hh}:${mm}:${ss}` : `${hh}:${mm}`;
  }

  // Raw unstyled Excel fractional time (0 <= n < 1)
  if (/^0?\.\d+$/.test(trimmed)) {
    const frac = Number(trimmed);
    if (Number.isFinite(frac) && frac >= 0 && frac < 1) {
      return formatExcelSerialTime(frac);
    }
  }

  return trimmed;
}

export function isValidTime24h(timeStr: string): boolean {
  return /^([01]\d|2[0-3]):[0-5]\d(:[0-5]\d)?$/.test(timeStr);
}

function timeToSeconds(timeStr: string): number {
  const parts = timeStr.split(':').map((p) => Number.parseInt(p, 10));
  const hh = parts[0] ?? 0;
  const mm = parts[1] ?? 0;
  const ss = parts[2] ?? 0;
  return hh * 3600 + mm * 60 + ss;
}

/**
 * RFC-4180 delimited CSV parser preserving blank lines so 1-based physical
 * row numbers match the user's spreadsheet even when empty lines exist.
 */
function parseDelimitedCsvMatrixPreservingBlankRows(
  text: string,
  delimiter: ',' | ';',
): string[][] {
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
    } else if (ch === delimiter) {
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

  return rows;
}

function hasValidRequiredHeaders(matrix: string[][]): boolean {
  const nonEmpty = matrix.filter((r) => r.some((cell) => cell.trim() !== ''));
  const maxScan = Math.min(5, nonEmpty.length);
  for (let r = 0; r < maxScan; r++) {
    const map = resolveColumnMap(nonEmpty[r]);
    if (REQUIRED_ATTENDANCE_COLUMNS.every((c) => map[c] !== undefined)) {
      return true;
    }
  }
  return false;
}

/**
 * Parses CSV text cleanly even when Indonesian Excel exports semicolon-delimited CSV,
 * respecting quoted fields (so `;` inside `"notes"` does not split columns) and
 * preserving blank rows for exact physical line numbers.
 */
function parseFlexibleCsvMatrix(csvText: string): string[][] {
  const commaMatrix = parseDelimitedCsvMatrixPreservingBlankRows(csvText, ',');
  if (hasValidRequiredHeaders(commaMatrix)) {
    return commaMatrix;
  }
  const firstNonEmpty = commaMatrix.find((r) => r.some((cell) => cell.trim() !== ''));
  const hasSemicolonCandidate =
    (firstNonEmpty !== undefined && firstNonEmpty.length === 1 && firstNonEmpty[0].includes(';')) ||
    csvText.includes(';');
  if (hasSemicolonCandidate) {
    const semiMatrix = parseDelimitedCsvMatrixPreservingBlankRows(csvText, ';');
    if (hasValidRequiredHeaders(semiMatrix) || (firstNonEmpty && firstNonEmpty.length === 1)) {
      return semiMatrix;
    }
  }
  return commaMatrix;
}

export function parseAttendanceImportMatrix(
  matrix: string[][],
  knownEmployeeCodes?: Set<string>,
): AttendanceImportPreviewResult {
  const nonEmptyRows: Array<{ rowNumber: number; cells: string[] }> = [];
  for (let i = 0; i < matrix.length; i++) {
    const cells = matrix[i];
    if (cells.some((cell) => cell.trim() !== '')) {
      nonEmptyRows.push({ rowNumber: i + 1, cells });
    }
  }

  if (nonEmptyRows.length < 2) {
    return {
      headerError:
        'Berkas harus memiliki baris header dan minimal 1 baris data absensi.',
      rows: [],
    };
  }

  // Locate header row within the first 5 non-empty rows (allows optional metadata banner lines)
  let headerRowIdx = 0;
  let colMap = resolveColumnMap(nonEmptyRows[0].cells);
  const maxScan = Math.min(5, nonEmptyRows.length - 1);
  for (let r = 0; r < maxScan; r++) {
    const candidate = resolveColumnMap(nonEmptyRows[r].cells);
    if (REQUIRED_ATTENDANCE_COLUMNS.every((c) => candidate[c] !== undefined)) {
      headerRowIdx = r;
      colMap = candidate;
      break;
    }
  }

  const missingHeaders = REQUIRED_ATTENDANCE_COLUMNS.filter(
    (col) => colMap[col] === undefined,
  );
  if (missingHeaders.length > 0) {
    return {
      headerError: `Header wajib tidak ditemukan: ${missingHeaders.join(', ')}. Gunakan kolom employee_code (kode_karyawan), work_date (tanggal), dan check_in (jam_masuk).`,
      rows: [],
    };
  }

  const dataRows = nonEmptyRows.slice(headerRowIdx + 1);

  if (dataRows.length === 0) {
    return {
      headerError: 'Tidak ditemukan baris data absensi di bawah header.',
      rows: [],
    };
  }

  if (dataRows.length > ATTENDANCE_IMPORT_MAX_ROWS) {
    return {
      headerError: `Maksimal ${ATTENDANCE_IMPORT_MAX_ROWS.toLocaleString('id-ID')} baris absensi per sekali impor.`,
      rows: [],
    };
  }

  const checkEmployeeCodes = Boolean(knownEmployeeCodes && knownEmployeeCodes.size > 0);

  const rawParsed = dataRows.map(({ rowNumber, cells }) => {
    const getCell = (col: CanonicalAttendanceColumn): string => {
      const colIdx = colMap[col];
      return colIdx === undefined ? '' : (cells[colIdx] ?? '').trim();
    };

    const empCode = getCell('employee_code').toUpperCase();
    const workDate = normalizeWorkDateValue(getCell('work_date'));
    const checkIn = normalizeTimeValue(getCell('check_in'));
    const checkOut = normalizeTimeValue(getCell('check_out'));
    const notes = getCell('notes').slice(0, 500);

    return { rowNumber, empCode, workDate, checkIn, checkOut, notes };
  });

  // Detect duplicate (employee_code, work_date) pairs within the same uploaded file
  const pairRowNumbers = new Map<string, number[]>();
  for (const item of rawParsed) {
    if (item.empCode && item.workDate && isValidIsoCalendarDate(item.workDate)) {
      const key = `${item.empCode}|${item.workDate}`;
      const list = pairRowNumbers.get(key) ?? [];
      list.push(item.rowNumber);
      pairRowNumbers.set(key, list);
    }
  }

  const parsed: ParsedAttendanceImportRow[] = rawParsed.map((item) => {
    const { rowNumber, empCode, workDate, checkIn, checkOut, notes } = item;
    const dupRows =
      empCode && workDate && isValidIsoCalendarDate(workDate)
        ? pairRowNumbers.get(`${empCode}|${workDate}`)
        : undefined;

    let reason: string | null = null;
    if (!empCode) {
      reason = 'Kode karyawan wajib diisi.';
    } else if (checkEmployeeCodes && !knownEmployeeCodes!.has(empCode)) {
      reason = `Kode karyawan ${empCode} tidak ditemukan di perusahaan aktif.`;
    } else if (!workDate || !isValidIsoCalendarDate(workDate)) {
      reason = 'Tanggal kerja tidak valid (gunakan format YYYY-MM-DD).';
    } else if (dupRows && dupRows.length > 1) {
      reason = `Duplikat dalam berkas untuk ${empCode} pada ${workDate} (baris ${dupRows.join(', ')}).`;
    } else if (!checkIn || !isValidTime24h(checkIn)) {
      reason = 'Jam masuk tidak valid (gunakan format 24 jam HH:mm).';
    } else if (checkOut && !isValidTime24h(checkOut)) {
      reason = 'Jam pulang tidak valid (gunakan format 24 jam HH:mm).';
    } else if (checkOut && timeToSeconds(checkOut) < timeToSeconds(checkIn)) {
      reason = 'Jam pulang tidak boleh lebih awal dari jam masuk.';
    }

    return {
      rowNumber,
      employee_code: empCode,
      work_date: workDate,
      check_in: checkIn,
      check_out: checkOut,
      notes,
      valid: reason === null,
      reason,
    };
  });

  return { headerError: null, rows: parsed };
}

export function parseAttendanceImportCsv(
  csvText: string,
  knownEmployeeCodes?: Set<string>,
): AttendanceImportPreviewResult {
  const matrix = parseFlexibleCsvMatrix(csvText);
  return parseAttendanceImportMatrix(matrix, knownEmployeeCodes);
}

export async function parseAttendanceImportXlsx(
  bytes: Uint8Array,
  knownEmployeeCodes?: Set<string>,
): Promise<AttendanceImportPreviewResult> {
  try {
    const matrix = await parseXlsxMatrix(bytes);
    return parseAttendanceImportMatrix(matrix, knownEmployeeCodes);
  } catch (err) {
    return {
      headerError:
        err instanceof Error
          ? err.message
          : 'Gagal membaca berkas Excel (.xlsx). Pastikan format berkas valid.',
      rows: [],
    };
  }
}

export async function parseAttendanceImportFile(
  file: File,
  knownEmployeeCodes?: Set<string>,
): Promise<AttendanceImportPreviewResult> {
  const lowerName = file.name.toLowerCase();
  const isXlsx =
    lowerName.endsWith('.xlsx') ||
    file.type ===
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
  const isCsv = lowerName.endsWith('.csv') || file.type === 'text/csv';

  if (!isXlsx && !isCsv) {
    return {
      headerError: 'Format berkas tidak didukung. Unggah berkas .csv atau .xlsx.',
      rows: [],
    };
  }

  if (isXlsx) {
    if (file.size > ATTENDANCE_IMPORT_MAX_XLSX_BYTES) {
      return {
        headerError: 'Ukuran berkas Excel (.xlsx) maksimal 2 MB.',
        rows: [],
      };
    }
    const buf = await file.arrayBuffer();
    return parseAttendanceImportXlsx(new Uint8Array(buf), knownEmployeeCodes);
  }

  if (file.size > ATTENDANCE_IMPORT_MAX_CSV_BYTES) {
    return {
      headerError: 'Ukuran berkas CSV maksimal 1 MB.',
      rows: [],
    };
  }

  const text = await file.text();
  return parseAttendanceImportCsv(text, knownEmployeeCodes);
}

const SAMPLE_ATTENDANCE_ROWS: Record<string, string>[] = [
  {
    employee_code: 'PI-001',
    work_date: '2026-03-02',
    check_in: '07:55',
    check_out: '17:05',
    notes: 'Hadir tepat waktu',
  },
  {
    employee_code: 'PI-002',
    work_date: '2026-03-02',
    check_in: '08:35',
    check_out: '17:00',
    notes: 'Terlambat lalu lintas',
  },
  {
    employee_code: 'PI-003',
    work_date: '2026-03-02',
    check_in: '08:00',
    check_out: '',
    notes: 'Belum check-out',
  },
];

export function buildAttendanceTemplateCsv(): string {
  return buildSafeCsv([...ATTENDANCE_TEMPLATE_COLUMNS], SAMPLE_ATTENDANCE_ROWS);
}

export function buildAttendanceTemplateXlsx(): Uint8Array {
  return buildSafeXlsxBytes(
    'Template Absensi',
    ATTENDANCE_TEMPLATE_COLUMNS.map((key) => ({ key, label: key })),
    SAMPLE_ATTENDANCE_ROWS,
  );
}
