import { Link } from 'react-router-dom';
import {
  ChartNoAxesCombined,
  Compass,
  MapPin,
  UsersRound,
  Wallet,
  X,
} from 'lucide-react';
import { Button } from '@/components/ui/button';

interface HrQuickStartGuideProps {
  onDismiss: () => void;
}

export function HrQuickStartGuide({ onDismiss }: HrQuickStartGuideProps) {
  return (
    <section
      aria-label="Panduan Mulai Cepat HR"
      className="rounded-[10px] border border-[var(--info-border)] bg-[var(--info-bg)]/55 p-4 md:p-5 space-y-4"
    >
      <div className="flex items-start justify-between gap-3">
        <div className="flex items-start gap-2.5">
          <Compass className="mt-0.5 h-5 w-5 shrink-0 text-primary" aria-hidden="true" />
          <div>
            <h2 className="text-sm font-semibold text-foreground">Panduan Mulai Cepat HR</h2>
            <p className="mt-0.5 text-xs text-muted-foreground">
              Ikuti 4 langkah berurutan ini untuk menyiapkan operasional perusahaan aktif dari awal
              hingga penggajian &amp; analitik.
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={onDismiss}
          aria-label="Sembunyikan panduan mulai cepat"
          className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs font-medium text-muted-foreground hover:bg-card hover:text-foreground"
        >
          <X className="h-3.5 w-3.5" aria-hidden="true" />
          <span className="hidden sm:inline">Sembunyikan</span>
        </button>
      </div>

      <ol className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <li className="flex flex-col justify-between rounded-lg border border-border bg-card p-3.5 space-y-3">
          <div className="space-y-1.5">
            <div className="flex items-center gap-2 text-xs font-semibold text-primary">
              <span className="inline-flex h-5 w-5 items-center justify-center rounded-full bg-accent text-[11px] font-bold text-accent-foreground tabular-nums">
                1
              </span>
              <MapPin className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Lokasi &amp; Jam Kerja</span>
            </div>
            <p className="text-xs text-muted-foreground">
              Tetapkan titik GPS, radius absensi, dan jam kerja standar kantor.
            </p>
          </div>
          <Link to="/admin/settings">
            <Button variant="outline" size="sm" className="w-full">
              Atur Lokasi Kantor
            </Button>
          </Link>
        </li>

        <li className="flex flex-col justify-between rounded-lg border border-border bg-card p-3.5 space-y-3">
          <div className="space-y-1.5">
            <div className="flex items-center gap-2 text-xs font-semibold text-primary">
              <span className="inline-flex h-5 w-5 items-center justify-center rounded-full bg-accent text-[11px] font-bold text-accent-foreground tabular-nums">
                2
              </span>
              <UsersRound className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Karyawan &amp; Akun</span>
            </div>
            <p className="text-xs text-muted-foreground">
              Daftarkan departemen, data karyawan, serta tautkan akun login karyawan.
            </p>
          </div>
          <Link to="/admin/employees">
            <Button variant="outline" size="sm" className="w-full">
              Kelola Karyawan
            </Button>
          </Link>
        </li>

        <li className="flex flex-col justify-between rounded-lg border border-border bg-card p-3.5 space-y-3">
          <div className="space-y-1.5">
            <div className="flex items-center gap-2 text-xs font-semibold text-primary">
              <span className="inline-flex h-5 w-5 items-center justify-center rounded-full bg-accent text-[11px] font-bold text-accent-foreground tabular-nums">
                3
              </span>
              <Wallet className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Komponen &amp; Pajak</span>
            </div>
            <p className="text-xs text-muted-foreground">
              Atur gaji pokok, tunjangan, uang makan, dan profil PTKP / statutory.
            </p>
          </div>
          <Link to="/admin/payroll">
            <Button variant="outline" size="sm" className="w-full">
              Atur Komponen Gaji
            </Button>
          </Link>
        </li>

        <li className="flex flex-col justify-between rounded-lg border border-border bg-card p-3.5 space-y-3">
          <div className="space-y-1.5">
            <div className="flex items-center gap-2 text-xs font-semibold text-primary">
              <span className="inline-flex h-5 w-5 items-center justify-center rounded-full bg-accent text-[11px] font-bold text-accent-foreground tabular-nums">
                4
              </span>
              <ChartNoAxesCombined className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Payroll &amp; Analitik</span>
            </div>
            <p className="text-xs text-muted-foreground">
              Proses draft payroll bulanan, hitung pajak, lalu pantau tren kehadiran.
            </p>
          </div>
          <div className="grid grid-cols-2 gap-1.5">
            <Link to="/admin/payroll">
              <Button variant="outline" size="sm" className="w-full px-2 text-xs">
                Payroll
              </Button>
            </Link>
            <Link to="/admin/analytics">
              <Button variant="outline" size="sm" className="w-full px-2 text-xs">
                Analitik
              </Button>
            </Link>
          </div>
        </li>
      </ol>
    </section>
  );
}
