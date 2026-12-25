<#
.SYNOPSIS
  PeopleInsight HRIS 2.0 — Isolated Local Database Verification Helper (G9 / DEF-G9.3-18).
.DESCRIPTION
  Memvalidasi kesiapan lingkungan lokal dan, jika diminta secara eksplisit dengan -RunLocalSuite
  dan -ConfirmLocalOnly, menerapkan migrasi lokal secara non-destruktif (supabase migration up),
  memverifikasi idempotensi seed.sql, menjalankan SELURUH 18 skrip acceptance/regression SQL,
  serta menjalankan regresi frontend terhadap instance PostgreSQL/Supabase LOKAL (127.0.0.1) saja.

  PENJAGAAN KEAMANAN KETAT:
  - Menolak seluruh URL atau host non-lokal (.supabase.co, IP publik/remote, production host).
  - Tidak membaca atau mencetak secret dari file .env*.
  - Berhenti seketika pada setiap kegagalan SQL (ON_ERROR_STOP=1).
  - Default mode (-CheckOnly) hanya memeriksa prasyarat tanpa mengubah database.
  - Tidak pernah menghapus volume Docker atau menjalankan db reset tanpa switch eksplisit -ResetLocalDb.
#>
[CmdletBinding()]
param(
  [switch]$CheckOnly,
  [switch]$RunLocalSuite,
  [switch]$ConfirmLocalOnly,
  [switch]$ResetLocalDb,
  [switch]$SkipFrontend,
  [string]$LocalPgUri = 'postgresql://postgres:postgres@127.0.0.1:54322/postgres'
)

Set-StrictMode -Version Latest
$ErrorActionPreference = 'Continue'

# Prepend standard Windows local toolchain paths (Docker, Scoop shims, PostgreSQL psql) if present
$extraPaths = @(
  'C:\Program Files\Docker\Docker\resources\bin',
  (Join-Path $env:USERPROFILE 'scoop\shims'),
  (Join-Path $env:USERPROFILE 'scoop\apps\postgresql\current\bin')
) | Where-Object { Test-Path $_ }
if ($extraPaths.Count -gt 0) {
  $env:PATH = (($extraPaths -join ';') + ';' + $env:PATH)
}

if (-not $CheckOnly -and -not $RunLocalSuite) {
  $CheckOnly = $true
}

function Assert-LocalDatabaseOnly {
  param([string]$UriString)

  if ([string]::IsNullOrWhiteSpace($UriString)) {
    throw 'SAFETY_BLOCK: LocalPgUri kosong.'
  }

  $parsed = $null
  if (-not [System.Uri]::TryCreate($UriString, [System.UriKind]::Absolute, [ref]$parsed)) {
    throw 'SAFETY_BLOCK: Format LocalPgUri tidak valid.'
  }

  $hostLower = $parsed.Host.ToLowerInvariant()
  if ($hostLower -notin @('127.0.0.1', 'localhost', '::1')) {
    throw "SAFETY_BLOCK: Host '$($parsed.Host)' BUKAN localhost/127.0.0.1. Eksekusi terhadap database remote/produksi DILARANG."
  }

  if ($UriString -match 'supabase\.co|pooler\.supabase\.com') {
    throw 'SAFETY_BLOCK: Terdeteksi domain Supabase cloud/produksi. Eksekusi dibatalkan.'
  }
}

function Get-SupabaseConfigPath {
  $jsonc = Join-Path (Get-Location) 'supabase\config.jsonc'
  if (Test-Path $jsonc) { return $jsonc }
  $toml = Join-Path (Get-Location) 'supabase\config.toml'
  if (Test-Path $toml) { return $toml }
  return $null
}

function Test-ToolAvailability {
  $tools = @(
    @{ Key = 'node'; Args = @('-v') },
    @{ Key = 'npm'; Args = @('-v') },
    @{ Key = 'git'; Args = @('--version') },
    @{ Key = 'docker'; Args = @('--version') },
    @{ Key = 'supabase'; Args = @('--version') },
    @{ Key = 'psql'; Args = @('--version') }
  )

  $missing = @()
  [Console]::Out.WriteLine('=== PeopleInsight G9 Environment Inspection ===')
  foreach ($tool in $tools) {
    $cmd = Get-Command $tool.Key -ErrorAction SilentlyContinue
    if ($null -eq $cmd) {
      [Console]::Out.WriteLine("[MISSING] $($tool.Key)")
      $missing += $tool.Key
    } else {
      $ver = & $tool.Key @($tool.Args) 2>&1
      if ($LASTEXITCODE -eq 0) {
        [Console]::Out.WriteLine("[OK]      $($tool.Key): $($ver -join ' ')")
      } else {
        [Console]::Out.WriteLine("[ERROR]   $($tool.Key): exit $LASTEXITCODE")
        $missing += $tool.Key
      }
    }
  }

  $cfgPath = Get-SupabaseConfigPath
  if ($null -ne $cfgPath) {
    [Console]::Out.WriteLine("[OK]      Konfigurasi Supabase ditemukan: $cfgPath")
  } else {
    [Console]::Out.WriteLine('[MISSING] supabase/config.jsonc (atau config.toml) belum dibuat (jalankan `supabase init`)')
    $missing += 'supabase-config'
  }

  $migCount = @(Get-ChildItem -Path 'supabase/migrations/*.sql' -ErrorAction SilentlyContinue).Count
  $testCount = @(Get-ChildItem -Path 'supabase/tests/*.sql' -ErrorAction SilentlyContinue).Count
  [Console]::Out.WriteLine("[OK]      Inventaris lokal: $migCount file migrasi, $testCount skrip SQL acceptance/regression")

  return ,$missing
}

$missingTools = Test-ToolAvailability

if ($CheckOnly -and -not $RunLocalSuite) {
  Write-Output ''
  Write-Output 'Mode: CheckOnly (tidak ada SQL atau perubahan database yang dijalankan).'
  if ($missingTools.Count -gt 0) {
    Write-Output "Prasyarat belum lengkap: $($missingTools -join ', ')."
    exit 1
  }
  exit 0
}

if (-not $ConfirmLocalOnly) {
  throw 'SAFETY_BLOCK: Tambahkan switch -ConfirmLocalOnly untuk mengonfirmasi target adalah database lokal terisolasi.'
}

Assert-LocalDatabaseOnly -UriString $LocalPgUri

if ($missingTools.Count -gt 0) {
  throw "ENV_BLOCKED: Alat/konfigurasi belum lengkap ($($missingTools -join ', ')). Tidak dapat menjalankan suite lokal."
}

Write-Output ''
Write-Output '=== Memulai Verifikasi Database Lokal (127.0.0.1) ==='

& docker info *> $null
if ($LASTEXITCODE -ne 0) {
  throw 'DOCKER_NOT_RUNNING: Docker Desktop belum aktif.'
}

Write-Output '[1/5] Memastikan PostgreSQL Supabase lokal berjalan...'
& psql "$LocalPgUri" -X -Atc "SELECT 1" *> $null
if ($LASTEXITCODE -ne 0) {
  & supabase start --exclude logflare,vector,imgproxy,edge-runtime,supavisor
  if ($LASTEXITCODE -ne 0) { throw "supabase start gagal (exit $LASTEXITCODE)." }
}

if ($ResetLocalDb) {
  Write-Output '[2/5] Menjalankan reset lokal bersih (supabase db reset)...'
  & supabase db reset
  if ($LASTEXITCODE -ne 0) { throw "supabase db reset gagal (exit $LASTEXITCODE)." }
} else {
  Write-Output '[2/5] Menerapkan migrasi tertunda secara non-destruktif (supabase migration up)...'
  & supabase migration up
  if ($LASTEXITCODE -ne 0) { throw "supabase migration up gagal (exit $LASTEXITCODE)." }
}

Write-Output '[3/5] Memverifikasi idempotensi supabase/seed.sql...'
& psql "$LocalPgUri" -X -v ON_ERROR_STOP=1 -f 'supabase/seed.sql'
if ($LASTEXITCODE -ne 0) { throw "seed.sql run #1 gagal (exit $LASTEXITCODE)." }
& psql "$LocalPgUri" -X -v ON_ERROR_STOP=1 -f 'supabase/seed.sql'
if ($LASTEXITCODE -ne 0) { throw "seed.sql run #2 (idempotency) gagal (exit $LASTEXITCODE)." }

Write-Output '[4/5] Menjalankan seluruh skrip SQL acceptance & regression tests secara berurutan...'
$testFiles = @(Get-ChildItem -Path 'supabase/tests/*.sql' | Sort-Object Name)
if ($testFiles.Count -lt 18) {
  throw "MISSING_TEST_FILE: Ditemukan hanya $($testFiles.Count) skrip SQL di supabase/tests (minimal 18)."
}

$passed = 0
foreach ($tf in $testFiles) {
  Write-Output " -> Menjalankan $($tf.Name) ..."
  & psql "$LocalPgUri" -X -v ON_ERROR_STOP=1 -f $tf.FullName *> $null
  if ($LASTEXITCODE -ne 0) {
    throw "SQL_TEST_FAILED: $($tf.Name) (exit $LASTEXITCODE)"
  }
  $passed += 1
  Write-Output " [PASS] $($tf.Name)"
}
Write-Output "Ringkasan SQL Acceptance: $passed/$($testFiles.Count) PASS."

if (-not $SkipFrontend) {
  Write-Output '[5/5] Menjalankan verifikasi frontend (lint, typecheck, test, build)...'
  & npm run lint
  if ($LASTEXITCODE -ne 0) { throw "npm run lint gagal (exit $LASTEXITCODE)." }
  & npm run typecheck
  if ($LASTEXITCODE -ne 0) { throw "npm run typecheck gagal (exit $LASTEXITCODE)." }
  & npm run test
  if ($LASTEXITCODE -ne 0) { throw "npm run test gagal (exit $LASTEXITCODE)." }
  & npm run build
  if ($LASTEXITCODE -ne 0) { throw "npm run build gagal (exit $LASTEXITCODE)." }
} else {
  Write-Output '[5/5] Verifikasi frontend dilewati (-SkipFrontend).'
}

Write-Output ''
Write-Output "VERIFIKASI DATABASE LOKAL SELESAI ($passed/$($testFiles.Count) SQL PASS)."
