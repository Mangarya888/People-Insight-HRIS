/**
 * Zero-dependency standards-compliant OOXML (.xlsx) generator for PeopleInsight HRIS (Rp0 budget).
 * Produces a valid ZIP archive containing Office Open XML parts compatible with
 * Microsoft Excel, LibreOffice Calc, and Google Sheets.
 *
 * Security: neutralizes leading formula characters (=, +, -, @, tab, CR) on string cells
 * and properly XML-escapes all inline strings.
 */

const CRC32_TABLE = (() => {
  const tbl = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let k = 0; k < 8; k++) {
      c = (c & 1) !== 0 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    tbl[i] = c >>> 0;
  }
  return tbl;
})();

function crc32(bytes: Uint8Array): number {
  let c = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) {
    c = CRC32_TABLE[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function stripXmlControlChars(text: string): string {
  let out = '';
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i);
    if (code === 0x09 || code === 0x0a || code === 0x0d || code >= 0x20) {
      out += text[i];
    }
  }
  return out;
}

function xmlEscape(text: string): string {
  return stripXmlControlChars(text)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

export function sanitizeXlsxString(value: unknown): string {
  if (value === null || value === undefined) return '';
  const str = String(value);
  if (/^[=+\-@\t\r]/.test(str)) {
    return `'${str}`;
  }
  return str;
}

function colLetter(colIdxZeroBased: number): string {
  let n = colIdxZeroBased + 1;
  let out = '';
  while (n > 0) {
    const rem = (n - 1) % 26;
    out = String.fromCharCode(65 + rem) + out;
    n = Math.floor((n - 1) / 26);
  }
  return out;
}

function sanitizeSheetName(name: string): string {
  const cleaned = name.replace(/[\\/?*[\]:]/g, ' ').trim();
  return (cleaned || 'Laporan').slice(0, 31);
}

interface ZipEntry {
  name: string;
  data: Uint8Array;
}

function buildZipStore(entries: ZipEntry[]): Uint8Array {
  const enc = new TextEncoder();
  const localParts: Uint8Array[] = [];
  const centralParts: Uint8Array[] = [];
  let offset = 0;

  for (const entry of entries) {
    const nameBytes = enc.encode(entry.name);
    const data = entry.data;
    const crc = crc32(data);

    const localHeader = new Uint8Array(30 + nameBytes.length);
    const lv = new DataView(localHeader.buffer);
    lv.setUint32(0, 0x04034b50, true); // Local file header signature
    lv.setUint16(4, 20, true); // Version needed (2.0)
    lv.setUint16(6, 0x0800, true); // UTF-8 flag
    lv.setUint16(8, 0, true); // Compression: store
    lv.setUint16(10, 0, true); // Mod time
    lv.setUint16(12, 0x5921, true); // Mod date
    lv.setUint32(14, crc, true);
    lv.setUint32(18, data.length, true);
    lv.setUint32(22, data.length, true);
    lv.setUint16(26, nameBytes.length, true);
    lv.setUint16(28, 0, true);
    localHeader.set(nameBytes, 30);

    localParts.push(localHeader, data);

    const centralHeader = new Uint8Array(46 + nameBytes.length);
    const cv = new DataView(centralHeader.buffer);
    cv.setUint32(0, 0x02014b50, true); // Central dir signature
    cv.setUint16(4, 20, true); // Version made by
    cv.setUint16(6, 20, true); // Version needed
    cv.setUint16(8, 0x0800, true); // UTF-8 flag
    cv.setUint16(10, 0, true); // Store
    cv.setUint16(12, 0, true);
    cv.setUint16(14, 0x5921, true);
    cv.setUint32(16, crc, true);
    cv.setUint32(20, data.length, true);
    cv.setUint32(24, data.length, true);
    cv.setUint16(28, nameBytes.length, true);
    cv.setUint16(30, 0, true);
    cv.setUint16(32, 0, true);
    cv.setUint16(34, 0, true);
    cv.setUint16(36, 0, true);
    cv.setUint32(38, 0, true);
    cv.setUint32(42, offset, true);
    centralHeader.set(nameBytes, 46);

    centralParts.push(centralHeader);
    offset += localHeader.length + data.length;
  }

  const centralSize = centralParts.reduce((sum, p) => sum + p.length, 0);
  const eocd = new Uint8Array(22);
  const ev = new DataView(eocd.buffer);
  ev.setUint32(0, 0x06054b50, true); // EOCD signature
  ev.setUint16(4, 0, true);
  ev.setUint16(6, 0, true);
  ev.setUint16(8, entries.length, true);
  ev.setUint16(10, entries.length, true);
  ev.setUint32(12, centralSize, true);
  ev.setUint32(16, offset, true);
  ev.setUint16(20, 0, true);

  const totalLen = offset + centralSize + eocd.length;
  const out = new Uint8Array(totalLen);
  let pos = 0;
  for (const p of localParts) {
    out.set(p, pos);
    pos += p.length;
  }
  for (const p of centralParts) {
    out.set(p, pos);
    pos += p.length;
  }
  out.set(eocd, pos);
  return out;
}

export interface XlsxColumn {
  key: string;
  label: string;
}

export function buildSafeXlsxBytes(
  sheetName: string,
  columns: XlsxColumn[],
  rows: Record<string, unknown>[],
  metadataLines: string[] = [],
): Uint8Array {
  const safeSheet = xmlEscape(sanitizeSheetName(sheetName));
  const enc = new TextEncoder();

  // Compute readable column widths based on header & sample values
  const colWidths = columns.map((col) => {
    let maxLen = col.label.length;
    for (const r of rows.slice(0, 200)) {
      const val = r[col.key];
      const len = val === null || val === undefined ? 1 : String(val).length;
      if (len > maxLen) maxLen = len;
    }
    return Math.min(44, Math.max(12, maxLen + 3));
  });

  const colsXml = colWidths
    .map((w, i) => `<col min="${i + 1}" max="${i + 1}" width="${w}" customWidth="1"/>`)
    .join('');

  const rowXmls: string[] = [];
  let rowIdx = 1;

  for (const line of metadataLines) {
    const safeMeta = xmlEscape(sanitizeXlsxString(line));
    rowXmls.push(
      `<row r="${rowIdx}"><c r="A${rowIdx}" t="inlineStr" s="2"><is><t>${safeMeta}</t></is></c></row>`,
    );
    rowIdx++;
  }

  // Header row (bold Forest Green styled via s="1")
  const headerCells = columns
    .map((col, ci) => {
      const ref = `${colLetter(ci)}${rowIdx}`;
      return `<c r="${ref}" t="inlineStr" s="1"><is><t>${xmlEscape(sanitizeXlsxString(col.label))}</t></is></c>`;
    })
    .join('');
  rowXmls.push(`<row r="${rowIdx}">${headerCells}</row>`);
  rowIdx++;

  // Data rows (preserve numeric types cleanly for Excel formulas/sums)
  for (const row of rows) {
    const cells = columns
      .map((col, ci) => {
        const ref = `${colLetter(ci)}${rowIdx}`;
        const raw = row[col.key];
        if (raw === null || raw === undefined || raw === '') {
          return `<c r="${ref}" t="inlineStr"><is><t></t></is></c>`;
        }
        if (typeof raw === 'number' && Number.isFinite(raw)) {
          return `<c r="${ref}" t="n"><v>${raw}</v></c>`;
        }
        if (typeof raw === 'boolean') {
          return `<c r="${ref}" t="inlineStr"><is><t>${raw ? 'Ya' : 'Tidak'}</t></is></c>`;
        }
        return `<c r="${ref}" t="inlineStr"><is><t>${xmlEscape(sanitizeXlsxString(raw))}</t></is></c>`;
      })
      .join('');
    rowXmls.push(`<row r="${rowIdx}">${cells}</row>`);
    rowIdx++;
  }

  const contentTypesXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  <Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>
  <Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>
  <Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>
</Types>`;

  const relsXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>
</Relationships>`;

  const workbookXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
  <sheets><sheet name="${safeSheet}" sheetId="1" r:id="rId1"/></sheets>
</workbook>`;

  const workbookRelsXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/>
  <Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>
</Relationships>`;

  const stylesXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
  <fonts count="3">
    <font><sz val="10"/><name val="Calibri"/></font>
    <font><b/><sz val="10"/><color rgb="FFFFFFFF"/><name val="Calibri"/></font>
    <font><i/><sz val="9"/><color rgb="FF59675D"/><name val="Calibri"/></font>
  </fonts>
  <fills count="3">
    <fill><patternFill patternType="none"/></fill>
    <fill><patternFill patternType="gray125"/></fill>
    <fill><patternFill patternType="solid"><fgColor rgb="FF1C3829"/><bgColor indexed="64"/></patternFill></fill>
  </fills>
  <borders count="2">
    <border><left/><right/><top/><bottom/><diagonal/></border>
    <border><left/><right/><top/><bottom style="thin"><color rgb="FFD0D5CD"/></bottom><diagonal/></border>
  </borders>
  <cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>
  <cellXfs count="3">
    <xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>
    <xf numFmtId="0" fontId="1" fillId="2" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1"/>
    <xf numFmtId="0" fontId="2" fillId="0" borderId="0" xfId="0" applyFont="1"/>
  </cellXfs>
</styleSheet>`;

  const sheetXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
  <cols>${colsXml}</cols>
  <sheetData>${rowXmls.join('')}</sheetData>
</worksheet>`;

  return buildZipStore([
    { name: '[Content_Types].xml', data: enc.encode(contentTypesXml) },
    { name: '_rels/.rels', data: enc.encode(relsXml) },
    { name: 'xl/workbook.xml', data: enc.encode(workbookXml) },
    { name: 'xl/_rels/workbook.xml.rels', data: enc.encode(workbookRelsXml) },
    { name: 'xl/styles.xml', data: enc.encode(stylesXml) },
    { name: 'xl/worksheets/sheet1.xml', data: enc.encode(sheetXml) },
  ]);
}

export function triggerXlsxDownload(filename: string, bytes: Uint8Array) {
  const safeBytes = new Uint8Array(bytes);
  const blob = new Blob([safeBytes], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename.endsWith('.xlsx') ? filename : `${filename}.xlsx`;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  if (typeof URL.revokeObjectURL === 'function') {
    URL.revokeObjectURL(url);
  }
}

// ============================================================================
// Zero-Dependency OOXML (.xlsx) Reader
// Supports STORED (method 0) and DEFLATE (method 8 via Web DecompressionStream),
// sharedStrings, inlineStr, formula strings, sparse cell coordinates, and Excel
// serial date/time formatting.
// ============================================================================

function xmlUnescape(text: string): string {
  return text
    .replace(/&#x([0-9a-fA-F]+);/g, (_m, hex: string) =>
      String.fromCodePoint(Number.parseInt(hex, 16)),
    )
    .replace(/&#(\d+);/g, (_m, dec: string) =>
      String.fromCodePoint(Number.parseInt(dec, 10)),
    )
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&');
}

function colRefToZeroBasedIndex(ref: string): number {
  const letters = ref.replace(/\d+$/g, '').toUpperCase();
  let col = 0;
  for (let i = 0; i < letters.length; i++) {
    col = col * 26 + (letters.charCodeAt(i) - 64);
  }
  return Math.max(0, col - 1);
}

async function inflateRawBytes(compressed: Uint8Array): Promise<Uint8Array> {
  if (typeof DecompressionStream === 'undefined') {
    throw new Error(
      'Browser/runtime tidak mendukung dekompresi .xlsx terkompresi. Gunakan format CSV atau perbarui browser.',
    );
  }
  const stream = new Blob([new Uint8Array(compressed)])
    .stream()
    .pipeThrough(new DecompressionStream('deflate-raw'));
  const buf = await new Response(stream).arrayBuffer();
  return new Uint8Array(buf);
}

async function unzipOoxmlEntries(bytes: Uint8Array): Promise<Map<string, Uint8Array>> {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const decoder = new TextDecoder('utf-8');
  const entries = new Map<string, Uint8Array>();

  // Locate End of Central Directory (EOCD) signature 0x06054b50 from end of archive
  let eocdOffset = -1;
  const minOffset = Math.max(0, bytes.byteLength - 65557);
  for (let i = bytes.byteLength - 22; i >= minOffset; i--) {
    if (view.getUint32(i, true) === 0x06054b50) {
      eocdOffset = i;
      break;
    }
  }
  if (eocdOffset < 0) {
    throw new Error('Berkas .xlsx tidak valid atau rusak (signature ZIP tidak ditemukan).');
  }

  const totalEntries = view.getUint16(eocdOffset + 10, true);
  const centralDirOffset = view.getUint32(eocdOffset + 16, true);
  let ptr = centralDirOffset;

  for (let idx = 0; idx < totalEntries; idx++) {
    if (ptr + 46 > bytes.byteLength || view.getUint32(ptr, true) !== 0x02014b50) {
      break;
    }
    const method = view.getUint16(ptr + 10, true);
    const compressedSize = view.getUint32(ptr + 20, true);
    const nameLen = view.getUint16(ptr + 28, true);
    const extraLen = view.getUint16(ptr + 30, true);
    const commentLen = view.getUint16(ptr + 32, true);
    const localHeaderOffset = view.getUint32(ptr + 42, true);
    const name = decoder.decode(bytes.subarray(ptr + 46, ptr + 46 + nameLen));
    ptr += 46 + nameLen + extraLen + commentLen;

    if (
      localHeaderOffset + 30 > bytes.byteLength ||
      view.getUint32(localHeaderOffset, true) !== 0x04034b50
    ) {
      continue;
    }
    const localNameLen = view.getUint16(localHeaderOffset + 26, true);
    const localExtraLen = view.getUint16(localHeaderOffset + 28, true);
    const dataStart = localHeaderOffset + 30 + localNameLen + localExtraLen;
    const rawSlice = bytes.subarray(dataStart, dataStart + compressedSize);

    if (method === 0) {
      entries.set(name, rawSlice);
    } else if (method === 8) {
      entries.set(name, await inflateRawBytes(rawSlice));
    }
  }

  return entries;
}

function parseSharedStringsXml(xml: string): string[] {
  const shared: string[] = [];
  const siRegex = /<si\b[^>]*>([\s\S]*?)<\/si>/g;
  const tRegex = /<t\b[^>]*>([\s\S]*?)<\/t>/g;
  let siMatch: RegExpExecArray | null;
  while ((siMatch = siRegex.exec(xml)) !== null) {
    let text = '';
    let tMatch: RegExpExecArray | null;
    tRegex.lastIndex = 0;
    while ((tMatch = tRegex.exec(siMatch[1])) !== null) {
      text += xmlUnescape(tMatch[1]);
    }
    shared.push(text);
  }
  return shared;
}

type ExcelStyleKind = 'none' | 'date' | 'time' | 'datetime';

function classifyNumFmtCode(code: string): ExcelStyleKind {
  const cleaned = code.replace(/"[^"]*"/g, '').replace(/\[[^\]]*\]/g, '').toLowerCase();
  const hasDate = /[yd]/.test(cleaned);
  const hasTime = /[hs]/.test(cleaned);
  if (hasDate && hasTime) return 'datetime';
  if (hasDate) return 'date';
  if (hasTime) return 'time';
  return 'none';
}

function parseStylesXml(xml: string): ExcelStyleKind[] {
  const customFmtKinds = new Map<number, ExcelStyleKind>();
  const numFmtRegex = /<numFmt\b[^>]*numFmtId="(\d+)"[^>]*formatCode="([^"]*)"/g;
  let m: RegExpExecArray | null;
  while ((m = numFmtRegex.exec(xml)) !== null) {
    customFmtKinds.set(Number(m[1]), classifyNumFmtCode(xmlUnescape(m[2])));
  }

  const cellXfsMatch = /<cellXfs\b[^>]*>([\s\S]*?)<\/cellXfs>/.exec(xml);
  if (!cellXfsMatch) return [];

  const kinds: ExcelStyleKind[] = [];
  const xfRegex = /<xf\b([^>]*)\/?>/g;
  while ((m = xfRegex.exec(cellXfsMatch[1])) !== null) {
    const numFmtMatch = /numFmtId="(\d+)"/.exec(m[1]);
    const id = numFmtMatch ? Number(numFmtMatch[1]) : 0;
    if (customFmtKinds.has(id)) {
      kinds.push(customFmtKinds.get(id)!);
    } else if (id >= 14 && id <= 17) {
      kinds.push('date');
    } else if ((id >= 18 && id <= 21) || (id >= 45 && id <= 47)) {
      kinds.push('time');
    } else if (id === 22) {
      kinds.push('datetime');
    } else {
      kinds.push('none');
    }
  }
  return kinds;
}

export function formatExcelSerialDate(serial: number): string {
  // Excel epoch: 1899-12-30 (accounts for Excel's historic 1900 leap-year bug)
  const wholeDays = Math.floor(serial);
  const utcMs = Date.UTC(1899, 11, 30) + wholeDays * 86_400_000;
  return new Date(utcMs).toISOString().slice(0, 10);
}

export function formatExcelSerialTime(fraction: number): string {
  const frac = ((fraction % 1) + 1) % 1;
  const totalSeconds = Math.round(frac * 86_400) % 86_400;
  const hh = Math.floor(totalSeconds / 3600);
  const mm = Math.floor((totalSeconds % 3600) / 60);
  const ss = totalSeconds % 60;
  const pad = (n: number) => String(n).padStart(2, '0');
  return ss === 0 ? `${pad(hh)}:${pad(mm)}` : `${pad(hh)}:${pad(mm)}:${pad(ss)}`;
}

function resolveFirstSheetPath(entries: Map<string, Uint8Array>, decoder: TextDecoder): string {
  const workbookBytes = entries.get('xl/workbook.xml');
  const relsBytes = entries.get('xl/_rels/workbook.xml.rels');
  if (workbookBytes && relsBytes) {
    const wbXml = decoder.decode(workbookBytes);
    const relsXml = decoder.decode(relsBytes);
    const sheetMatch = /<sheet\b[^>]*r:id="([^"]+)"/.exec(wbXml);
    if (sheetMatch) {
      const targetRegex = new RegExp(
        `<Relationship\\b[^>]*Id="${sheetMatch[1]}"[^>]*Target="([^"]+)"`,
      );
      const targetMatch = targetRegex.exec(relsXml);
      if (targetMatch) {
        const cleaned = targetMatch[1].replace(/^\/+/, '');
        const resolved = cleaned.startsWith('xl/') ? cleaned : `xl/${cleaned}`;
        if (entries.has(resolved)) return resolved;
      }
    }
  }
  if (entries.has('xl/worksheets/sheet1.xml')) {
    return 'xl/worksheets/sheet1.xml';
  }
  for (const key of entries.keys()) {
    if (/^xl\/worksheets\/sheet\d+\.xml$/i.test(key)) {
      return key;
    }
  }
  throw new Error('Lembar kerja (worksheet) tidak ditemukan di dalam berkas .xlsx.');
}

/**
 * Parse the first worksheet of an OOXML `.xlsx` file into a 2D string matrix.
 */
export async function parseXlsxMatrix(bytes: Uint8Array): Promise<string[][]> {
  const entries = await unzipOoxmlEntries(bytes);
  const decoder = new TextDecoder('utf-8');

  const sharedStringsBytes = entries.get('xl/sharedStrings.xml');
  const sharedStrings = sharedStringsBytes
    ? parseSharedStringsXml(decoder.decode(sharedStringsBytes))
    : [];

  const stylesBytes = entries.get('xl/styles.xml');
  const styleKinds = stylesBytes ? parseStylesXml(decoder.decode(stylesBytes)) : [];

  const sheetPath = resolveFirstSheetPath(entries, decoder);
  const sheetXml = decoder.decode(entries.get(sheetPath)!);

  const matrix: string[][] = [];
  const rowRegex = /<row\b[^>]*>([\s\S]*?)<\/row>/g;
  const cellRegex = /<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g;

  let rowMatch: RegExpExecArray | null;
  while ((rowMatch = rowRegex.exec(sheetXml)) !== null) {
    const rowCells: string[] = [];
    let fallbackCol = 0;
    cellRegex.lastIndex = 0;
    let cellMatch: RegExpExecArray | null;

    while ((cellMatch = cellRegex.exec(rowMatch[1])) !== null) {
      const attrs = cellMatch[1];
      const inner = cellMatch[2] ?? '';
      const refMatch = /\br="([A-Za-z]+\d+)"/.exec(attrs);
      const colIdx = refMatch ? colRefToZeroBasedIndex(refMatch[1]) : fallbackCol;
      fallbackCol = colIdx + 1;

      while (rowCells.length <= colIdx) {
        rowCells.push('');
      }

      const typeMatch = /\bt="([^"]+)"/.exec(attrs);
      const cellType = typeMatch ? typeMatch[1] : 'n';
      const styleMatch = /\bs="(\d+)"/.exec(attrs);
      const styleIdx = styleMatch ? Number(styleMatch[1]) : -1;
      const styleKind: ExcelStyleKind =
        styleIdx >= 0 && styleIdx < styleKinds.length ? styleKinds[styleIdx] : 'none';

      let value = '';
      if (cellType === 'inlineStr') {
        const tRegex = /<t\b[^>]*>([\s\S]*?)<\/t>/g;
        let tMatch: RegExpExecArray | null;
        while ((tMatch = tRegex.exec(inner)) !== null) {
          value += xmlUnescape(tMatch[1]);
        }
      } else {
        const vMatch = /<v\b[^>]*>([\s\S]*?)<\/v>/.exec(inner);
        const rawVal = vMatch ? xmlUnescape(vMatch[1]) : '';
        if (cellType === 's') {
          const sIdx = Number.parseInt(rawVal, 10);
          value = Number.isFinite(sIdx) && sIdx >= 0 ? (sharedStrings[sIdx] ?? '') : '';
        } else if (cellType === 'b') {
          value = rawVal === '1' ? 'TRUE' : 'FALSE';
        } else if (cellType === 'str' || cellType === 'e') {
          value = rawVal;
        } else {
          // Numeric cell: convert Excel date/time serials when styled as date/time
          const num = Number(rawVal);
          if (rawVal !== '' && Number.isFinite(num)) {
            if (styleKind === 'date' && num >= 1) {
              value = formatExcelSerialDate(num);
            } else if (styleKind === 'time') {
              value = formatExcelSerialTime(num);
            } else if (styleKind === 'datetime' && num >= 1) {
              value = `${formatExcelSerialDate(num)} ${formatExcelSerialTime(num)}`;
            } else {
              value = rawVal;
            }
          } else {
            value = rawVal;
          }
        }
      }

      rowCells[colIdx] = value;
    }

    if (rowCells.some((cell) => cell.trim() !== '')) {
      matrix.push(rowCells);
    }
  }

  return matrix;
}
