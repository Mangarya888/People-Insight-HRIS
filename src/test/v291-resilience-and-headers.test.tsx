import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ErrorBoundary, isChunkLoadError } from '@/components/common/ErrorBoundary';

function ThrowingChild({ error }: { error: Error | null }) {
  if (error) {
    throw error;
  }
  return <div data-testid="healthy-child">Konten Normal</div>;
}

describe('v2.9.1 — ErrorBoundary Resilience, HSTS/CSP, Robots/Meta & Consistency', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('1. catches runtime errors, renders Indonesian fallback alert, and invokes reload handler on button click', () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const onReload = vi.fn();

    render(
      <ErrorBoundary variant="root" onReload={onReload}>
        <ThrowingChild error={new Error('Boom runtime crash')} />
      </ErrorBoundary>,
    );

    expect(screen.getByRole('alert')).toBeInTheDocument();
    expect(screen.getByText(/Terjadi kesalahan saat memuat halaman/i)).toBeInTheDocument();
    expect(screen.queryByTestId('healthy-child')).not.toBeInTheDocument();

    const reloadBtn = screen.getByRole('button', { name: /Muat Ulang Halaman/i });
    fireEvent.click(reloadBtn);
    expect(onReload).toHaveBeenCalledTimes(1);
  });

  it('2. detects lazy chunk load failures and renders tailored Indonesian chunk recovery message', () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const chunkError = new TypeError(
      'Failed to fetch dynamically imported module: https://peopleinsight.vercel.app/assets/AdminPayrollPage-abc.js',
    );
    expect(isChunkLoadError(chunkError)).toBe(true);
    expect(isChunkLoadError(new Error('Regular failure'))).toBe(false);

    const onReload = vi.fn();
    render(
      <ErrorBoundary variant="section" onReload={onReload}>
        <ThrowingChild error={chunkError} />
      </ErrorBoundary>,
    );

    expect(screen.getByRole('alert')).toBeInTheDocument();
    expect(screen.getByText(/Modul halaman perlu dimuat ulang/i)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /Muat Ulang Halaman/i }));
    expect(onReload).toHaveBeenCalledTimes(1);
  });

  it('3. resets local section ErrorBoundary cleanly when resetKey changes (route navigation)', () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});

    const { rerender } = render(
      <ErrorBoundary variant="section" resetKey="/admin/broken">
        <ThrowingChild error={new Error('Broken route')} />
      </ErrorBoundary>,
    );

    expect(screen.getByRole('alert')).toBeInTheDocument();

    rerender(
      <ErrorBoundary variant="section" resetKey="/admin/dashboard">
        <ThrowingChild error={null} />
      </ErrorBoundary>,
    );

    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(screen.getByTestId('healthy-child')).toBeInTheDocument();
  });

  it('4. wraps both App root and AppShell content outlet with ErrorBoundary without hardcoded hex', () => {
    const root = process.cwd();
    const ebSrc = readFileSync(resolve(root, 'src/components/common/ErrorBoundary.tsx'), 'utf8');
    expect(ebSrc).not.toMatch(/#[0-9a-fA-F]{3,8}\b/);

    const appSrc = readFileSync(resolve(root, 'src/app/App.tsx'), 'utf8');
    expect(appSrc).toContain('ErrorBoundary');

    const shellSrc = readFileSync(resolve(root, 'src/app/layouts/AppShell.tsx'), 'utf8');
    expect(shellSrc).toContain('<ErrorBoundary variant="section"');
  });

  it('5. enforces HSTS, lean self-hosted font CSP, robots.txt, meta description, noopener+noreferrer, and version 2.9.1', () => {
    const root = process.cwd();

    // vercel.json HSTS & CSP
    const vercel = JSON.parse(readFileSync(resolve(root, 'vercel.json'), 'utf8')) as {
      headers: Array<{ source: string; headers: Array<{ key: string; value: string }> }>;
    };
    const headers = new Map(
      (vercel.headers.find((h) => h.source === '/(.*)')?.headers ?? []).map((item) => [
        item.key,
        item.value,
      ]),
    );
    expect(headers.get('Strict-Transport-Security')).toBe('max-age=63072000; includeSubDomains');
    const csp = headers.get('Content-Security-Policy') ?? '';
    expect(csp).not.toContain('fonts.googleapis.com');
    expect(csp).not.toContain('fonts.gstatic.com');
    expect(csp).not.toContain('unsafe-eval');

    // public/robots.txt
    const robotsPath = resolve(root, 'public/robots.txt');
    expect(existsSync(robotsPath)).toBe(true);
    const robots = readFileSync(robotsPath, 'utf8');
    expect(robots).toMatch(/^User-agent:\s*\*/m);
    expect(robots).toMatch(/^Disallow:\s*\//m);

    // index.html meta description
    const html = readFileSync(resolve(root, 'index.html'), 'utf8');
    expect(html).toMatch(/<meta\s+name="description"\s+content="[^"]{20,}"/i);
    expect(html).not.toContain('fonts.googleapis.com');

    // package.json version (semver >= 2.9.1; bumped to 3.0.0 in v3.0.0 Wave C)
    const pkg = JSON.parse(readFileSync(resolve(root, 'package.json'), 'utf8')) as {
      version: string;
    };
    expect(pkg.version).toBe('3.3.0');

    // window.open noopener,noreferrer consistency
    const empPayrollSrc = readFileSync(
      resolve(root, 'src/features/payroll/EmployeePayrollPage.tsx'),
      'utf8',
    );
    const modalSrc = readFileSync(
      resolve(root, 'src/features/payroll/components/PayrollConfirmationModals.tsx'),
      'utf8',
    );
    expect(empPayrollSrc).toContain("window.open(previewUrl, '_blank', 'noopener,noreferrer')");
    expect(modalSrc).toContain("window.open(previewUrl, '_blank', 'noopener,noreferrer')");
  });
});
