import { jsPDF } from 'jspdf';
import { formatCurrency } from '@/lib/format';

export interface PdfReportColumn {
  key: string;
  label: string;
  isCurrency?: boolean;
  align?: 'left' | 'right';
}

export interface PdfReportOptions {
  title: string;
  subtitle: string;
  companyLabel: string;
  currency: string;
  columns: PdfReportColumn[];
  rows: Record<string, unknown>[];
}

function formatPdfCell(
  raw: unknown,
  col: PdfReportColumn,
  row: Record<string, unknown>,
  fallbackCurrency: string,
): string {
  if (raw === null || raw === undefined || raw === '') return '—';
  if (typeof raw === 'boolean') return raw ? 'Ya' : 'Tidak';
  if (col.isCurrency && typeof raw === 'number') {
    const rowCurrency =
      typeof row.currency === 'string' && row.currency.trim()
        ? row.currency
        : fallbackCurrency;
    return formatCurrency(raw, rowCurrency);
  }
  if (typeof raw === 'number') {
    return new Intl.NumberFormat('id-ID').format(raw);
  }
  return String(raw);
}

/**
 * Generates a landscape A4 PDF report with automatic pagination, repeating headers,
 * column width balancing, and academic simulation disclaimer.
 */
export function buildReportPdfDoc(opts: PdfReportOptions): jsPDF {
  const doc = new jsPDF({ unit: 'mm', format: 'a4', orientation: 'landscape' });
  const pageW = 297;
  const pageH = 210;
  const marginX = 12;
  const usableW = pageW - marginX * 2;
  const colCount = Math.max(1, opts.columns.length);
  const colW = usableW / colCount;

  const drawHeader = (pageNum: number) => {
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(13);
    doc.setTextColor(19, 34, 46); // Prussian Deep (#13222E)
    doc.text(`PeopleInsight — ${opts.title}`, marginX, 14);

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8.5);
    doc.setTextColor(78, 100, 112); // Muted Slate (#4E6470)
    doc.text(`${opts.companyLabel} · ${opts.subtitle}`, marginX, 19.5);
    doc.text(`Halaman ${pageNum}`, pageW - marginX, 14, { align: 'right' });

    doc.setDrawColor(220, 228, 226); // Border (#DCE4E2)
    doc.line(marginX, 22, pageW - marginX, 22);

    // Table header bar
    const yHead = 26;
    doc.setFillColor(19, 34, 46); // Prussian Deep (#13222E)
    doc.rect(marginX, yHead, usableW, 7.5, 'F');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7.5);
    doc.setTextColor(255, 255, 255);
    opts.columns.forEach((col, i) => {
      const x = marginX + i * colW + (col.align === 'right' ? colW - 1.5 : 1.5);
      const label = doc.splitTextToSize(col.label, colW - 3)[0] ?? col.label;
      doc.text(label, x, yHead + 5, { align: col.align === 'right' ? 'right' : 'left' });
    });

    // Footer disclaimer
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.5);
    doc.setTextColor(120, 130, 122);
    doc.text(
      `SIMULASI - BUKAN DOKUMEN PAJAK/BANK RIIL · Total baris: ${opts.rows.length} · Bebas NIK & koordinat GPS mentah`,
      marginX,
      pageH - 8,
    );
  };

  let pageNum = 1;
  drawHeader(pageNum);
  let y = 37;
  const rowH = 6.5;

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.5);

  if (opts.rows.length === 0) {
    doc.setTextColor(89, 103, 93);
    doc.text('Tidak ada data pada rentang dan filter yang dipilih.', marginX, y + 4);
    return doc;
  }

  for (let rIdx = 0; rIdx < opts.rows.length; rIdx++) {
    if (y + rowH > pageH - 14) {
      doc.addPage('a4', 'landscape');
      pageNum++;
      drawHeader(pageNum);
      y = 37;
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(7.5);
    }

    if (rIdx % 2 === 1) {
      doc.setFillColor(246, 245, 240);
      doc.rect(marginX, y - 4, usableW, rowH, 'F');
    }

    const row = opts.rows[rIdx];
    doc.setTextColor(22, 34, 27);
    opts.columns.forEach((col, ci) => {
      const formatted = formatPdfCell(row[col.key], col, row, opts.currency);
      const clipped = doc.splitTextToSize(formatted, Math.max(8, colW - 3))[0] ?? formatted;
      const x = marginX + ci * colW + (col.align === 'right' ? colW - 1.5 : 1.5);
      doc.text(clipped, x, y, { align: col.align === 'right' ? 'right' : 'left' });
    });

    y += rowH;
  }

  return doc;
}

export function triggerReportPdfDownload(filename: string, opts: PdfReportOptions) {
  const doc = buildReportPdfDoc(opts);
  doc.save(filename.endsWith('.pdf') ? filename : `${filename}.pdf`);
}
