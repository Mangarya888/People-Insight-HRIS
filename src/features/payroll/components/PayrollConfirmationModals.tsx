import * as React from 'react';
import { createPortal } from 'react-dom';
import { Download, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { toPayslipView } from '@/features/payroll/components/payrollHelpers';
import { downloadPayslipPdf } from '@/features/payroll/payslipPdf';
import { formatCurrency } from '@/lib/format';
import type {
  PayrollPeriod,
  PayrollRecord,
  PayrollRecordLineItem,
  PayrollStatutoryBreakdown,
} from '@/types/domain';

interface PayrollConfirmationModalsProps {
  monthInput: string;
  showRegenerateConfirm: boolean;
  generating: boolean;
  onCancelRegenerate: () => void;
  onConfirmRegenerate: () => void;
  showFinalizeConfirm: boolean;
  finalizing: boolean;
  selectedPeriod: PayrollPeriod | null;
  recordsCount: number;
  totalNet: number;
  activeCurrency: string;
  onCancelFinalize: () => void;
  onConfirmFinalize: () => void;
  previewUrl: string | null;
  selectedRecord: PayrollRecord | null;
  selectedBreakdown: PayrollStatutoryBreakdown | null;
  selectedLineItems?: PayrollRecordLineItem[];
  onClosePreview: () => void;
}

export function PayrollConfirmationModals({
  monthInput,
  showRegenerateConfirm,
  generating,
  onCancelRegenerate,
  onConfirmRegenerate,
  showFinalizeConfirm,
  finalizing,
  selectedPeriod,
  recordsCount,
  totalNet,
  activeCurrency,
  onCancelFinalize,
  onConfirmFinalize,
  previewUrl,
  selectedRecord,
  selectedBreakdown,
  selectedLineItems = [],
  onClosePreview,
}: PayrollConfirmationModalsProps) {
  const isPreviewOpen = Boolean(previewUrl && selectedRecord && selectedPeriod);
  const isFinalizeOpen = Boolean(showFinalizeConfirm && selectedPeriod);
  const anyModalOpen = showRegenerateConfirm || isFinalizeOpen || isPreviewOpen;

  const onClosePreviewRef = React.useRef(onClosePreview);
  const onCancelFinalizeRef = React.useRef(onCancelFinalize);
  const onCancelRegenerateRef = React.useRef(onCancelRegenerate);

  React.useEffect(() => {
    onClosePreviewRef.current = onClosePreview;
    onCancelFinalizeRef.current = onCancelFinalize;
    onCancelRegenerateRef.current = onCancelRegenerate;
  }, [onClosePreview, onCancelFinalize, onCancelRegenerate]);

  React.useEffect(() => {
    if (!anyModalOpen) return;

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      if (isPreviewOpen) {
        event.preventDefault();
        onClosePreviewRef.current();
      } else if (isFinalizeOpen && !finalizing) {
        event.preventDefault();
        onCancelFinalizeRef.current();
      } else if (showRegenerateConfirm && !generating) {
        event.preventDefault();
        onCancelRegenerateRef.current();
      }
    };

    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [anyModalOpen, isPreviewOpen, isFinalizeOpen, finalizing, showRegenerateConfirm, generating]);

  if (!anyModalOpen) return null;

  const content = (
    <>
      {showRegenerateConfirm ? (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Konfirmasi generate ulang draft payroll"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget && !generating) {
              onCancelRegenerate();
            }
          }}
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4"
        >
          <div className="w-full max-w-md rounded-xl border border-border bg-card p-6 shadow-lg">
            <h2 className="text-lg font-semibold text-foreground">
              Generate ulang draft periode {monthInput}?
            </h2>
            <p className="mt-2 text-sm text-muted-foreground">
              Periode draft <strong>{monthInput}</strong> sudah ada. Generate ulang akan menghitung
              ulang rekap kehadiran, komponen gaji aktif, dan lembur otomatis dari database serta{' '}
              <strong>mereset seluruh penyesuaian manual</strong> (bonus, lembur manual, potongan)
              pada draft ini.
            </p>
            <div className="mt-5 flex justify-end gap-2">
              <Button variant="outline" onClick={onCancelRegenerate} disabled={generating}>
                Batal
              </Button>
              <Button onClick={onConfirmRegenerate} disabled={generating}>
                {generating ? 'Memproses…' : 'Ya, generate ulang'}
              </Button>
            </div>
          </div>
        </div>
      ) : null}

      {isFinalizeOpen && selectedPeriod ? (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Konfirmasi finalisasi payroll"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget && !finalizing) {
              onCancelFinalize();
            }
          }}
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4"
        >
          <div className="w-full max-w-md rounded-xl border border-border bg-card p-6 shadow-lg">
            <h2 className="text-lg font-semibold text-foreground">
              Finalisasi periode {selectedPeriod.period_start.slice(0, 7)}?
            </h2>
            <p className="mt-2 text-sm text-muted-foreground">
              Finalisasi memvalidasi ulang komponen gaji &amp; lembur, mengunci nilai secara
              immutable, dan memublikasikan slip ke <strong>{recordsCount} karyawan</strong> dengan
              total net{' '}
              <strong className="tabular-nums">{formatCurrency(totalNet, activeCurrency)}</strong>.
              Record final tidak dapat diedit ulang.
            </p>
            <div className="mt-5 flex justify-end gap-2">
              <Button variant="outline" onClick={onCancelFinalize} disabled={finalizing}>
                Batal
              </Button>
              <Button onClick={onConfirmFinalize} disabled={finalizing}>
                {finalizing ? 'Memfinalisasi…' : 'Ya, finalisasi'}
              </Button>
            </div>
          </div>
        </div>
      ) : null}

      {isPreviewOpen && previewUrl && selectedRecord && selectedPeriod ? (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Pratinjau slip gaji PDF"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget) {
              onClosePreview();
            }
          }}
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
        >
          <div className="flex h-[85vh] w-full max-w-3xl flex-col overflow-hidden rounded-xl border border-border bg-card shadow-lg">
            <div className="flex items-center justify-between border-b border-border px-4 py-3">
              <h2 className="text-sm font-semibold text-foreground">
                Pratinjau Slip Gaji · {selectedRecord.name_snapshot} (
                {selectedPeriod.period_start.slice(0, 7)} · {activeCurrency})
              </h2>
              <div className="flex items-center gap-2">
                <Button
                  size="sm"
                  onClick={() => {
                    const slip = toPayslipView(selectedRecord, selectedPeriod);
                    if (selectedLineItems.length > 0) {
                      downloadPayslipPdf(slip, activeCurrency, selectedBreakdown, selectedLineItems);
                    } else if (selectedBreakdown) {
                      downloadPayslipPdf(slip, activeCurrency, selectedBreakdown);
                    } else {
                      downloadPayslipPdf(slip, activeCurrency);
                    }
                  }}
                >
                  <Download className="h-3.5 w-3.5" aria-hidden="true" />
                  Unduh PDF
                </Button>
                <button
                  type="button"
                  aria-label="Tutup pratinjau PDF"
                  onClick={onClosePreview}
                  className="rounded-md p-1.5 text-muted-foreground hover:bg-secondary hover:text-foreground"
                >
                  <X className="h-4 w-4" aria-hidden="true" />
                </button>
              </div>
            </div>
            <iframe
              title="Pratinjau Slip Gaji PDF"
              src={previewUrl}
              className="h-full w-full flex-1 bg-card"
            />
          </div>
        </div>
      ) : null}
    </>
  );

  return typeof document !== 'undefined' ? createPortal(content, document.body) : content;
}
