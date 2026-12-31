import * as React from 'react';
import { CheckCircle2, ChevronDown, Info } from 'lucide-react';

interface PayrollWorkflowStepperProps {
  hasComponents: boolean;
  hasSelectedPeriod: boolean;
  hasBreakdowns: boolean;
  isFinalized: boolean;
  currency?: string;
}

export function PayrollWorkflowStepper({
  hasComponents,
  hasSelectedPeriod,
  hasBreakdowns,
  isFinalized,
  currency = 'IDR',
}: PayrollWorkflowStepperProps) {
  const [guideOpen, setGuideOpen] = React.useState(false);
  const isSgd = currency.toUpperCase() === 'SGD';
  const steps = [
    {
      step: 1,
      title: 'Komponen & Pajak',
      done: hasComponents,
      desc: isSgd ? 'Isi gaji pokok & profil CPF' : 'Isi gaji pokok & profil PTKP',
    },
    {
      step: 2,
      title: 'Generate Draft',
      done: hasSelectedPeriod,
      desc: 'Rekap hadir & lembur bulan selesai',
    },
    {
      step: 3,
      title: isSgd ? 'Hitung CPF & Statutory SG' : 'Hitung PPh 21 TER & BPJS',
      done: hasBreakdowns,
      desc: 'Kalkulasi prorata & potongan resmi',
    },
    {
      step: 4,
      title: 'Finalisasi & Slip PDF',
      done: isFinalized,
      desc: 'Kunci angka & terbitkan slip gaji',
    },
  ];

  const completedCount = steps.filter((s) => s.done).length;
  const nextStep = steps.find((s) => !s.done) ?? null;

  return (
    <div
      aria-label="Alur 4 langkah proses payroll"
      className="rounded-[10px] border border-border bg-card px-3.5 py-2.5 text-xs"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 min-w-0">
          <span className="inline-flex items-center gap-1.5 font-semibold text-foreground tabular-nums">
            <CheckCircle2
              className={`h-3.5 w-3.5 shrink-0 ${
                isFinalized ? 'text-[var(--success-text)]' : 'text-primary'
              }`}
              aria-hidden="true"
            />
            {isFinalized
              ? 'Periode Final · 4/4 langkah selesai'
              : `Progres Payroll · ${completedCount}/4`}
          </span>

          {!isFinalized ? (
            <ol className="flex flex-wrap items-center gap-1.5">
              {steps.map((wf) => (
                <li
                  key={wf.step}
                  className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-medium ${
                    wf.done
                      ? 'border-[var(--success-border)] bg-[var(--success-bg)]/50 text-[var(--success-text)]'
                      : nextStep?.step === wf.step
                        ? 'border-primary/40 bg-accent text-foreground'
                        : 'border-border bg-secondary/40 text-muted-foreground'
                  }`}
                >
                  <span>
                    {wf.step}. {wf.title}
                  </span>
                </li>
              ))}
            </ol>
          ) : (
            <span className="text-[11px] text-muted-foreground">
              Angka terkunci &amp; slip gaji telah dipublikasikan ke karyawan.
            </span>
          )}
        </div>

        <button
          type="button"
          aria-expanded={guideOpen}
          onClick={() => setGuideOpen((prev) => !prev)}
          className="inline-flex items-center gap-1 rounded-md border border-border bg-secondary/40 px-2.5 py-1 text-[11px] font-medium text-foreground hover:bg-secondary focus-visible:outline-2 focus-visible:outline-ring"
        >
          <Info className="h-3.5 w-3.5 text-primary" aria-hidden="true" />
          <span>Panduan</span>
          <ChevronDown
            className={`h-3 w-3 transition-transform duration-150 ${guideOpen ? 'rotate-180' : ''}`}
            aria-hidden="true"
          />
        </button>
      </div>

      {!isFinalized && nextStep && !guideOpen ? (
        <p className="mt-1.5 text-[11px] text-muted-foreground">
          Langkah berikutnya: <span className="font-medium text-foreground">{nextStep.desc}</span>
        </p>
      ) : null}

      {guideOpen ? (
        <div className="mt-3 space-y-2.5 border-t border-border pt-3">
          <ol className="grid grid-cols-1 gap-2 sm:grid-cols-2 xl:grid-cols-4">
            {steps.map((wf) => (
              <li
                key={wf.step}
                className={`flex items-start gap-2 rounded-lg border px-2.5 py-2 ${
                  wf.done
                    ? 'border-[var(--success-border)] bg-[var(--success-bg)]/45'
                    : 'border-border bg-secondary/35'
                }`}
              >
                {wf.done ? (
                  <CheckCircle2
                    className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[var(--success-text)]"
                    aria-hidden="true"
                  />
                ) : (
                  <span className="mt-0.5 inline-flex h-4 w-4 shrink-0 items-center justify-center rounded-full bg-primary text-[10px] font-bold text-primary-foreground tabular-nums">
                    {wf.step}
                  </span>
                )}
                <div className="min-w-0">
                  <p className="font-semibold text-foreground">
                    {wf.step}. {wf.title}
                  </p>
                  <p className="text-[11px] text-muted-foreground">{wf.desc}</p>
                </div>
              </li>
            ))}
          </ol>
          <p className="rounded-lg border border-[var(--info-border)] bg-[var(--info-bg)]/55 px-3 py-2 text-[11px] text-[var(--info-text)]">
            Setelah draft dibuat, klik <strong>Hitung Prorata &amp; Statutory</strong> untuk
            menghitung otomatis{' '}
            {isSgd ? 'SG Statutory Sim' : 'PPh 21 TER & BPJS'} sesuai masa aktif kontrak karyawan
            sebelum mengajukan persetujuan finalisasi.
          </p>
        </div>
      ) : null}
    </div>
  );
}
