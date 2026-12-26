import * as React from 'react';
import { ChevronDown, Download, FileSpreadsheet, FileText } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';

export type ExportFormat = 'csv' | 'xlsx' | 'pdf';

interface ExportDropdownProps {
  onExport: (format: ExportFormat) => void | Promise<void>;
  disabled?: boolean;
  label?: string;
  formats?: ExportFormat[];
  align?: 'left' | 'right';
  className?: string;
}

const FORMAT_META: Record<
  ExportFormat,
  { label: string; icon: React.ComponentType<{ className?: string }> }
> = {
  csv: { label: 'CSV (.csv)', icon: Download },
  xlsx: { label: 'Excel (.xlsx)', icon: FileSpreadsheet },
  pdf: { label: 'PDF (.pdf)', icon: FileText },
};

export function ExportDropdown({
  onExport,
  disabled = false,
  label = 'Ekspor',
  formats = ['csv', 'xlsx', 'pdf'],
  align = 'right',
  className,
}: ExportDropdownProps) {
  const [open, setOpen] = React.useState(false);
  const containerRef = React.useRef<HTMLDivElement | null>(null);

  React.useEffect(() => {
    if (!open) return;

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        setOpen(false);
      }
    };

    const handleMouseDown = (event: MouseEvent) => {
      if (
        containerRef.current &&
        event.target instanceof Node &&
        !containerRef.current.contains(event.target)
      ) {
        setOpen(false);
      }
    };

    document.addEventListener('keydown', handleKeyDown);
    document.addEventListener('mousedown', handleMouseDown);
    return () => {
      document.removeEventListener('keydown', handleKeyDown);
      document.removeEventListener('mousedown', handleMouseDown);
    };
  }, [open]);

  const handleSelect = (format: ExportFormat) => {
    setOpen(false);
    void onExport(format);
  };

  return (
    <div ref={containerRef} className={cn('relative inline-block', className)}>
      <Button
        type="button"
        variant="outline"
        size="sm"
        disabled={disabled}
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen((prev) => !prev)}
      >
        <Download className="h-3.5 w-3.5" aria-hidden="true" />
        <span>{label}</span>
        <ChevronDown
          className={cn('h-3.5 w-3.5 transition-transform', open ? 'rotate-180' : '')}
          aria-hidden="true"
        />
      </Button>

      {open ? (
        <div
          role="menu"
          aria-label="Pilih format ekspor"
          className={cn(
            'absolute z-40 mt-1.5 w-44 rounded-lg border border-border bg-card p-1 shadow-lg',
            align === 'right' ? 'right-0' : 'left-0',
          )}
        >
          {formats.map((format) => {
            const meta = FORMAT_META[format];
            const Icon = meta.icon;
            return (
              <button
                key={format}
                type="button"
                role="menuitem"
                onClick={() => handleSelect(format)}
                className="flex w-full items-center gap-2 rounded-md px-2.5 py-2 text-left text-xs font-medium text-foreground hover:bg-secondary focus-visible:outline-2 focus-visible:outline-ring"
              >
                <Icon className="h-3.5 w-3.5 text-primary" aria-hidden="true" />
                <span>{meta.label}</span>
              </button>
            );
          })}
        </div>
      ) : null}
    </div>
  );
}
