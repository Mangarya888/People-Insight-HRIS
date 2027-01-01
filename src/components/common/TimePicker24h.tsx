import * as React from 'react';
import { Clock } from 'lucide-react';
import { cn } from '@/lib/utils';

const HOURS_24 = Array.from({ length: 24 }, (_, i) => String(i).padStart(2, '0'));
const MINUTES_60 = Array.from({ length: 60 }, (_, i) => String(i).padStart(2, '0'));

interface TimePicker24hProps {
  id: string;
  label: string;
  value: string;
  onChange: (value: string) => void;
  disabled?: boolean;
}

export function TimePicker24h({
  id,
  label,
  value,
  onChange,
  disabled = false,
}: TimePicker24hProps) {
  const [open, setOpen] = React.useState(false);
  const containerRef = React.useRef<HTMLDivElement | null>(null);

  const [hour, minute] = React.useMemo(() => {
    const match = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(value.trim());
    return match ? [match[1], match[2]] : ['08', '00'];
  }, [value]);

  React.useEffect(() => {
    if (!open) return;

    const handleClickOutside = (event: MouseEvent) => {
      if (
        containerRef.current &&
        !containerRef.current.contains(event.target as Node)
      ) {
        setOpen(false);
      }
    };

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setOpen(false);
      }
    };

    document.addEventListener('mousedown', handleClickOutside);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [open]);

  const handleSelectHour = (nextHour: string) => {
    onChange(`${nextHour}:${minute}`);
  };

  const handleSelectMinute = (nextMinute: string) => {
    onChange(`${hour}:${nextMinute}`);
    setOpen(false);
  };

  return (
    <div ref={containerRef} className="relative min-w-0 space-y-1">
      <label htmlFor={id} className="block truncate text-xs font-medium text-foreground">
        {label}
      </label>

      <button
        id={id}
        type="button"
        disabled={disabled}
        aria-haspopup="dialog"
        aria-expanded={open}
        onClick={() => setOpen((prev) => !prev)}
        className={cn(
          'flex min-h-[44px] md:min-h-[40px] w-full items-center justify-between rounded-lg border border-input bg-card px-3 py-2 text-[16px] md:text-sm text-foreground tabular-nums focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring disabled:cursor-not-allowed disabled:bg-secondary disabled:opacity-60',
        )}
      >
        <span>
          {hour}:{minute}
        </span>
        <Clock className="h-4 w-4 text-muted-foreground" aria-hidden="true" />
      </button>

      {open ? (
        <div
          role="dialog"
          aria-label={`Pilih ${label} (24 jam)`}
          className="absolute left-0 z-50 mt-1 w-48 rounded-lg border border-border bg-popover p-2 shadow-lg"
        >
          <div className="mb-1.5 grid grid-cols-2 gap-1.5 border-b border-border pb-1 text-center text-[11px] font-medium text-muted-foreground">
            <span>Jam (00–23)</span>
            <span>Menit</span>
          </div>
          <div className="grid grid-cols-2 gap-1.5">
            <div className="max-h-52 overflow-y-auto pr-0.5 space-y-0.5" role="listbox" aria-label="Pilih jam">
              {HOURS_24.map((h) => {
                const selected = h === hour;
                return (
                  <button
                    key={h}
                    type="button"
                    role="option"
                    aria-selected={selected}
                    onClick={() => handleSelectHour(h)}
                    className={cn(
                      'w-full rounded-md py-1.5 text-center text-sm tabular-nums transition-colors',
                      selected
                        ? 'bg-primary font-semibold text-primary-foreground'
                        : 'text-foreground hover:bg-secondary',
                    )}
                  >
                    {h}
                  </button>
                );
              })}
            </div>
            <div className="max-h-52 overflow-y-auto pr-0.5 space-y-0.5" role="listbox" aria-label="Pilih menit">
              {MINUTES_60.map((m) => {
                const selected = m === minute;
                return (
                  <button
                    key={m}
                    type="button"
                    role="option"
                    aria-selected={selected}
                    onClick={() => handleSelectMinute(m)}
                    className={cn(
                      'w-full rounded-md py-1.5 text-center text-sm tabular-nums transition-colors',
                      selected
                        ? 'bg-primary font-semibold text-primary-foreground'
                        : 'text-foreground hover:bg-secondary',
                    )}
                  >
                    {m}
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
