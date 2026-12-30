import * as React from 'react';
import { AlertTriangle, RefreshCw } from 'lucide-react';
import { Button } from '@/components/ui/button';

export interface ErrorBoundaryProps {
  children: React.ReactNode;
  variant?: 'root' | 'section';
  resetKey?: string | number;
  onReload?: () => void;
}

interface ErrorBoundaryState {
  hasError: boolean;
  isChunkError: boolean;
}

export function isChunkLoadError(error: unknown): boolean {
  if (!error) return false;
  const name =
    typeof error === 'object' && error !== null && 'name' in error
      ? String((error as { name?: unknown }).name ?? '')
      : '';
  const message =
    error instanceof Error
      ? error.message
      : typeof error === 'object' && error !== null && 'message' in error
        ? String((error as { message?: unknown }).message ?? '')
        : String(error);

  return (
    name === 'ChunkLoadError' ||
    /ChunkLoadError|Loading chunk|Failed to fetch dynamically imported module|Importing a module script failed|error loading dynamically imported module/i.test(
      message,
    )
  );
}

export class ErrorBoundary extends React.Component<ErrorBoundaryProps, ErrorBoundaryState> {
  constructor(props: ErrorBoundaryProps) {
    super(props);
    this.state = {
      hasError: false,
      isChunkError: false,
    };
  }

  static getDerivedStateFromError(error: unknown): ErrorBoundaryState {
    return {
      hasError: true,
      isChunkError: isChunkLoadError(error),
    };
  }

  componentDidCatch(error: Error, errorInfo: React.ErrorInfo): void {
    if (import.meta.env.DEV) {
      console.error('[ErrorBoundary] Uncaught UI error:', error, errorInfo.componentStack);
    }
  }

  componentDidUpdate(prevProps: ErrorBoundaryProps): void {
    if (this.state.hasError && prevProps.resetKey !== this.props.resetKey) {
      this.setState({ hasError: false, isChunkError: false });
    }
  }

  private handleReload = () => {
    if (this.props.onReload) {
      this.props.onReload();
      return;
    }
    window.location.reload();
  };

  render(): React.ReactNode {
    if (!this.state.hasError) {
      return this.props.children;
    }

    const isRoot = (this.props.variant ?? 'root') === 'root';
    const title = this.state.isChunkError
      ? 'Modul halaman perlu dimuat ulang'
      : 'Terjadi kesalahan saat memuat halaman';
    const description = this.state.isChunkError
      ? 'Versi aplikasi terbaru mungkin sudah tersedia atau berkas halaman gagal diunduh. Muat ulang halaman untuk melanjutkan.'
      : 'Tampilan mengalami kendala tak terduga. Muat ulang halaman untuk memulihkan sesi kerja Anda.';

    return (
      <div
        className={
          isRoot
            ? 'flex min-h-screen items-center justify-center bg-background p-6 text-foreground'
            : 'flex min-h-[320px] items-center justify-center py-10 px-4 text-foreground'
        }
      >
        <div
          role="alert"
          className="w-full max-w-md rounded-xl border border-border bg-card p-6 text-center shadow-sm space-y-4"
        >
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full border border-[var(--danger-border)] bg-[var(--danger-bg)] text-[var(--danger-text)]">
            <AlertTriangle className="h-6 w-6" aria-hidden="true" />
          </div>
          <div className="space-y-1.5">
            <h1 className="text-lg font-semibold text-foreground">{title}</h1>
            <p className="text-sm text-muted-foreground">{description}</p>
          </div>
          <div className="pt-1">
            <Button type="button" onClick={this.handleReload} className="w-full sm:w-auto">
              <RefreshCw className="h-4 w-4" aria-hidden="true" />
              Muat Ulang Halaman
            </Button>
          </div>
        </div>
      </div>
    );
  }
}
