import * as React from 'react';
import { CornerDownLeft, Search } from 'lucide-react';
import { Modal } from '@/components/ui/modal';
import { cn } from '@/lib/utils';

export interface QuickJumpItem {
  id?: string;
  label: string;
  to?: string;
  group: string;
  keywords?: string;
  icon: React.ComponentType<{ className?: string }>;
  onAction?: () => void;
}

interface QuickJumpPaletteProps {
  open: boolean;
  onClose: () => void;
  items: QuickJumpItem[];
  onSelect: (to: string) => void;
}

export function QuickJumpPalette({
  open,
  onClose,
  items,
  onSelect,
}: QuickJumpPaletteProps) {
  const [query, setQuery] = React.useState('');
  const [activeIndex, setActiveIndex] = React.useState(0);
  const inputRef = React.useRef<HTMLInputElement | null>(null);

  const filtered = React.useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return items;
    return items.filter((item) => {
      const haystack = `${item.label} ${item.group} ${item.to ?? ''} ${item.keywords ?? ''}`.toLowerCase();
      return haystack.includes(q);
    });
  }, [items, query]);

  const executeItem = (item: QuickJumpItem) => {
    if (item.onAction) {
      item.onAction();
      onClose();
      return;
    }
    if (item.to) {
      onSelect(item.to);
    }
  };

  React.useEffect(() => {
    if (!open) return;
    setQuery('');
    setActiveIndex(0);
    const frame = window.requestAnimationFrame(() => {
      inputRef.current?.focus();
    });
    return () => window.cancelAnimationFrame(frame);
  }, [open]);

  React.useEffect(() => {
    setActiveIndex(0);
  }, [query]);

  const handleKeyDown = (event: React.KeyboardEvent<HTMLInputElement>) => {
    if (filtered.length === 0) return;

    if (event.key === 'ArrowDown') {
      event.preventDefault();
      setActiveIndex((prev) => (prev + 1) % filtered.length);
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      setActiveIndex((prev) => (prev - 1 + filtered.length) % filtered.length);
    } else if (event.key === 'Enter') {
      event.preventDefault();
      const chosen = filtered[activeIndex] ?? filtered[0];
      if (chosen) {
        executeItem(chosen);
      }
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Navigasi Cepat"
      subtitle="Cari dan lompat ke menu yang sesuai hak akses Anda"
      size="md"
      bodyClassName="mt-3 space-y-3"
    >
      <div className="relative">
        <Search
          className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground"
          aria-hidden="true"
        />
        <input
          ref={inputRef}
          id="quick-jump-search"
          name="quick_jump_search"
          type="search"
          role="searchbox"
          aria-label="Cari halaman atau menu"
          placeholder="Ketik nama halaman (mis. Payroll, Absensi, Karyawan)…"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={handleKeyDown}
          className="h-10 w-full rounded-lg border border-border bg-background pl-9 pr-3 text-sm text-foreground placeholder:text-muted-foreground focus:border-primary focus:outline-none focus:ring-2 focus:ring-ring/25"
        />
      </div>

      <div
        role="listbox"
        aria-label="Hasil navigasi cepat"
        className="max-h-72 overflow-y-auto rounded-lg border border-border bg-card divide-y divide-border/60"
      >
        {filtered.length === 0 ? (
          <p className="px-4 py-6 text-center text-xs text-muted-foreground">
            Tidak ada menu yang cocok dengan pencarian Anda.
          </p>
        ) : (
          filtered.map((item, idx) => {
            const Icon = item.icon;
            const isSelected = idx === activeIndex;
            return (
              <button
                key={item.id ?? item.to ?? item.label}
                type="button"
                role="option"
                aria-selected={isSelected}
                onMouseEnter={() => setActiveIndex(idx)}
                onClick={() => executeItem(item)}
                className={cn(
                  'flex w-full items-center justify-between gap-3 px-3.5 py-2.5 text-left transition-colors',
                  isSelected
                    ? 'bg-accent text-accent-foreground'
                    : 'text-foreground hover:bg-secondary/60',
                )}
              >
                <span className="flex min-w-0 items-center gap-3">
                  <Icon className="h-4 w-4 shrink-0 text-primary" aria-hidden="true" />
                  <span className="min-w-0">
                    <span className="block truncate text-sm font-medium">{item.label}</span>
                    <span className="block truncate text-[11px] text-muted-foreground">
                      {item.group}
                    </span>
                  </span>
                </span>
                {isSelected ? (
                  <CornerDownLeft
                    className="h-3.5 w-3.5 shrink-0 text-primary"
                    aria-hidden="true"
                  />
                ) : null}
              </button>
            );
          })
        )}
      </div>

      <div className="flex items-center justify-between text-[11px] text-muted-foreground">
        <span>Gunakan ↑↓ untuk memilih, Enter untuk membuka</span>
        <kbd className="rounded border border-border bg-secondary px-1.5 py-0.5 font-mono text-[10px]">
          Esc
        </kbd>
      </div>
    </Modal>
  );
}
