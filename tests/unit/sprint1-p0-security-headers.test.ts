import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

interface VercelConfig {
  rewrites?: Array<{ source: string; destination: string }>;
  headers?: Array<{
    source: string;
    headers: Array<{ key: string; value: string }>;
  }>;
}

describe('Sprint 1 — [CODE-P0-6] Vercel HTTP Security Headers & CSP', () => {
  it('preserves SPA rewrite and defines strict security headers compatible with Supabase REST/Realtime, Signed URLs, and jsPDF/XLSX blobs', () => {
    const raw = readFileSync(resolve(process.cwd(), 'vercel.json'), 'utf8');
    const parsed = JSON.parse(raw) as VercelConfig;

    expect(parsed.rewrites).toContainEqual({
      source: '/(.*)',
      destination: '/index.html',
    });

    const catchAllRule = parsed.headers?.find((h) => h.source === '/(.*)');
    expect(catchAllRule).toBeDefined();

    const headerMap = new Map(
      (catchAllRule?.headers ?? []).map((item) => [item.key, item.value]),
    );

    expect(headerMap.get('X-Frame-Options')).toBe('DENY');
    expect(headerMap.get('X-Content-Type-Options')).toBe('nosniff');
    expect(headerMap.get('Referrer-Policy')).toBe('strict-origin-when-cross-origin');
    expect(headerMap.get('Permissions-Policy')).toBe(
      'camera=(self), geolocation=(self), microphone=()',
    );

    const csp = headerMap.get('Content-Security-Policy') ?? '';
    expect(csp).toContain("default-src 'self'");
    expect(csp).toContain("frame-ancestors 'none'");
    expect(csp).toContain('https://*.supabase.co');
    expect(csp).toContain('wss://*.supabase.co');
    expect(csp).toContain('blob:');
  });
});
