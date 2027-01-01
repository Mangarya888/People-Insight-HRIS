import { Download, ExternalLink } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Modal } from '@/components/ui/modal';
import { toPayslipView } from '@/features/payroll/components/payrollHelpers';
import { PayslipMobilePreview } from '@/features/payroll/components/PayslipMobilePreview';
import { downloadPayslipPdf } from '@/features/payroll/payslipPdf';
import { formatCurrency } from '@/lib/format';
import type {
  PayrollPeriod,
  PayrollPeriodGovernanceMeta,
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
  entityName?: string;
  onCancelFinalize: () => void;
  onConfirmFinalize: () => void;
  previewUrl: string | null;
  selectedRecord: PayrollRecord | null;
  selectedBreakdown: PayrollStatutoryBreakdown | null;
  selectedLineItems?: PayrollRecordLineItem[];
  governanceMeta?: PayrollPeriodGovernanceMeta | null;
  activeTimezone?: string;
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
  entityName,
  onCancelFinalize,
  onConfirmFinalize,
  previewUrl,
  selectedRecord,
  selectedBreakdown,
  selectedLineItems = [],
  governanceMeta = null,
  activeTimezone = 'Asia/Makassar',
  onClosePreview,
}: PayrollConfirmationModalsProps) {
  const isPreviewOpen = Boolean(previewUrl && selectedRecord && selectedPeriod);
  const isFinalizeOpen = Boolean(showFinalizeConfirm && selectedPeriod);

  return (
    <>
      <Modal
        open={showRegenerateConfirm}
        onClose={() => {
          if (!generating) onCancelRegenerate();
        }}
        title={`Generate ulang draft periode ${monthInput}?`}
        ariaLabel="Konfirmasi generate ulang draft payroll"
        size="md"
        showCloseButton={false}
        closeOnBackdrop={!generating}
        closeOnEscape={!generating}
      >
        <p className="text-sm text-muted-foreground">
          Periode draft <strong>{monthInput}</strong> sudah ada. Generate ulang akan menghitung
          ulang rekap kehadiran, komponen gaji aktif, dan lembur otomatis dari database serta{' '}
          <strong>mereset seluruh penyesuaian manual</strong> (bonus, lembur manual, potongan) pada
          draft ini.
        </p>
        <div className="mt-5 flex justify-end gap-2">
          <Button variant="outline" onClick={onCancelRegenerate} disabled={generating}>
            Batal
          </Button>
          <Button onClick={onConfirmRegenerate} disabled={generating}>
            {generating ? 'Memproses…' : 'Ya, generate ulang'}
          </Button>
        </div>
      </Modal>

      <Modal
        open={isFinalizeOpen}
        onClose={() => {
          if (!finalizing) onCancelFinalize();
        }}
        title={
          selectedPeriod ? `Finalisasi periode ${selectedPeriod.period_start.slice(0, 7)}?` : ''
        }
        ariaLabel="Konfirmasi finalisasi payroll"
        size="md"
        showCloseButton={false}
        closeOnBackdrop={!finalizing}
        closeOnEscape={!finalizing}
      >
        {selectedPeriod ? (
          <>
            <p className="text-sm text-muted-foreground">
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
          </>
        ) : null}
      </Modal>

      <Modal
        open={isPreviewOpen}
        onClose={onClosePreview}
        title={
          selectedRecord && selectedPeriod
            ? `Pratinjau Slip Gaji · ${selectedRecord.name_snapshot} (${selectedPeriod.period_start.slice(0, 7)} · ${activeCurrency})`
            : ''
        }
        ariaLabel="Pratinjau slip gaji PDF"
        size="3xl"
        closeButtonLabel="Tutup pratinjau slip"
        panelClassName="flex h-[85vh] flex-col overflow-hidden p-0 sm:p-0"
        headerClassName="flex-wrap items-center gap-2 px-4 py-3"
        bodyClassName="mt-0 min-h-0 flex-1 overflow-hidden"
        headerActions={
          selectedRecord && selectedPeriod ? (
            <div className="flex flex-wrap items-center gap-2">
              {previewUrl ? (
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => window.open(previewUrl, '_blank', 'noopener,noreferrer')}
                >
                  <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                  Buka PDF di Tab Baru
                </Button>
              ) : null}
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
            </div>
          ) : undefined
        }
      >
        {previewUrl && selectedRecord && selectedPeriod ? (
          <PayslipMobilePreview
            slip={toPayslipView(selectedRecord, selectedPeriod)}
            currency={activeCurrency}
            entityName={entityName}
            breakdown={selectedBreakdown}
            lineItems={selectedLineItems}
            periodStatus={selectedPeriod.status}
            governanceMeta={governanceMeta}
            activeTimezone={activeTimezone}
            blobUrl={previewUrl}
          />
        ) : null}
      </Modal>
    </>
  );
}
