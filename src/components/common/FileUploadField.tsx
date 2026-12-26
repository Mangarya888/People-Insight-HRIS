import * as React from 'react';
import { FileText, Upload, X } from 'lucide-react';
import { cn } from '@/lib/utils';

interface FileUploadFieldProps {
  id: string;
  label: string;
  file: File | null;
  accept?: string;
  placeholder?: string;
  helperText?: string;
  disabled?: boolean;
  onFileChange: (file: File | null) => void;
  className?: string;
}

function formatFileSize(bytes: number): string {
  if (bytes >= 1024 * 1024) {
    return `${(bytes / (1024 * 1024)).toFixed(1).replace('.', ',')} MB`;
  }
  return `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

export function FileUploadField({
  id,
  label,
  file,
  accept = '.jpg,.jpeg,.png,.pdf,image/jpeg,image/png,application/pdf',
  placeholder = 'Pilih berkas (JPG/PNG/PDF)',
  helperText = 'Format JPG, PNG, atau PDF · Maks. 1 MB',
  disabled = false,
  onFileChange,
  className,
}: FileUploadFieldProps) {
  const inputRef = React.useRef<HTMLInputElement | null>(null);

  const handleInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const nextFile = e.target.files?.[0] ?? null;
    onFileChange(nextFile);
  };

  const handleClear = () => {
    if (inputRef.current) {
      inputRef.current.value = '';
    }
    onFileChange(null);
  };

  return (
    <div className={cn('space-y-1.5', className)}>
      <label htmlFor={id} className="block text-xs font-medium text-foreground">
        {label}
      </label>
      <input
        ref={inputRef}
        id={id}
        type="file"
        accept={accept}
        disabled={disabled}
        onChange={handleInputChange}
        className="sr-only"
      />
      {!file ? (
        <label
          htmlFor={id}
          className={cn(
            'flex min-h-[44px] w-full items-center justify-between gap-3 rounded-lg border border-dashed border-border-strong bg-secondary/40 px-3.5 py-2.5 text-sm transition-colors',
            disabled
              ? 'cursor-not-allowed opacity-60'
              : 'cursor-pointer hover:border-primary hover:bg-accent/40',
          )}
        >
          <span className="flex min-w-0 items-center gap-2.5">
            <span className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-md bg-card text-primary border border-border">
              <Upload className="h-4 w-4" aria-hidden="true" />
            </span>
            <span className="min-w-0">
              <span className="block truncate text-xs font-medium text-foreground">
                {placeholder}
              </span>
              <span className="block truncate text-[11px] text-muted-foreground">
                {helperText}
              </span>
            </span>
          </span>
          <span className="shrink-0 rounded-md border border-border bg-card px-2.5 py-1 text-xs font-medium text-foreground">
            Telusuri
          </span>
        </label>
      ) : (
        <div className="flex min-h-[44px] items-center justify-between gap-2 rounded-lg border border-border bg-secondary/50 pl-3 pr-1 py-1.5">
          <div className="flex min-w-0 items-center gap-2.5">
            <FileText className="h-4 w-4 shrink-0 text-primary" aria-hidden="true" />
            <div className="min-w-0">
              <p className="truncate text-xs font-medium text-foreground">{file.name}</p>
              <p className="text-[11px] text-muted-foreground tabular-nums">
                {formatFileSize(file.size)}
              </p>
            </div>
          </div>
          <div className="flex shrink-0 items-center gap-1">
            <label
              htmlFor={id}
              className="inline-flex min-h-[44px] items-center rounded-md px-2 text-xs font-medium text-primary hover:bg-accent cursor-pointer"
            >
              Ganti
            </label>
            <button
              type="button"
              onClick={handleClear}
              disabled={disabled}
              aria-label="Hapus berkas terpilih"
              className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-md text-muted-foreground hover:bg-[var(--danger-bg)] hover:text-[var(--danger-text)] focus-visible:outline-2 focus-visible:outline-ring"
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
