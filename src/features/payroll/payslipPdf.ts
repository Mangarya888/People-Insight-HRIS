import { jsPDF } from 'jspdf';
import { formatCurrency, formatDateID } from '@/lib/format';
import type {
  EmployeePayslip,
  PayrollRecordLineItem,
  PayrollStatutoryBreakdown,
} from '@/types/domain';

// Official Prussian & Celadon palette (RGB)
const PRUSSIAN_INK: [number, number, number] = [19, 34, 46]; // #13222E
const TEAL_PRIMARY: [number, number, number] = [47, 102, 96]; // #2F6660
const CELADON_ACCENT: [number, number, number] = [152, 196, 186]; // #98C4BA
const CELADON_WATERMARK: [number, number, number] = [220, 234, 231]; // soft #98C4BA tint
const PURE_WHITE: [number, number, number] = [255, 255, 255];
const SLATE_MUTED: [number, number, number] = [101, 124, 135]; // #657C87
const BORDER_SUBTLE: [number, number, number] = [220, 228, 226]; // #DCE4E2
const DANGER_INK: [number, number, number] = [153, 27, 27]; // #991B1B
const SURFACE_TINT: [number, number, number] = [244, 247, 246]; // #F4F7F6

export const PAYSLIP_SIMULATION_DISCLAIMER =
  'SIMULASI - BUKAN DOKUMEN PAJAK/BANK RIIL';

export function buildPayslipPdfDoc(
  slip: EmployeePayslip,
  currency = 'IDR',
  breakdown?: PayrollStatutoryBreakdown | null,
  lineItems?: PayrollRecordLineItem[],
): jsPDF {
  const iso = (currency || 'IDR').toUpperCase();
  const doc = new jsPDF({ unit: 'mm', format: 'a4' });
  const customItems = Array.isArray(lineItems) ? lineItems : [];
  const customEarnings = customItems.filter((item) => item.category === 'earning');
  const customDeductions = customItems.filter((item) => item.category === 'deduction');
  const rowStep = customItems.length > 6 ? 5.5 : 6.5;

  const ensureSpace = (currentY: number, neededMm: number): number => {
    if (currentY + neededMm <= 262) return currentY;
    doc.addPage();
    return 20;
  };

  // Top Prussian & Celadon accent banner
  doc.setFillColor(...PRUSSIAN_INK);
  doc.rect(0, 0, 210, 6, 'F');
  doc.setFillColor(...TEAL_PRIMARY);
  doc.rect(0, 6, 210, 2, 'F');

  // Subtle watermark SIMULASI
  doc.setTextColor(...CELADON_WATERMARK);
  doc.setFontSize(46);
  doc.setFont('helvetica', 'bold');
  doc.text('SIMULASI', 105, 152, { align: 'center', angle: 35 });

  // Geometric BrandLogo Vector Emblem (Prussian badge + Celadon people node + rising insight bars)
  doc.setFillColor(...PRUSSIAN_INK);
  doc.setDrawColor(...TEAL_PRIMARY);
  doc.setLineWidth(0.35);
  doc.roundedRect(20, 15.5, 11, 11, 2.2, 2.2, 'FD');

  doc.setFillColor(...CELADON_ACCENT);
  doc.circle(23.1, 18.7, 0.8, 'F');
  doc.roundedRect(22.35, 20.3, 1.5, 4.1, 0.5, 0.5, 'F');

  doc.setFillColor(...PURE_WHITE);
  doc.roundedRect(24.75, 19.3, 1.5, 5.1, 0.5, 0.5, 'F');
  doc.roundedRect(27.15, 17.6, 1.5, 6.8, 0.5, 0.5, 'F');

  // Header
  doc.setTextColor(...PRUSSIAN_INK);
  doc.setFontSize(17);
  doc.setFont('helvetica', 'bold');
  doc.text('PeopleInsight - Slip Gaji (SIMULASI)', 34, 22.5);

  doc.setFontSize(9);
  doc.setFont('helvetica', 'normal');
  doc.setTextColor(...SLATE_MUTED);
  doc.text(
    `${PAYSLIP_SIMULATION_DISCLAIMER} (${iso}) | Non-filing & tanpa transfer bank riil.`,
    34,
    29,
  );

  doc.setDrawColor(...BORDER_SUBTLE);
  doc.line(20, 35, 190, 35);

  // Employee Snapshot Metadata (synthetic only, no NIK/bank account)
  doc.setTextColor(...PRUSSIAN_INK);
  doc.setFontSize(10);
  doc.setFont('helvetica', 'normal');
  doc.text(`Nama Karyawan : ${slip.name_snapshot}`, 20, 44);
  doc.text(`Kode Karyawan : ${slip.employee_code_snapshot}`, 20, 50.5);
  doc.text(`Departemen    : ${slip.department_name_snapshot}`, 20, 57);
  doc.text(
    `Periode       : ${formatDateID(slip.period_start)} – ${formatDateID(slip.period_end)}`,
    20,
    63.5,
  );
  doc.text(
    `Status Bayar  : ${slip.payment_status === 'paid' ? 'Dibayar (Simulasi)' : 'Belum dibayar'}`,
    20,
    70,
  );

  let y = 76;
  if (breakdown) {
    const pct = (Number(breakdown.prorata_factor) * 100).toFixed(1);
    doc.setTextColor(...TEAL_PRIMARY);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(9.5);
    doc.text(
      `Prorata Kontrak: ${breakdown.active_contract_days}/${breakdown.total_period_days} hari (${pct}%) | Yurisdiksi: ${breakdown.country_code}`,
      20,
      y,
    );
    y += 5;
  }

  doc.setDrawColor(...BORDER_SUBTLE);
  doc.line(20, y, 190, y);
  y += 8;

  // Earnings Breakdown
  doc.setTextColor(...TEAL_PRIMARY);
  doc.setFontSize(9.5);
  doc.setFont('helvetica', 'bold');
  doc.text('PENDAPATAN (EARNINGS)', 20, y);
  y += 6.5;

  const earningRows: [string, string][] = [
    ['Gaji Pokok', formatCurrency(slip.base_salary, iso)],
    ['Tunjangan Tetap', formatCurrency(slip.fixed_allowance, iso)],
    [
      `Uang Makan (${slip.present_days} hari hadir × ${formatCurrency(slip.meal_rate, iso)})`,
      formatCurrency(slip.meal_total, iso),
    ],
    ['Lembur', formatCurrency(slip.overtime, iso)],
  ];

  if (customEarnings.length > 0) {
    let customEarnSum = 0;
    for (const item of customEarnings) {
      customEarnSum += item.total_amount;
      const qtyPart =
        item.calc_mode === 'per_attendance'
          ? ` (${Number(item.quantity)} × ${formatCurrency(item.unit_amount, iso)})`
          : '';
      const taxPart = !item.is_taxable ? ' [Non-Pajak]' : '';
      const bpjsPart = item.is_bpjs_basis ? ' [Basis BPJS]' : '';
      earningRows.push([
        `${item.name}${qtyPart}${taxPart}${bpjsPart}`,
        formatCurrency(item.total_amount, iso),
      ]);
    }
    const otherBonus = Math.max(0, slip.bonus - customEarnSum);
    if (otherBonus > 0) {
      earningRows.push([
        'Bonus / Tunjangan Tambahan Lainnya',
        formatCurrency(otherBonus, iso),
      ]);
    }
  } else {
    earningRows.push(['Bonus / Tunjangan Tambahan', formatCurrency(slip.bonus, iso)]);
  }

  doc.setTextColor(...PRUSSIAN_INK);
  doc.setFontSize(10);
  for (const [label, value] of earningRows) {
    y = ensureSpace(y, rowStep + 4);
    doc.setFont('helvetica', 'normal');
    doc.text(label, 20, y);
    doc.text(value, 190, y, { align: 'right' });
    y += rowStep;
  }

  y = ensureSpace(y, 12);
  doc.setFont('helvetica', 'bold');
  doc.text('Total Gross', 20, y);
  doc.text(formatCurrency(slip.gross, iso), 190, y, { align: 'right' });
  y += 8;

  // Statutory & Deductions Section
  y = ensureSpace(y, 20);
  doc.setDrawColor(...BORDER_SUBTLE);
  doc.line(20, y - 2, 190, y - 2);
  y += 4;

  doc.setTextColor(...TEAL_PRIMARY);
  doc.setFontSize(9.5);
  doc.setFont('helvetica', 'bold');
  doc.text(
    breakdown
      ? breakdown.country_code === 'SG'
        ? 'POTONGAN & STATUTORY SIMULASI (SG)'
        : 'POTONGAN & STATUTORY SIMULASI (PPh 21 TER & BPJS)'
      : customDeductions.length > 0
        ? 'POTONGAN & KOMPONEN KUSTOM'
        : 'POTONGAN',
    20,
    y,
  );
  y += 6.5;

  doc.setFontSize(10);
  if (breakdown || customDeductions.length > 0) {
    const deductionRows: [string, string][] = [];

    if (breakdown) {
      if (breakdown.country_code === 'SG') {
        deductionRows.push([
          'SG Statutory Sim (CPF Karyawan)',
          `-${formatCurrency(breakdown.sg_cpf_employee, iso)}`,
        ]);
      } else {
        deductionRows.push(
          [
            `PPh 21 TER (Kategori ${breakdown.ter_category ?? 'A'} · ${Number(breakdown.tax_rate_pct).toFixed(2)}%)`,
            `-${formatCurrency(breakdown.pph21_amount, iso)}`,
          ],
          [
            'BPJS Kesehatan (Karyawan · 1%)',
            `-${formatCurrency(breakdown.bpjs_kes_employee, iso)}`,
          ],
          [
            'BPJS TK JHT (Karyawan · 2%)',
            `-${formatCurrency(breakdown.bpjs_tk_jht_employee, iso)}`,
          ],
          [
            'BPJS TK JP (Karyawan · 1%)',
            `-${formatCurrency(breakdown.bpjs_tk_jp_employee, iso)}`,
          ],
        );
      }
    }

    let customDedSum = 0;
    for (const item of customDeductions) {
      customDedSum += item.total_amount;
      const qtyPart =
        item.calc_mode === 'per_attendance'
          ? ` (${Number(item.quantity)} × ${formatCurrency(item.unit_amount, iso)})`
          : '';
      deductionRows.push([
        `${item.name}${qtyPart}`,
        `-${formatCurrency(item.total_amount, iso)}`,
      ]);
    }

    const statSum = breakdown ? breakdown.total_employee_statutory : 0;
    const manualExtra = Math.max(0, slip.deduction - statSum - customDedSum);
    if (manualExtra > 0) {
      deductionRows.push(['Potongan Lainnya', `-${formatCurrency(manualExtra, iso)}`]);
    }

    doc.setTextColor(...DANGER_INK);
    for (const [label, value] of deductionRows) {
      y = ensureSpace(y, rowStep + 4);
      doc.setFont('helvetica', 'normal');
      doc.text(label, 20, y);
      doc.text(value, 190, y, { align: 'right' });
      y += rowStep;
    }
  }

  y = ensureSpace(y, 26);
  doc.setTextColor(...DANGER_INK);
  doc.setFont('helvetica', 'bold');
  doc.text('Total Potongan', 20, y);
  doc.text(`-${formatCurrency(slip.deduction, iso)}`, 190, y, { align: 'right' });
  y += 9;

  // Take-Home Pay Highlight Box (Prussian & Celadon surface)
  doc.setFillColor(...SURFACE_TINT);
  doc.setDrawColor(...TEAL_PRIMARY);
  doc.roundedRect(20, y - 5.5, 170, 12, 2, 2, 'FD');

  doc.setTextColor(...PRUSSIAN_INK);
  doc.setFontSize(11.5);
  doc.setFont('helvetica', 'bold');
  doc.text(`Gaji Bersih (Take-Home Pay | ${iso})`, 24, y + 2);
  doc.setTextColor(...TEAL_PRIMARY);
  doc.text(formatCurrency(slip.net, iso), 186, y + 2, { align: 'right' });
  y += 14;

  // Informational Employer Statutory Contributions (non-deducting)
  if (breakdown && breakdown.total_employer_statutory > 0) {
    doc.setTextColor(...SLATE_MUTED);
    doc.setFontSize(8.5);
    doc.setFont('helvetica', 'bold');
    doc.text('Kontribusi Statutory Perusahaan (Informatif - Tidak Memotong Take-Home Pay)', 20, y);
    y += 5;
    doc.setFont('helvetica', 'normal');
    if (breakdown.country_code === 'SG') {
      doc.text(
        `SG Statutory Sim (CPF Perusahaan): ${formatCurrency(breakdown.sg_cpf_employer, iso)}`,
        20,
        y,
      );
    } else {
      doc.text(
        `BPJS Kes: ${formatCurrency(breakdown.bpjs_kes_employer, iso)} · JHT: ${formatCurrency(breakdown.bpjs_tk_jht_employer, iso)} · JP: ${formatCurrency(breakdown.bpjs_tk_jp_employer, iso)} · JKK+JKM: ${formatCurrency(breakdown.bpjs_tk_jkk_employer + breakdown.bpjs_tk_jkm_employer, iso)}`,
        20,
        y,
      );
    }
  }

  // Footer
  doc.setDrawColor(...BORDER_SUBTLE);
  doc.line(20, 270, 190, 270);
  doc.setFontSize(8);
  doc.setFont('helvetica', 'normal');
  doc.setTextColor(...SLATE_MUTED);
  doc.text(
    `Difinalisasi: ${slip.finalized_at ? formatDateID(slip.finalized_at) : '-'} | ${PAYSLIP_SIMULATION_DISCLAIMER}`,
    20,
    277,
  );

  return doc;
}

export function createPayslipPdfPreviewUrl(
  slip: EmployeePayslip,
  currency = 'IDR',
  breakdown?: PayrollStatutoryBreakdown | null,
  lineItems?: PayrollRecordLineItem[],
): string {
  const doc = buildPayslipPdfDoc(slip, currency, breakdown, lineItems);
  const blob = doc.output('blob');
  return URL.createObjectURL(blob);
}

export function downloadPayslipPdf(
  slip: EmployeePayslip,
  currency = 'IDR',
  breakdown?: PayrollStatutoryBreakdown | null,
  lineItems?: PayrollRecordLineItem[],
) {
  const doc = buildPayslipPdfDoc(slip, currency, breakdown, lineItems);
  const periodTag = slip.period_start.slice(0, 7);
  doc.save(`slip-gaji-simulasi-${slip.employee_code_snapshot}-${periodTag}.pdf`);
}
