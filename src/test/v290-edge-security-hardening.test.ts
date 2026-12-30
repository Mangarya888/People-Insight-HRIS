import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const EDGE_FN_PATH = resolve(
  process.cwd(),
  'supabase/functions/admin-account-lifecycle/index.ts',
);
const EDGE_FN_SOURCE = readFileSync(EDGE_FN_PATH, 'utf8');

function extractFunctionBody(source: string, fnName: string): string {
  const start = source.indexOf(`async function ${fnName}(`);
  expect(start, `Function ${fnName} must exist`).toBeGreaterThan(-1);
  const nextFn = source.indexOf('\nasync function ', start + 1);
  const serveStart = source.indexOf('\nDeno.serve(', start + 1);
  const candidates = [nextFn, serveStart].filter((idx) => idx > start);
  const end = candidates.length > 0 ? Math.min(...candidates) : source.length;
  return source.slice(start, end);
}

function extractIsAllowedOriginBody(source: string): string {
  const start = source.indexOf('function isAllowedOrigin(');
  expect(start, 'Function isAllowedOrigin must exist').toBeGreaterThan(-1);
  const nextFn = source.indexOf('\nfunction ', start + 1);
  return source.slice(start, nextFn > start ? nextFn : source.length);
}

// Mirrors the exact strict CORS allowlist enforced in admin-account-lifecycle/index.ts
const STATIC_ALLOWED_ORIGINS = new Set<string>([
  'https://peopleinsight.vercel.app',
  'http://localhost:5173',
  'http://127.0.0.1:5173',
]);

function isStrictAllowedOrigin(origin: string | null, envAllowedOrigins = ''): boolean {
  if (!origin) return false;
  if (STATIC_ALLOWED_ORIGINS.has(origin)) return true;
  const configured = new Set(
    envAllowedOrigins
      .split(',')
      .map((part) => part.trim())
      .filter((part) => part.length > 0 && part !== '*'),
  );
  return configured.has(origin);
}

// Mirrors the exact suspension predicate enforced in admin-account-lifecycle/index.ts
function isUserBannedPolicy(bannedUntil: unknown, nowMs: number): boolean {
  if (typeof bannedUntil !== 'string' || bannedUntil.trim().length === 0) {
    return false;
  }
  const parsedMs = Date.parse(bannedUntil);
  return Number.isFinite(parsedMs) && parsedMs > nowMs;
}

// Mirrors the exact caller-vs-target privilege guard in admin-account-lifecycle/index.ts
type CallerTier = 'global_super_admin' | 'group_admin' | 'company_admin';
type EffectiveRole = 'global_super_admin' | 'group_admin' | 'company_admin' | 'employee';

function isActionAllowedOnTarget(
  action: 'reset_password' | 'set_account_status' | 'update_account_role',
  callerTier: CallerTier,
  targetRole: EffectiveRole,
  isSelf = false,
): boolean {
  if (isSelf) return false;
  const targetIsElevated =
    targetRole === 'global_super_admin' || targetRole === 'group_admin';
  if (action === 'update_account_role') {
    return !targetIsElevated;
  }
  if (callerTier === 'company_admin' || callerTier === 'group_admin') {
    return !targetIsElevated;
  }
  return true;
}

describe('v2.9.0 Wave 1 — admin-account-lifecycle Edge Function Security Hardening', () => {
  describe('P0-1: Block group_admin & company_admin privilege escalation on elevated accounts', () => {
    it('enforces hasProtectedElevatedPrivilege for both group_admin and company_admin in handleResetPassword', () => {
      const body = extractFunctionBody(EDGE_FN_SOURCE, 'handleResetPassword');

      expect(body).toMatch(
        /if\s*\(\s*callerTier === 'company_admin'\s*\|\|\s*callerTier === 'group_admin'\s*\)/,
      );
      expect(body).toContain('hasProtectedElevatedPrivilege(');
      expect(body).toContain('jsonResponse(req, 403');
      expect(body).toContain('Admin Grup tidak diperbolehkan mereset kata sandi');
      expect(body).toContain('Admin Perusahaan tidak diperbolehkan mereset kata sandi');
    });

    it('enforces hasProtectedElevatedPrivilege for both group_admin and company_admin in handleSetAccountStatus', () => {
      const body = extractFunctionBody(EDGE_FN_SOURCE, 'handleSetAccountStatus');

      expect(body).toMatch(
        /if\s*\(\s*callerTier === 'company_admin'\s*\|\|\s*callerTier === 'group_admin'\s*\)/,
      );
      expect(body).toContain('hasProtectedElevatedPrivilege(');
      expect(body).toContain('jsonResponse(req, 403');
      expect(body).toContain('Admin Grup tidak diperbolehkan mengubah status akun');
      expect(body).toContain('Admin Perusahaan tidak diperbolehkan mengubah status akun');
    });

    it('keeps unconditional elevated target protection in handleUpdateAccountRole', () => {
      const body = extractFunctionBody(EDGE_FN_SOURCE, 'handleUpdateAccountRole');
      expect(body).toContain('hasProtectedElevatedPrivilege(');
      expect(body).toContain('jsonResponse(req, 403');
    });

    it('enforces strict tier matrix across reset_password, set_account_status, and update_account_role', () => {
      // group_admin MUST NOT reset password or suspend/modify global_super_admin or peer group_admin
      expect(isActionAllowedOnTarget('reset_password', 'group_admin', 'global_super_admin')).toBe(
        false,
      );
      expect(isActionAllowedOnTarget('reset_password', 'group_admin', 'group_admin')).toBe(false);
      expect(
        isActionAllowedOnTarget('set_account_status', 'group_admin', 'global_super_admin'),
      ).toBe(false);
      expect(isActionAllowedOnTarget('set_account_status', 'group_admin', 'group_admin')).toBe(
        false,
      );

      // group_admin MAY manage company_admin & employee
      expect(isActionAllowedOnTarget('reset_password', 'group_admin', 'company_admin')).toBe(true);
      expect(isActionAllowedOnTarget('reset_password', 'group_admin', 'employee')).toBe(true);
      expect(isActionAllowedOnTarget('set_account_status', 'group_admin', 'company_admin')).toBe(
        true,
      );
      expect(isActionAllowedOnTarget('set_account_status', 'group_admin', 'employee')).toBe(true);

      // company_admin MUST NOT touch elevated accounts
      expect(
        isActionAllowedOnTarget('reset_password', 'company_admin', 'global_super_admin'),
      ).toBe(false);
      expect(isActionAllowedOnTarget('reset_password', 'company_admin', 'group_admin')).toBe(false);
      expect(
        isActionAllowedOnTarget('set_account_status', 'company_admin', 'global_super_admin'),
      ).toBe(false);
      expect(isActionAllowedOnTarget('set_account_status', 'company_admin', 'group_admin')).toBe(
        false,
      );

      // global_super_admin retains authority to reset/suspend lower tiers (incl. group_admin)
      expect(
        isActionAllowedOnTarget('reset_password', 'global_super_admin', 'group_admin'),
      ).toBe(true);
      expect(
        isActionAllowedOnTarget('set_account_status', 'global_super_admin', 'group_admin'),
      ).toBe(true);
      expect(
        isActionAllowedOnTarget('reset_password', 'global_super_admin', 'company_admin'),
      ).toBe(true);
      // Anti-self-lockout always blocks self regardless of tier
      expect(
        isActionAllowedOnTarget('set_account_status', 'global_super_admin', 'global_super_admin', true),
      ).toBe(false);
    });
  });

  describe('P0-2 / v2.9.1: Strict static & ALLOWED_ORIGINS CORS allowlist (zero wildcard Vercel regex)', () => {
    it('removes VERCEL_PREVIEW_ORIGIN_REGEX so third-party peopleinsight-*.vercel.app origins cannot bypass CORS', () => {
      expect(EDGE_FN_SOURCE).not.toContain('VERCEL_PREVIEW_ORIGIN_REGEX');
      expect(EDGE_FN_SOURCE).not.toMatch(/\.vercel\.app\$\//i);

      const fnBody = extractIsAllowedOriginBody(EDGE_FN_SOURCE);
      expect(fnBody).toContain('STATIC_ALLOWED_ORIGINS.has(origin)');
      expect(fnBody).toContain('getConfiguredAllowedOrigins().has(origin)');
      expect(fnBody).not.toContain('.test(');

      // Static production & local dev origins allowed
      expect(isStrictAllowedOrigin('https://peopleinsight.vercel.app')).toBe(true);
      expect(isStrictAllowedOrigin('http://localhost:5173')).toBe(true);
      expect(isStrictAllowedOrigin('http://127.0.0.1:5173')).toBe(true);

      // Third-party & unconfigured Vercel preview deployments strictly blocked
      const blockedOrigins = [
        'https://peopleinsight-attacker.vercel.app',
        'https://people-insight-pr-123.vercel.app',
        'https://evil.vercel.app',
        'https://peopleinsight.vercel.app.evil.com',
        'http://peopleinsight.vercel.app',
        '',
      ];
      for (const origin of blockedOrigins) {
        expect(isStrictAllowedOrigin(origin), `Expected blocked origin: ${origin}`).toBe(false);
      }

      // Explicit ALLOWED_ORIGINS env entries are honored while wildcard '*' is ignored
      const explicitEnv = 'https://staging.peopleinsight.example, *, https://preview.example';
      expect(isStrictAllowedOrigin('https://staging.peopleinsight.example', explicitEnv)).toBe(true);
      expect(isStrictAllowedOrigin('https://preview.example', explicitEnv)).toBe(true);
      expect(isStrictAllowedOrigin('https://peopleinsight-attacker.vercel.app', explicitEnv)).toBe(
        false,
      );
      expect(isStrictAllowedOrigin('*', explicitEnv)).toBe(false);
    });

    it('preserves static production/local-dev origins and parses ALLOWED_ORIGINS env safely', () => {
      expect(EDGE_FN_SOURCE).toContain("'https://peopleinsight.vercel.app'");
      expect(EDGE_FN_SOURCE).toContain("'http://localhost:5173'");
      expect(EDGE_FN_SOURCE).toContain("'http://127.0.0.1:5173'");
      expect(EDGE_FN_SOURCE).toContain("Deno.env.get('ALLOWED_ORIGINS')");
      expect(EDGE_FN_SOURCE).toContain("trimmed !== '*'");
      expect(EDGE_FN_SOURCE).toContain('getConfiguredAllowedOrigins().has(origin)');
    });
  });

  describe('P0-3: Enforce banned_until suspension check on caller JWT before any admin action', () => {
    it('rejects suspended caller immediately after supabaseUser.auth.getUser with HTTP 403 ACCOUNT_SUSPENDED', () => {
      const serveStart = EDGE_FN_SOURCE.indexOf('Deno.serve(');
      expect(serveStart).toBeGreaterThan(-1);
      const serveBody = EDGE_FN_SOURCE.slice(serveStart);

      const getUserIdx = serveBody.indexOf('supabaseUser.auth.getUser(token)');
      const jwtBanCheckIdx = serveBody.indexOf('isUserBanned(userData.user.banned_until)');
      const jsonParseIdx = serveBody.indexOf('req.json()');
      const adminBanCheckIdx = serveBody.indexOf(
        'isUserBanned(adminCallerRes.data.user.banned_until)',
      );
      const verifyTierIdx = serveBody.indexOf('verifyCallerAdminTier(');
      const switchActionIdx = serveBody.indexOf('switch (action)');

      expect(getUserIdx).toBeGreaterThan(-1);
      expect(jwtBanCheckIdx).toBeGreaterThan(getUserIdx);
      expect(jwtBanCheckIdx).toBeLessThan(jsonParseIdx);
      expect(adminBanCheckIdx).toBeGreaterThan(jsonParseIdx);
      expect(adminBanCheckIdx).toBeLessThan(verifyTierIdx);
      expect(verifyTierIdx).toBeLessThan(switchActionIdx);

      // Verify HTTP 403 + ACCOUNT_SUSPENDED code on both suspension guards
      const jwtGuardSnippet = serveBody.slice(jwtBanCheckIdx, jwtBanCheckIdx + 260);
      expect(jwtGuardSnippet).toContain('jsonResponse(req, 403');
      expect(jwtGuardSnippet).toContain("code: 'ACCOUNT_SUSPENDED'");

      const adminGuardSnippet = serveBody.slice(adminBanCheckIdx, adminBanCheckIdx + 260);
      expect(adminGuardSnippet).toContain('jsonResponse(req, 403');
      expect(adminGuardSnippet).toContain("code: 'ACCOUNT_SUSPENDED'");
    });

    it('evaluates banned_until timestamps accurately across future, past, zero, and malformed values', () => {
      const nowMs = Date.parse('2026-12-30T10:00:00.000Z');

      expect(isUserBannedPolicy('2126-12-30T10:00:00.000Z', nowMs)).toBe(true);
      expect(isUserBannedPolicy('2026-12-30T10:00:00.001Z', nowMs)).toBe(true);

      expect(isUserBannedPolicy('2026-12-30T10:00:00.000Z', nowMs)).toBe(false);
      expect(isUserBannedPolicy('2026-12-29T23:59:59.000Z', nowMs)).toBe(false);
      expect(isUserBannedPolicy('0001-01-01T00:00:00Z', nowMs)).toBe(false);
      expect(isUserBannedPolicy(null, nowMs)).toBe(false);
      expect(isUserBannedPolicy(undefined, nowMs)).toBe(false);
      expect(isUserBannedPolicy('', nowMs)).toBe(false);
      expect(isUserBannedPolicy('invalid-date', nowMs)).toBe(false);
    });
  });
});
