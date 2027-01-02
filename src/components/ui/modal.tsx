import * as React from 'react';
import { createPortal } from 'react-dom';
import { X } from 'lucide-react';
import { cn } from '@/lib/utils';

const FOCUSABLE_SELECTOR = [
  'a[href]',
  'button:not(:disabled)',
  'textarea:not(:disabled)',
  'input:not(:disabled):not([type="hidden"])',
  'select:not(:disabled)',
  'iframe',
  '[tabindex]:not([tabindex="-1"])',
].join(', ');

const SIZE_CLASS: Record<'sm' | 'md' | 'lg' | 'xl' | '2xl' | '3xl', string> = {
  sm: 'max-w-sm',
  md: 'max-w-md',
  lg: 'max-w-lg',
  xl: 'max-w-xl',
  '2xl': 'max-w-2xl',
  '3xl': 'max-w-3xl',
};

const openModalStack: string[] = [];

function safeFocusReturn(el: HTMLElement | null) {
  if (!el || !el.isConnected) return;
  try {
    el.focus({ preventScroll: true });
  } catch {
    el.focus();
  }
}

export interface ModalProps {
  open: boolean;
  onClose: () => void;
  title: React.ReactNode;
  subtitle?: React.ReactNode;
  ariaLabel?: string;
  variant?: 'dialog' | 'drawer';
  size?: 'sm' | 'md' | 'lg' | 'xl' | '2xl' | '3xl';
  headerActions?: React.ReactNode;
  showCloseButton?: boolean;
  closeButtonLabel?: string;
  closeOnBackdrop?: boolean;
  closeOnEscape?: boolean;
  closeDisabled?: boolean;
  panelClassName?: string;
  headerClassName?: string;
  bodyClassName?: string;
  children: React.ReactNode;
}

export function Modal({
  open,
  onClose,
  title,
  subtitle,
  ariaLabel,
  variant = 'dialog',
  size = 'md',
  headerActions,
  showCloseButton = true,
  closeButtonLabel = 'Tutup dialog',
  closeOnBackdrop = true,
  closeOnEscape = true,
  closeDisabled = false,
  panelClassName,
  headerClassName,
  bodyClassName,
  children,
}: ModalProps) {
  const titleId = React.useId();
  const modalInstanceId = React.useId();
  const panelRef = React.useRef<HTMLDivElement | null>(null);
  const previousFocusRef = React.useRef<HTMLElement | null>(null);
  const onCloseRef = React.useRef(onClose);
  const closeOnEscapeRef = React.useRef(closeOnEscape);
  const closeDisabledRef = React.useRef(closeDisabled);

  React.useEffect(() => {
    onCloseRef.current = onClose;
  }, [onClose]);

  React.useEffect(() => {
    closeOnEscapeRef.current = closeOnEscape;
  }, [closeOnEscape]);

  React.useEffect(() => {
    closeDisabledRef.current = closeDisabled;
  }, [closeDisabled]);

  React.useEffect(() => {
    if (!open) return;

    openModalStack.push(modalInstanceId);
    previousFocusRef.current =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;

    const panel = panelRef.current;
    if (panel) {
      const focusables = Array.from(
        panel.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR),
      );
      if (focusables.length > 0) {
        focusables[0].focus();
      } else {
        panel.focus();
      }
    }

    const handleKeyDown = (event: KeyboardEvent) => {
      const isTopmost =
        openModalStack.length === 0 ||
        openModalStack[openModalStack.length - 1] === modalInstanceId;
      if (!isTopmost) return;

      if (event.key === 'Escape') {
        if (!closeOnEscapeRef.current || closeDisabledRef.current) return;
        event.preventDefault();
        onCloseRef.current();
        return;
      }

      if (event.key !== 'Tab') return;

      const currentPanel = panelRef.current;
      if (!currentPanel) return;

      const focusables = Array.from(
        currentPanel.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR),
      );

      if (focusables.length === 0) {
        event.preventDefault();
        currentPanel.focus();
        return;
      }

      const first = focusables[0];
      const last = focusables[focusables.length - 1];
      const active = document.activeElement as HTMLElement | null;

      if (event.shiftKey) {
        if (!active || active === first || !currentPanel.contains(active)) {
          event.preventDefault();
          last.focus();
        }
      } else if (!active || active === last || !currentPanel.contains(active)) {
        event.preventDefault();
        first.focus();
      }
    };

    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('keydown', handleKeyDown);
      const stackIdx = openModalStack.lastIndexOf(modalInstanceId);
      if (stackIdx !== -1) {
        openModalStack.splice(stackIdx, 1);
      }
      const prev = previousFocusRef.current;
      previousFocusRef.current = null;
      if (prev && prev.isConnected) {
        safeFocusReturn(prev);
        if (typeof window !== 'undefined' && typeof window.requestAnimationFrame === 'function') {
          window.requestAnimationFrame(() => {
            if (
              prev.isConnected &&
              (document.activeElement === document.body || document.activeElement === null)
            ) {
              safeFocusReturn(prev);
            }
          });
        }
      }
    };
  }, [open, modalInstanceId]);

  if (!open) return null;

  const isDrawer = variant === 'drawer';

  const modalContent = (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={ariaLabel}
      aria-labelledby={ariaLabel ? undefined : titleId}
      onMouseDown={(e) => {
        if (closeOnBackdrop && !closeDisabled && e.target === e.currentTarget) {
          onClose();
        }
      }}
      className={cn(
        'fixed inset-0 z-50 flex bg-sidebar/45 backdrop-blur-[1px]',
        isDrawer ? 'justify-end' : 'items-center justify-center p-3 sm:p-4',
      )}
    >
      <div
        ref={panelRef}
        tabIndex={-1}
        className={cn(
          'w-full border border-border bg-card text-card-foreground shadow-lg focus:outline-none',
          isDrawer
            ? cn(
                'pi-fade-in h-full overflow-y-auto border-y-0 border-r-0 p-5 sm:p-6',
                SIZE_CLASS[size],
              )
            : cn('pi-modal-in max-h-[90vh] overflow-y-auto rounded-xl p-5 sm:p-6', SIZE_CLASS[size]),
          panelClassName,
        )}
      >
        <div
          className={cn(
            'flex items-start justify-between gap-3 border-b border-border pb-3',
            headerClassName,
          )}
        >
          <div className="min-w-0">
            <h2 id={titleId} className="text-base font-semibold text-foreground">
              {title}
            </h2>
            {subtitle ? (
              <p className="mt-0.5 text-xs text-muted-foreground">{subtitle}</p>
            ) : null}
          </div>
          <div className="flex shrink-0 items-center gap-2">
            {headerActions}
            {showCloseButton ? (
              <button
                type="button"
                onClick={onClose}
                disabled={closeDisabled}
                aria-label={closeButtonLabel}
                className="rounded-lg p-1.5 text-muted-foreground hover:bg-secondary hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring disabled:opacity-50"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            ) : null}
          </div>
        </div>
        <div className={cn('mt-4', bodyClassName)}>{children}</div>
      </div>
    </div>
  );

  return typeof document !== 'undefined' ? createPortal(modalContent, document.body) : modalContent;
}
