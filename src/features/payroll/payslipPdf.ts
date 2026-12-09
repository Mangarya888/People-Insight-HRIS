import { jsPDF } from 'jspdf';
import { formatDateID, formatIDR } from '@/lib/format';
import type { EmployeePayslip } from '@/types/domain';

export function downloadPayslipPdf(slip: EmployeePayslip) {
  const doc = new jsPDF({ unit: 'mm', format: 'a4' });

  // Watermark SIMULASI (subtle light gray)
  doc.setTextColor(215, 222, 214);
  doc.setFontSize(46);
  doc.text('SIMULASI', 105, 145, { align: 'center', angle: 35 });

  // Header
  doc.setTextColor(28, 56, 41); // #1C3829
  doc.setFontSize(18);
  doc.setFont('helvetica', 'bold');
  doc.text('PeopleInsight — Slip Gaji (SIMULASI)', 20, 24);

  doc.setFontSize(9.5);
  doc.setFont('helvetica', 'normal');
  doc.setTextColor(89, 103, 93);
  doc.text(
    'Dokumen simulasi akademik · Tidak melakukan transfer bank atau pemotongan pajak/BPJS.',
    20,
    31,
  );

  doc.setDrawColor(224, 227, 216);
  doc.line(20, 36, 190, 36);

  // Employee Snapshot Metadata (no NIK or bank account)
  doc.setTextColor(28, 56, 41);
  doc.setFontSize(10.5);
  doc.text(`Nama Karyawan : ${slip.name_snapshot}`, 20, 46);
  doc.text(`Kode Karyawan : ${slip.employee_code_snapshot}`, 20, 53);
  doc.text(`Departemen    : ${slip.department_name_snapshot}`, 20, 60);
  doc.text(
    `Periode       : ${formatDateID(slip.period_start)} – ${formatDateID(slip.period_end)}`,
    20,
    67,
  );
  doc.text(
    `Status Bayar  : ${slip.payment_status === 'paid' ? 'Dibayar (Simulasi)' : 'Belum dibayar'}`,
    20,
    74,
  );

  doc.line(20, 81, 190, 81);

  // Breakdown rows
  const rows: [string, string][] = [
    ['Gaji Pokok', formatIDR(slip.base_salary)],
    ['Tunjangan Tetap', formatIDR(slip.fixed_allowance)],
    [
      `Uang Makan (${slip.present_days} hari hadir × ${formatIDR(slip.meal_rate)})`,
      formatIDR(slip.meal_total),
    ],
    ['Lembur', formatIDR(slip.overtime)],
    ['Bonus', formatIDR(slip.bonus)],
    ['Total Gross', formatIDR(slip.gross)],
    ['Potongan Simulasi', `-${formatIDR(slip.deduction)}`],
  ];

  let y = 92;
  doc.setFontSize(10.5);
  for (const [label, value] of rows) {
    const isGross = label === 'Total Gross';
    doc.setFont('helvetica', isGross ? 'bold' : 'normal');
    doc.text(label, 20, y);
    doc.text(value, 190, y, { align: 'right' });
    y += 8;
  }

  doc.line(20, y, 190, y);
  y += 9;

  doc.setFontSize(12);
  doc.setFont('helvetica', 'bold');
  doc.text('Gaji Bersih (Take-Home Pay)', 20, y);
  doc.text(formatIDR(slip.net), 190, y, { align: 'right' });

  doc.setFontSize(8.5);
  doc.setFont('helvetica', 'normal');
  doc.setTextColor(89, 103, 93);
  doc.text(
    `Difinalisasi: ${slip.finalized_at ? formatDateID(slip.finalized_at) : '—'} · SIMULASI AKADEMIK`,
    20,
    278,
  );

  const periodTag = slip.period_start.slice(0, 7);
  doc.save(`slip-gaji-simulasi-${slip.employee_code_snapshot}-${periodTag}.pdf`);
}
