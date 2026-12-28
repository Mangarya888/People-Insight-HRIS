import { CheckCircle2 } from 'lucide-react';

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

  return (
    <ol
      aria-label="Alur 4 langkah proses payroll"
      className="grid grid-cols-1 gap-2 rounded-[10px] border border-border bg-card p-3 sm:grid-cols-2 xl:grid-cols-4"
    >
      {steps.map((wf) => (
        <li
          key={wf.step}
          className={`flex items-start gap-2.5 rounded-lg border px-3 py-2 text-xs ${
            wf.done
              ? 'border-[var(--success-border)] bg-[var(--success-bg)]/45'
              : 'border-border bg-secondary/35'
          }`}
        >
          {wf.done ? (
            <CheckCircle2
              className="mt-0.5 h-4 w-4 shrink-0 text-[var(--success-text)]"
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
  );
}
