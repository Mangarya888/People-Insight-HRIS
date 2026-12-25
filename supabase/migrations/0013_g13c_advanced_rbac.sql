-- PeopleInsight HRIS 2.0 — Migration 0013: G13C Advanced RBAC & Scope-Based Delegation
-- Additive migration built strictly on G1-G6 baseline (0001-0006) + G13B org entities (0012).
-- Preserves profiles.role IN ('admin', 'employee'), retains legacy admin compatibility fallback,
-- keeps 'company' scope as a reserved contract only (multi-company NOT activated),
-- and enforces all authorization and anti-escalation checks inside PostgreSQL.

CREATE EXTENSION IF NOT EXISTS btree_gist;

-- ============================================================================
-- 1. TABLES
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.roles (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  code text NOT NULL UNIQUE CHECK (char_length(trim(code)) BETWEEN 2 AND 40),
  name text NOT NULL CHECK (char_length(trim(name)) BETWEEN 2 AND 100),
  hierarchy_rank integer NOT NULL CHECK (hierarchy_rank BETWEEN 1 AND 100),
  is_system boolean NOT NULL DEFAULT false,
  description text,
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.permissions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  code text NOT NULL UNIQUE CHECK (char_length(trim(code)) BETWEEN 3 AND 80),
  category text NOT NULL CHECK (char_length(trim(category)) BETWEEN 2 AND 40),
  name text NOT NULL CHECK (char_length(trim(name)) BETWEEN 2 AND 100),
  description text,
  is_sensitive_delegation boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.role_permissions (
  role_id uuid NOT NULL REFERENCES public.roles(id) ON DELETE RESTRICT,
  permission_id uuid NOT NULL REFERENCES public.permissions(id) ON DELETE RESTRICT,
  granted_by uuid REFERENCES public.profiles(id) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (role_id, permission_id)
);

CREATE TABLE IF NOT EXISTS public.user_role_assignments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  profile_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  role_id uuid NOT NULL REFERENCES public.roles(id) ON DELETE RESTRICT,
  scope_type text NOT NULL CHECK (scope_type IN ('global', 'company', 'business_unit', 'department', 'branch')),
  scope_id uuid,
  effective_from date NOT NULL DEFAULT public.today_wita(),
  effective_to date,
  assigned_by uuid REFERENCES public.profiles(id) ON DELETE RESTRICT,
  note text,
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT ura_scope_consistency CHECK (
    (scope_type = 'global' AND scope_id IS NULL)
    OR (scope_type <> 'global' AND scope_id IS NOT NULL)
  ),
  CONSTRAINT ura_valid_dates CHECK (effective_to IS NULL OR effective_to >= effective_from)
);

ALTER TABLE public.user_role_assignments
  DROP CONSTRAINT IF EXISTS ura_no_duplicate_overlap;
ALTER TABLE public.user_role_assignments
  ADD CONSTRAINT ura_no_duplicate_overlap
  EXCLUDE USING gist (
    profile_id WITH =,
    role_id WITH =,
    scope_type WITH =,
    COALESCE(scope_id, '00000000-0000-0000-0000-000000000000'::uuid) WITH =,
    daterange(effective_from, COALESCE(effective_to, '9999-12-31'::date), '[]') WITH &&
  )
  WHERE (is_active = true);

CREATE TABLE IF NOT EXISTS public.permission_delegations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  delegator_profile_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  delegate_profile_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  delegated_permissions text[] NOT NULL CHECK (cardinality(delegated_permissions) >= 1),
  scope_type text NOT NULL CHECK (scope_type IN ('global', 'company', 'business_unit', 'department', 'branch')),
  scope_id uuid,
  valid_from timestamptz NOT NULL,
  valid_until timestamptz NOT NULL,
  revoked_at timestamptz,
  revoked_by uuid REFERENCES public.profiles(id) ON DELETE RESTRICT,
  revoke_reason text,
  reason text NOT NULL CHECK (char_length(trim(reason)) BETWEEN 3 AND 400),
  created_by uuid REFERENCES public.profiles(id) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT pd_no_self_delegation CHECK (delegator_profile_id <> delegate_profile_id),
  CONSTRAINT pd_valid_window CHECK (valid_until > valid_from),
  CONSTRAINT pd_scope_consistency CHECK (
    (scope_type = 'global' AND scope_id IS NULL)
    OR (scope_type <> 'global' AND scope_id IS NOT NULL)
  )
);

CREATE TABLE IF NOT EXISTS public.rbac_audit_logs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  actor_profile_id uuid REFERENCES public.profiles(id) ON DELETE RESTRICT,
  action text NOT NULL CHECK (action IN (
    'role_upserted',
    'permission_updated',
    'role_assigned',
    'role_assignment_updated',
    'scope_changed',
    'delegation_created',
    'delegation_revoked'
  )),
  target_type text NOT NULL CHECK (char_length(trim(target_type)) BETWEEN 2 AND 40),
  target_id text NOT NULL CHECK (char_length(trim(target_id)) BETWEEN 1 AND 80),
  scope_type text,
  scope_id uuid,
  details jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- Indexes & triggers
CREATE INDEX IF NOT EXISTS idx_ura_profile_active ON public.user_role_assignments(profile_id, is_active, effective_from DESC);
CREATE INDEX IF NOT EXISTS idx_ura_scope ON public.user_role_assignments(scope_type, scope_id);
CREATE INDEX IF NOT EXISTS idx_pd_delegate_active ON public.permission_delegations(delegate_profile_id, valid_from, valid_until) WHERE revoked_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_pd_delegator ON public.permission_delegations(delegator_profile_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_rbac_audit_created ON public.rbac_audit_logs(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_rbac_audit_action ON public.rbac_audit_logs(action, created_at DESC);

DROP TRIGGER IF EXISTS trg_roles_updated_at ON public.roles;
CREATE TRIGGER trg_roles_updated_at
  BEFORE UPDATE ON public.roles
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

DROP TRIGGER IF EXISTS trg_ura_updated_at ON public.user_role_assignments;
CREATE TRIGGER trg_ura_updated_at
  BEFORE UPDATE ON public.user_role_assignments
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

DROP TRIGGER IF EXISTS trg_pd_updated_at ON public.permission_delegations;
CREATE TRIGGER trg_pd_updated_at
  BEFORE UPDATE ON public.permission_delegations
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

CREATE OR REPLACE FUNCTION public.prevent_rbac_audit_log_mutation()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
  RAISE EXCEPTION 'RBAC_AUDIT_IMMUTABLE: Log audit RBAC bersifat append-only dan tidak boleh diubah atau dihapus.';
END;
$$;

DROP TRIGGER IF EXISTS trg_rbac_audit_logs_immutable ON public.rbac_audit_logs;
CREATE TRIGGER trg_rbac_audit_logs_immutable
  BEFORE UPDATE OR DELETE ON public.rbac_audit_logs
  FOR EACH ROW EXECUTE FUNCTION public.prevent_rbac_audit_log_mutation();

-- ============================================================================
-- 2. IDEMPOTENT SYSTEM SEEDS (ROLES, PERMISSIONS, ROLE MATRIX)
-- ============================================================================

INSERT INTO public.roles (code, name, hierarchy_rank, is_system, description)
VALUES
  ('super_admin', 'Super Admin', 100, true, 'Otoritas sistem tertinggi dengan akses penuh lintas seluruh modul dan scope.'),
  ('company_admin', 'Admin Perusahaan', 80, true, 'Pengelola operasional organisasi, SDM, payroll, dan konfigurasi tingkat unit/perusahaan.'),
  ('hr_manager', 'HR Manager', 70, true, 'Pengelola master karyawan, organisasi, absensi, cuti, lembur, dan payroll.'),
  ('finance_approver', 'Finance Approver', 60, true, 'Pemeriksa dan penyetuju tahap keuangan untuk lembur, payroll, serta laporan biaya.'),
  ('department_manager', 'Manajer Departemen', 40, true, 'Penyetuju pengajuan operasional tim dan pemantau kehadiran departemen dalam scope.'),
  ('employee_self', 'Karyawan (Self-Service)', 10, true, 'Akses layanan mandiri pribadi: profil, absensi, cuti, lembur, dan slip gaji sendiri.')
ON CONFLICT (code) DO UPDATE
SET
  name = EXCLUDED.name,
  hierarchy_rank = EXCLUDED.hierarchy_rank,
  is_system = true,
  description = EXCLUDED.description;

INSERT INTO public.permissions (code, category, name, description, is_sensitive_delegation)
VALUES
  ('employee.view', 'Karyawan', 'Lihat Karyawan', 'Melihat daftar dan ringkasan karyawan sesuai scope otorisasi.', false),
  ('employee.create', 'Karyawan', 'Tambah Karyawan', 'Membuat master karyawan baru.', false),
  ('employee.update', 'Karyawan', 'Ubah Karyawan', 'Memperbarui data kepegawaian karyawan.', false),
  ('employee.manage', 'Karyawan', 'Kelola Penuh Karyawan', 'Mengelola status aktif/nonaktif, mutasi, dan tautan akun karyawan.', false),

  ('organization.view', 'Organisasi', 'Lihat Struktur Organisasi', 'Melihat unit bisnis, cabang, hierarki departemen, jabatan, dan penugasan.', false),
  ('organization.manage', 'Organisasi', 'Kelola Struktur Organisasi', 'Mengatur unit bisnis, cabang, departemen, grade, posisi, penugasan, dan garis pelaporan.', false),

  ('attendance.view', 'Absensi', 'Lihat Absensi', 'Melihat log absensi dan status kehadiran dalam scope.', false),
  ('attendance.manage', 'Absensi', 'Kelola & Koreksi Absensi', 'Mengatur lokasi kantor, shift, jadwal kerja, dan persetujuan akhir koreksi absensi.', false),

  ('leave.view', 'Cuti & Izin', 'Lihat Pengajuan & Saldo Cuti', 'Melihat daftar pengajuan izin dan ringkasan saldo sesuai scope.', false),
  ('leave.approve', 'Cuti & Izin', 'Setujui Cuti / Izin', 'Meninjau dan memproses persetujuan pengajuan cuti/izin.', false),
  ('leave.manage', 'Cuti & Izin', 'Kelola Kebijakan & Saldo Cuti', 'Mengatur jenis cuti, versi kebijakan, penugasan kebijakan, dan mutasi saldo.', false),

  ('overtime.view', 'Lembur', 'Lihat Pengajuan Lembur', 'Melihat pengajuan dan rekap lembur sesuai scope.', false),
  ('overtime.approve', 'Lembur', 'Setujui Lembur', 'Meninjau dan menyetujui pengajuan atau verifikasi lembur.', false),

  ('payroll.view', 'Payroll', 'Lihat Payroll & Slip', 'Melihat ringkasan periode payroll atau slip pribadi sesuai hak.', false),
  ('payroll.manage', 'Payroll', 'Kelola Komponen & Draft Payroll', 'Mengatur komponen gaji dan men-generate draft payroll.', false),
  ('payroll.approve', 'Payroll', 'Finalisasi & Setujui Payroll', 'Menyetujui/memfinalisasi periode payroll dan status pembayaran simulasi.', false),

  ('recruitment.view', 'Rekrutmen', 'Lihat Rekrutmen', 'Melihat rencana posisi dan kapasitas rekrutmen (cadangan modul).', false),
  ('recruitment.manage', 'Rekrutmen', 'Kelola Rekrutmen', 'Mengelola lowongan dan proses rekrutmen (cadangan modul).', false),

  ('performance.view', 'Kinerja', 'Lihat Kinerja', 'Melihat ringkasan indikator kehadiran & operasional unit (non-evaluasi formal).', false),
  ('performance.manage', 'Kinerja', 'Kelola Kinerja', 'Mengelola siklus tinjauan kinerja (cadangan modul).', false),

  ('reports.view', 'Laporan & Analitik', 'Lihat Dashboard Analitik', 'Mengakses dashboard KPI dan analitik tenaga kerja dalam scope.', false),
  ('reports.export', 'Laporan & Analitik', 'Ekspor Laporan CSV/PDF', 'Mengunduh ekspor laporan CSV dan dokumen analitik sesuai scope.', false),

  ('access_control.view', 'Kontrol Akses', 'Lihat Kontrol Akses RBAC', 'Melihat daftar role, matriks izin, penugasan role, delegasi, dan audit log.', true),
  ('access_control.manage', 'Kontrol Akses', 'Kelola Kontrol Akses RBAC', 'Mengubah izin role dan menetapkan otorisasi lintas pengguna.', true)
ON CONFLICT (code) DO UPDATE
SET
  category = EXCLUDED.category,
  name = EXCLUDED.name,
  description = EXCLUDED.description,
  is_sensitive_delegation = EXCLUDED.is_sensitive_delegation;

-- Seed role_permissions idempotently
INSERT INTO public.role_permissions (role_id, permission_id)
SELECT r.id, p.id
FROM public.roles r
JOIN public.permissions p ON (
  (r.code = 'super_admin')
  OR (r.code = 'company_admin' AND p.code <> 'access_control.manage')
  OR (r.code = 'hr_manager' AND p.code IN (
    'employee.view', 'employee.create', 'employee.update', 'employee.manage',
    'organization.view', 'organization.manage',
    'attendance.view', 'attendance.manage',
    'leave.view', 'leave.approve', 'leave.manage',
    'overtime.view', 'overtime.approve',
    'payroll.view', 'payroll.manage',
    'recruitment.view', 'recruitment.manage',
    'performance.view', 'performance.manage',
    'reports.view', 'reports.export',
    'access_control.view'
  ))
  OR (r.code = 'finance_approver' AND p.code IN (
    'organization.view',
    'overtime.view', 'overtime.approve',
    'payroll.view', 'payroll.approve',
    'reports.view', 'reports.export'
  ))
  OR (r.code = 'department_manager' AND p.code IN (
    'employee.view',
    'organization.view',
    'attendance.view',
    'leave.view', 'leave.approve',
    'overtime.view', 'overtime.approve',
    'performance.view',
    'reports.view'
  ))
  OR (r.code = 'employee_self' AND p.code IN (
    'organization.view',
    'attendance.view',
    'leave.view',
    'overtime.view',
    'payroll.view'
  ))
)
ON CONFLICT (role_id, permission_id) DO NOTHING;

-- ============================================================================
-- 3. SCOPE VALIDATION & HIERARCHICAL PERMISSION RESOLUTION HELPERS
-- ============================================================================

CREATE OR REPLACE FUNCTION public.validate_rbac_scope(
  p_scope_type text,
  p_scope_id uuid
)
RETURNS void
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_type text := lower(trim(COALESCE(p_scope_type, '')));
BEGIN
  IF v_type NOT IN ('global', 'company', 'business_unit', 'department', 'branch') THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: Tipe scope tidak valid.';
  END IF;

  IF v_type = 'global' THEN
    IF p_scope_id IS NOT NULL THEN
      RAISE EXCEPTION 'VALIDATION_FAILED: Scope global tidak boleh memiliki scope_id.';
    END IF;
    RETURN;
  END IF;

  IF p_scope_id IS NULL THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: Scope non-global wajib menyertakan scope_id.';
  END IF;

  IF v_type = 'company' THEN
    IF to_regclass('public.companies') IS NULL THEN
      RAISE EXCEPTION 'VALIDATION_FAILED: Scope company merupakan kontrak cadangan dan multi-company belum diaktifkan.';
    END IF;
    -- Reserved forward path when companies table exists later
    RETURN;
  ELSIF v_type = 'business_unit' THEN
    IF NOT EXISTS (SELECT 1 FROM public.business_units bu WHERE bu.id = p_scope_id) THEN
      RAISE EXCEPTION 'VALIDATION_FAILED: Unit bisnis scope tidak ditemukan.';
    END IF;
  ELSIF v_type = 'department' THEN
    IF NOT EXISTS (SELECT 1 FROM public.departments d WHERE d.id = p_scope_id) THEN
      RAISE EXCEPTION 'VALIDATION_FAILED: Departemen scope tidak ditemukan.';
    END IF;
  ELSIF v_type = 'branch' THEN
    IF NOT EXISTS (SELECT 1 FROM public.branches b WHERE b.id = p_scope_id) THEN
      RAISE EXCEPTION 'VALIDATION_FAILED: Cabang scope tidak ditemukan.';
    END IF;
  END IF;
END;
$$;

-- Explicit non-cross-leaking scope inheritance:
--   - global -> covers global, company, business_unit, department, branch
--   - business_unit(BU) -> covers business_unit(BU), departments in BU & their child departments
--   - department(D) -> covers department(D) & its recursive child departments ONLY (NOT branches)
--   - branch(B) -> covers branch(B) ONLY (NOT departments)
--   - company(C) -> covers company(C) ONLY in G13C (reserved contract)
CREATE OR REPLACE FUNCTION public.rbac_scope_covers(
  p_held_scope_type text,
  p_held_scope_id uuid,
  p_req_scope_type text,
  p_req_scope_id uuid
)
RETURNS boolean
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_held text := lower(trim(COALESCE(p_held_scope_type, '')));
  v_req text := lower(trim(COALESCE(p_req_scope_type, 'global')));
  v_match boolean := false;
BEGIN
  IF v_held = 'global' THEN
    RETURN true;
  END IF;

  IF v_req = 'global' THEN
    RETURN false;
  END IF;

  IF p_held_scope_id IS NULL OR p_req_scope_id IS NULL THEN
    RETURN false;
  END IF;

  IF v_held = v_req AND p_held_scope_id = p_req_scope_id THEN
    RETURN true;
  END IF;

  -- Department covers descendant child departments only (never branches)
  IF v_held = 'department' AND v_req = 'department' THEN
    WITH RECURSIVE anc(id, parent_id, depth) AS (
      SELECT d.id, d.parent_department_id, 1
      FROM public.departments d
      WHERE d.id = p_req_scope_id
      UNION ALL
      SELECT p.id, p.parent_department_id, a.depth + 1
      FROM public.departments p
      JOIN anc a ON a.parent_id = p.id
      WHERE a.depth < 30
    )
    SELECT EXISTS (SELECT 1 FROM anc WHERE id = p_held_scope_id) INTO v_match;
    RETURN COALESCE(v_match, false);
  END IF;

  -- Business unit covers departments whose business_unit_id (or ancestor dept's BU) equals p_held_scope_id
  IF v_held = 'business_unit' AND v_req = 'department' THEN
    WITH RECURSIVE anc(id, parent_id, business_unit_id, depth) AS (
      SELECT d.id, d.parent_department_id, d.business_unit_id, 1
      FROM public.departments d
      WHERE d.id = p_req_scope_id
      UNION ALL
      SELECT p.id, p.parent_department_id, p.business_unit_id, a.depth + 1
      FROM public.departments p
      JOIN anc a ON a.parent_id = p.id
      WHERE a.depth < 30
    )
    SELECT EXISTS (SELECT 1 FROM anc WHERE business_unit_id = p_held_scope_id) INTO v_match;
    RETURN COALESCE(v_match, false);
  END IF;

  RETURN false;
END;
$$;

-- Evaluates ONLY direct role assignments (and legacy admin compatibility fallback),
-- NEVER permission_delegations -> used both by has_permission() and anti-re-delegation checks.
CREATE OR REPLACE FUNCTION public.profile_has_direct_permission(
  p_profile_id uuid,
  p_permission_code text,
  p_scope_type text DEFAULT 'global',
  p_scope_id uuid DEFAULT NULL
)
RETURNS boolean
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_role text;
  v_today date := public.today_wita();
  v_has_explicit boolean := false;
BEGIN
  IF p_profile_id IS NULL OR p_permission_code IS NULL THEN
    RETURN false;
  END IF;

  SELECT pr.role INTO v_role
  FROM public.profiles pr
  WHERE pr.id = p_profile_id;

  IF v_role IS NULL THEN
    RETURN false;
  END IF;

  -- Employee profiles must be active
  IF v_role = 'employee' THEN
    IF NOT EXISTS (
      SELECT 1 FROM public.employees e
      WHERE e.profile_id = p_profile_id AND e.status = 'active'
    ) THEN
      RETURN false;
    END IF;
  END IF;

  -- Legacy Admin Fallback: admins with zero rows in user_role_assignments retain super_admin access
  IF v_role = 'admin' THEN
    SELECT EXISTS (
      SELECT 1 FROM public.user_role_assignments ura
      WHERE ura.profile_id = p_profile_id
    ) INTO v_has_explicit;

    IF NOT v_has_explicit THEN
      RETURN EXISTS (
        SELECT 1 FROM public.permissions perm
        WHERE perm.code = trim(p_permission_code)
      );
    END IF;
  END IF;

  RETURN EXISTS (
    SELECT 1
    FROM public.user_role_assignments ura
    JOIN public.roles r ON r.id = ura.role_id AND r.is_active = true
    JOIN public.role_permissions rp ON rp.role_id = r.id
    JOIN public.permissions perm ON perm.id = rp.permission_id
    WHERE ura.profile_id = p_profile_id
      AND ura.is_active = true
      AND v_today BETWEEN ura.effective_from AND COALESCE(ura.effective_to, '9999-12-31'::date)
      AND perm.code = trim(p_permission_code)
      AND public.rbac_scope_covers(ura.scope_type, ura.scope_id, COALESCE(p_scope_type, 'global'), p_scope_id)
  );
END;
$$;

-- Canonical PostgreSQL permission check (direct OR active valid non-transitive delegation)
CREATE OR REPLACE FUNCTION public.has_permission(
  p_permission_code text,
  p_scope_type text DEFAULT 'global',
  p_scope_id uuid DEFAULT NULL
)
RETURNS boolean
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_perm text := trim(COALESCE(p_permission_code, ''));
  v_req_scope text := lower(trim(COALESCE(p_scope_type, 'global')));
  v_role text;
BEGIN
  IF v_uid IS NULL OR v_perm = '' THEN
    RETURN false;
  END IF;

  IF v_req_scope NOT IN ('global', 'company', 'business_unit', 'department', 'branch') THEN
    RETURN false;
  END IF;
  IF (v_req_scope = 'global' AND p_scope_id IS NOT NULL)
     OR (v_req_scope <> 'global' AND p_scope_id IS NULL) THEN
    RETURN false;
  END IF;

  SELECT pr.role INTO v_role FROM public.profiles pr WHERE pr.id = v_uid;
  IF v_role IS NULL THEN RETURN false; END IF;
  IF v_role = 'employee' AND NOT public.is_active_employee() THEN
    RETURN false;
  END IF;

  IF public.profile_has_direct_permission(v_uid, v_perm, v_req_scope, p_scope_id) THEN
    RETURN true;
  END IF;

  -- Check non-expired, non-revoked delegation where delegator STILL holds direct permission at scope
  RETURN EXISTS (
    SELECT 1
    FROM public.permission_delegations pd
    WHERE pd.delegate_profile_id = v_uid
      AND pd.revoked_at IS NULL
      AND now() BETWEEN pd.valid_from AND pd.valid_until
      AND v_perm = ANY(pd.delegated_permissions)
      AND public.rbac_scope_covers(pd.scope_type, pd.scope_id, v_req_scope, p_scope_id)
      AND public.profile_has_direct_permission(pd.delegator_profile_id, v_perm, pd.scope_type, pd.scope_id)
  );
END;
$$;

-- Helper returning caller's highest active hierarchy rank
CREATE OR REPLACE FUNCTION public.actor_max_rbac_rank(p_profile_id uuid)
RETURNS integer
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_role text;
  v_has_explicit boolean;
  v_rank integer;
  v_today date := public.today_wita();
BEGIN
  SELECT pr.role INTO v_role FROM public.profiles pr WHERE pr.id = p_profile_id;
  IF v_role = 'admin' THEN
    SELECT EXISTS (
      SELECT 1 FROM public.user_role_assignments ura WHERE ura.profile_id = p_profile_id
    ) INTO v_has_explicit;
    IF NOT v_has_explicit THEN
      RETURN 100;
    END IF;
  END IF;

  SELECT COALESCE(MAX(r.hierarchy_rank), 0)
  INTO v_rank
  FROM public.user_role_assignments ura
  JOIN public.roles r ON r.id = ura.role_id AND r.is_active = true
  WHERE ura.profile_id = p_profile_id
    AND ura.is_active = true
    AND v_today BETWEEN ura.effective_from AND COALESCE(ura.effective_to, '9999-12-31'::date);

  RETURN COALESCE(v_rank, 0);
END;
$$;

-- ============================================================================
-- 4. PRIVILEGES & RLS POLICIES
-- ============================================================================

REVOKE ALL ON TABLE
  public.roles,
  public.permissions,
  public.role_permissions,
  public.user_role_assignments,
  public.permission_delegations,
  public.rbac_audit_logs
FROM PUBLIC, anon, authenticated;

GRANT SELECT ON TABLE
  public.roles,
  public.permissions,
  public.role_permissions,
  public.user_role_assignments,
  public.permission_delegations,
  public.rbac_audit_logs
TO authenticated;

ALTER TABLE public.roles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.permissions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.role_permissions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.user_role_assignments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.permission_delegations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.rbac_audit_logs ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS roles_select_auth ON public.roles;
CREATE POLICY roles_select_auth ON public.roles
  FOR SELECT TO authenticated
  USING (public.is_admin() OR public.has_permission('access_control.view', 'global', NULL) OR is_active = true);

DROP POLICY IF EXISTS permissions_select_auth ON public.permissions;
CREATE POLICY permissions_select_auth ON public.permissions
  FOR SELECT TO authenticated
  USING (auth.uid() IS NOT NULL);

DROP POLICY IF EXISTS role_permissions_select_auth ON public.role_permissions;
CREATE POLICY role_permissions_select_auth ON public.role_permissions
  FOR SELECT TO authenticated
  USING (
    public.is_admin()
    OR public.has_permission('access_control.view', 'global', NULL)
    OR EXISTS (
      SELECT 1 FROM public.user_role_assignments ura
      WHERE ura.profile_id = auth.uid() AND ura.role_id = role_permissions.role_id AND ura.is_active = true
    )
  );

DROP POLICY IF EXISTS ura_select_own_or_admin ON public.user_role_assignments;
CREATE POLICY ura_select_own_or_admin ON public.user_role_assignments
  FOR SELECT TO authenticated
  USING (
    profile_id = auth.uid()
    OR public.has_permission('access_control.view', scope_type, scope_id)
  );

DROP POLICY IF EXISTS pd_select_involved_or_admin ON public.permission_delegations;
CREATE POLICY pd_select_involved_or_admin ON public.permission_delegations
  FOR SELECT TO authenticated
  USING (
    delegator_profile_id = auth.uid()
    OR delegate_profile_id = auth.uid()
    OR public.has_permission('access_control.view', scope_type, scope_id)
  );

DROP POLICY IF EXISTS rbac_audit_logs_select_authorized ON public.rbac_audit_logs;
CREATE POLICY rbac_audit_logs_select_authorized ON public.rbac_audit_logs
  FOR SELECT TO authenticated
  USING (public.has_permission('access_control.view', 'global', NULL));

-- ============================================================================
-- 5. SECURITY DEFINER RPCs
-- ============================================================================

CREATE OR REPLACE FUNCTION public.get_my_permissions()
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_role text;
  v_today date := public.today_wita();
  v_is_legacy_fallback boolean := false;
  v_max_rank integer := 0;
  v_roles jsonb;
  v_grants jsonb;
  v_delegations jsonb;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'AUTH_REQUIRED'; END IF;

  SELECT pr.role INTO v_role FROM public.profiles pr WHERE pr.id = v_uid;
  IF v_role IS NULL THEN RAISE EXCEPTION 'AUTH_REQUIRED'; END IF;

  IF v_role = 'employee' AND NOT public.is_active_employee() THEN
    RETURN jsonb_build_object(
      'is_legacy_admin_fallback', false,
      'max_rank', 0,
      'roles', '[]'::jsonb,
      'grants', '[]'::jsonb,
      'delegated_grants', '[]'::jsonb
    );
  END IF;

  v_max_rank := public.actor_max_rbac_rank(v_uid);

  IF v_role = 'admin' AND NOT EXISTS (
    SELECT 1 FROM public.user_role_assignments ura WHERE ura.profile_id = v_uid
  ) THEN
    v_is_legacy_fallback := true;
  END IF;

  IF v_is_legacy_fallback THEN
    v_roles := jsonb_build_array(jsonb_build_object(
      'role_code', 'super_admin',
      'role_name', 'Super Admin (Legacy Fallback)',
      'hierarchy_rank', 100,
      'scope_type', 'global',
      'scope_id', NULL
    ));
    SELECT COALESCE(jsonb_agg(jsonb_build_object(
      'permission_code', p.code,
      'scope_type', 'global',
      'scope_id', NULL,
      'source', 'legacy_admin_fallback'
    ) ORDER BY p.code), '[]'::jsonb)
    INTO v_grants
    FROM public.permissions p;
  ELSE
    SELECT COALESCE(jsonb_agg(jsonb_build_object(
      'assignment_id', ura.id,
      'role_code', r.code,
      'role_name', r.name,
      'hierarchy_rank', r.hierarchy_rank,
      'scope_type', ura.scope_type,
      'scope_id', ura.scope_id,
      'effective_from', ura.effective_from,
      'effective_to', ura.effective_to
    ) ORDER BY r.hierarchy_rank DESC), '[]'::jsonb)
    INTO v_roles
    FROM public.user_role_assignments ura
    JOIN public.roles r ON r.id = ura.role_id AND r.is_active = true
    WHERE ura.profile_id = v_uid
      AND ura.is_active = true
      AND v_today BETWEEN ura.effective_from AND COALESCE(ura.effective_to, '9999-12-31'::date);

    SELECT COALESCE(jsonb_agg(jsonb_build_object(
      'permission_code', sub.code,
      'scope_type', sub.scope_type,
      'scope_id', sub.scope_id,
      'source', 'role'
    ) ORDER BY sub.code), '[]'::jsonb)
    INTO v_grants
    FROM (
      SELECT DISTINCT perm.code, ura.scope_type, ura.scope_id
      FROM public.user_role_assignments ura
      JOIN public.roles r ON r.id = ura.role_id AND r.is_active = true
      JOIN public.role_permissions rp ON rp.role_id = r.id
      JOIN public.permissions perm ON perm.id = rp.permission_id
      WHERE ura.profile_id = v_uid
        AND ura.is_active = true
        AND v_today BETWEEN ura.effective_from AND COALESCE(ura.effective_to, '9999-12-31'::date)
    ) sub;
  END IF;

  SELECT COALESCE(jsonb_agg(jsonb_build_object(
    'delegation_id', pd.id,
    'permission_code', perm_code,
    'scope_type', pd.scope_type,
    'scope_id', pd.scope_id,
    'valid_until', pd.valid_until,
    'source', 'delegation'
  )), '[]'::jsonb)
  INTO v_delegations
  FROM public.permission_delegations pd
  CROSS JOIN LATERAL unnest(pd.delegated_permissions) AS perm_code
  WHERE pd.delegate_profile_id = v_uid
    AND pd.revoked_at IS NULL
    AND now() BETWEEN pd.valid_from AND pd.valid_until
    AND public.profile_has_direct_permission(pd.delegator_profile_id, perm_code, pd.scope_type, pd.scope_id);

  RETURN jsonb_build_object(
    'is_legacy_admin_fallback', v_is_legacy_fallback,
    'max_rank', v_max_rank,
    'roles', v_roles,
    'grants', v_grants,
    'delegated_grants', v_delegations
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.admin_upsert_role_permissions(
  p_role_code text,
  p_permission_codes text[],
  p_role_name text DEFAULT NULL,
  p_description text DEFAULT NULL,
  p_hierarchy_rank integer DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_code text := lower(trim(COALESCE(p_role_code, '')));
  v_actor_rank integer;
  v_role public.roles;
  v_perm_count integer;
  v_perm_ids uuid[];
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'AUTH_REQUIRED'; END IF;
  IF NOT public.has_permission('access_control.manage', 'global', NULL) THEN
    RAISE EXCEPTION 'FORBIDDEN: Hak akses access_control.manage diperlukan.';
  END IF;

  IF char_length(v_code) < 2 OR char_length(v_code) > 40 THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: Kode role harus 2-40 karakter.';
  END IF;

  PERFORM pg_advisory_xact_lock(hashtext('rbac_matrix'));
  v_actor_rank := public.actor_max_rbac_rank(v_uid);

  SELECT * INTO v_role FROM public.roles WHERE code = v_code FOR UPDATE;

  IF v_role.id IS NULL THEN
    IF p_role_name IS NULL OR char_length(trim(p_role_name)) < 2 THEN
      RAISE EXCEPTION 'VALIDATION_FAILED: Nama role wajib diisi untuk role baru.';
    END IF;
    IF COALESCE(p_hierarchy_rank, 10) >= v_actor_rank AND v_actor_rank < 100 THEN
      RAISE EXCEPTION 'FORBIDDEN: Tidak dapat membuat role dengan peringkat >= peringkat Anda.';
    END IF;
    IF COALESCE(p_hierarchy_rank, 10) < 1 OR COALESCE(p_hierarchy_rank, 10) > 100 THEN
      RAISE EXCEPTION 'VALIDATION_FAILED: Peringkat hierarki harus 1-100.';
    END IF;

    INSERT INTO public.roles (code, name, hierarchy_rank, is_system, description, is_active)
    VALUES (
      v_code,
      trim(p_role_name),
      COALESCE(p_hierarchy_rank, 20),
      false,
      NULLIF(trim(COALESCE(p_description, '')), ''),
      true
    )
    RETURNING * INTO v_role;

    INSERT INTO public.rbac_audit_logs (actor_profile_id, action, target_type, target_id, scope_type, details)
    VALUES (v_uid, 'role_upserted', 'role', v_role.id::text, 'global', jsonb_build_object('code', v_role.code, 'rank', v_role.hierarchy_rank));
  ELSE
    IF v_role.hierarchy_rank >= v_actor_rank AND v_actor_rank < 100 THEN
      RAISE EXCEPTION 'FORBIDDEN: Tidak dapat mengubah role dengan peringkat >= peringkat Anda.';
    END IF;
    IF v_role.code = 'super_admin' AND NOT ('access_control.manage' = ANY(COALESCE(p_permission_codes, ARRAY[]::text[]))) THEN
      RAISE EXCEPTION 'VALIDATION_FAILED: Role super_admin wajib mempertahankan izin access_control.manage.';
    END IF;

    IF p_role_name IS NOT NULL OR p_description IS NOT NULL THEN
      UPDATE public.roles
      SET
        name = COALESCE(NULLIF(trim(COALESCE(p_role_name, '')), ''), name),
        description = CASE WHEN p_description IS NULL THEN description ELSE NULLIF(trim(p_description), '') END
      WHERE id = v_role.id
      RETURNING * INTO v_role;

      INSERT INTO public.rbac_audit_logs (actor_profile_id, action, target_type, target_id, scope_type, details)
      VALUES (v_uid, 'role_upserted', 'role', v_role.id::text, 'global', jsonb_build_object('code', v_role.code));
    END IF;
  END IF;

  SELECT array_agg(p.id), count(*)
  INTO v_perm_ids, v_perm_count
  FROM public.permissions p
  WHERE p.code = ANY(COALESCE(p_permission_codes, ARRAY[]::text[]));

  IF COALESCE(v_perm_count, 0) <> COALESCE((SELECT count(DISTINCT x) FROM unnest(COALESCE(p_permission_codes, ARRAY[]::text[])) x), 0) THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: Terdapat kode permission yang tidak valid.';
  END IF;

  DELETE FROM public.role_permissions WHERE role_id = v_role.id;
  IF v_perm_ids IS NOT NULL AND cardinality(v_perm_ids) > 0 THEN
    INSERT INTO public.role_permissions (role_id, permission_id, granted_by)
    SELECT v_role.id, pid, v_uid FROM unnest(v_perm_ids) AS pid;
  END IF;

  INSERT INTO public.rbac_audit_logs (actor_profile_id, action, target_type, target_id, scope_type, details)
  VALUES (
    v_uid,
    'permission_updated',
    'role',
    v_role.id::text,
    'global',
    jsonb_build_object('role_code', v_role.code, 'permission_count', COALESCE(v_perm_count, 0))
  );

  RETURN jsonb_build_object(
    'role_id', v_role.id,
    'role_code', v_role.code,
    'permission_count', COALESCE(v_perm_count, 0)
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.admin_assign_user_role(
  p_id uuid DEFAULT NULL,
  p_profile_id uuid DEFAULT NULL,
  p_role_code text DEFAULT NULL,
  p_scope_type text DEFAULT 'global',
  p_scope_id uuid DEFAULT NULL,
  p_effective_from date DEFAULT NULL,
  p_effective_to date DEFAULT NULL,
  p_note text DEFAULT NULL,
  p_is_active boolean DEFAULT true
)
RETURNS public.user_role_assignments
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_scope text := lower(trim(COALESCE(p_scope_type, 'global')));
  v_from date := COALESCE(p_effective_from, public.today_wita());
  v_role public.roles;
  v_target_profile_role text;
  v_actor_rank integer;
  v_existing public.user_role_assignments;
  v_row public.user_role_assignments;
  v_active boolean := COALESCE(p_is_active, true);
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'AUTH_REQUIRED'; END IF;

  PERFORM public.validate_rbac_scope(v_scope, p_scope_id);

  IF NOT public.has_permission('access_control.manage', v_scope, p_scope_id) THEN
    RAISE EXCEPTION 'FORBIDDEN: Hak akses access_control.manage pada scope tersebut diperlukan.';
  END IF;

  IF p_effective_to IS NOT NULL AND p_effective_to < v_from THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: Tanggal berakhir tidak boleh sebelum tanggal mulai.';
  END IF;

  PERFORM pg_advisory_xact_lock(hashtext('rbac_user:' || COALESCE(p_profile_id::text, p_id::text)));
  v_actor_rank := public.actor_max_rbac_rank(v_uid);

  IF p_id IS NULL THEN
    IF p_profile_id IS NULL OR p_role_code IS NULL THEN
      RAISE EXCEPTION 'VALIDATION_FAILED: Pengguna dan role wajib dipilih.';
    END IF;

    IF p_profile_id = v_uid AND v_actor_rank < 100 THEN
      RAISE EXCEPTION 'FORBIDDEN: Self-elevation dilarang. Anda tidak dapat menetapkan role untuk akun Anda sendiri.';
    END IF;

    SELECT pr.role INTO v_target_profile_role FROM public.profiles pr WHERE pr.id = p_profile_id;
    IF v_target_profile_role IS NULL THEN
      RAISE EXCEPTION 'VALIDATION_FAILED: Profil pengguna tidak ditemukan.';
    END IF;

    SELECT * INTO v_role FROM public.roles r WHERE r.code = lower(trim(p_role_code)) AND r.is_active = true;
    IF v_role.id IS NULL THEN
      RAISE EXCEPTION 'VALIDATION_FAILED: Role tidak ditemukan atau tidak aktif.';
    END IF;

    -- Prevent self-elevation and non-super_admin assigning equal/higher rank roles
    IF v_role.hierarchy_rank >= v_actor_rank AND v_actor_rank < 100 THEN
      RAISE EXCEPTION 'FORBIDDEN: Peringkat Anda tidak cukup untuk menetapkan role tersebut.';
    END IF;
    IF p_profile_id = v_uid AND v_role.hierarchy_rank > v_actor_rank THEN
      RAISE EXCEPTION 'FORBIDDEN: Self-elevation dilarang.';
    END IF;

    INSERT INTO public.user_role_assignments (
      profile_id, role_id, scope_type, scope_id,
      effective_from, effective_to, assigned_by, note, is_active
    )
    VALUES (
      p_profile_id, v_role.id, v_scope, p_scope_id,
      v_from, p_effective_to, v_uid, NULLIF(trim(COALESCE(p_note, '')), ''), v_active
    )
    RETURNING * INTO v_row;

    INSERT INTO public.rbac_audit_logs (
      actor_profile_id, action, target_type, target_id, scope_type, scope_id, details
    )
    VALUES (
      v_uid, 'role_assigned', 'user_role_assignment', v_row.id::text, v_scope, p_scope_id,
      jsonb_build_object('profile_id', p_profile_id, 'role_code', v_role.code)
    );
  ELSE
    SELECT * INTO v_existing FROM public.user_role_assignments WHERE id = p_id FOR UPDATE;
    IF v_existing.id IS NULL THEN
      RAISE EXCEPTION 'VALIDATION_FAILED: Penugasan role tidak ditemukan.';
    END IF;

    IF v_existing.profile_id = v_uid AND v_actor_rank < 100 THEN
      RAISE EXCEPTION 'FORBIDDEN: Anda tidak dapat mengubah penugasan role akun sendiri.';
    END IF;

    SELECT * INTO v_role FROM public.roles WHERE id = v_existing.role_id;
    IF p_role_code IS NOT NULL AND lower(trim(p_role_code)) <> v_role.code THEN
      SELECT * INTO v_role FROM public.roles WHERE code = lower(trim(p_role_code)) AND is_active = true;
      IF v_role.id IS NULL THEN
        RAISE EXCEPTION 'VALIDATION_FAILED: Role baru tidak ditemukan.';
      END IF;
    END IF;

    IF v_role.hierarchy_rank >= v_actor_rank AND v_actor_rank < 100 THEN
      RAISE EXCEPTION 'FORBIDDEN: Peringkat Anda tidak cukup untuk mengubah role ini.';
    END IF;

    UPDATE public.user_role_assignments
    SET
      role_id = v_role.id,
      scope_type = v_scope,
      scope_id = p_scope_id,
      effective_from = v_from,
      effective_to = p_effective_to,
      note = COALESCE(NULLIF(trim(COALESCE(p_note, '')), ''), note),
      is_active = v_active
    WHERE id = p_id
    RETURNING * INTO v_row;

    INSERT INTO public.rbac_audit_logs (
      actor_profile_id,
      action,
      target_type,
      target_id,
      scope_type,
      scope_id,
      details
    )
    VALUES (
      v_uid,
      CASE WHEN v_existing.scope_type IS DISTINCT FROM v_scope OR v_existing.scope_id IS DISTINCT FROM p_scope_id THEN 'scope_changed' ELSE 'role_assignment_updated' END,
      'user_role_assignment',
      v_row.id::text,
      v_scope,
      p_scope_id,
      jsonb_build_object('profile_id', v_row.profile_id, 'role_code', v_role.code, 'is_active', v_row.is_active)
    );
  END IF;

  RETURN v_row;
EXCEPTION
  WHEN exclusion_violation THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: Penugasan role identik bertumpang tindih pada scope dan tanggal yang sama.';
END;
$$;

CREATE OR REPLACE FUNCTION public.manage_permission_delegation(
  p_delegator_profile_id uuid,
  p_delegate_profile_id uuid,
  p_delegated_permissions text[],
  p_scope_type text DEFAULT 'global',
  p_scope_id uuid DEFAULT NULL,
  p_valid_from timestamptz DEFAULT NULL,
  p_valid_until timestamptz DEFAULT NULL,
  p_reason text DEFAULT NULL,
  p_allow_sensitive_delegation boolean DEFAULT false
)
RETURNS public.permission_delegations
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_scope text := lower(trim(COALESCE(p_scope_type, 'global')));
  v_from timestamptz := COALESCE(p_valid_from, now());
  v_reason text := trim(COALESCE(p_reason, ''));
  v_perms text[];
  v_perm text;
  v_is_sensitive boolean;
  v_actor_rank integer;
  v_del_role text;
  v_target_role text;
  v_row public.permission_delegations;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'AUTH_REQUIRED'; END IF;

  IF p_delegator_profile_id IS NULL OR p_delegate_profile_id IS NULL THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: Pemberi dan penerima delegasi wajib diisi.';
  END IF;
  IF p_delegator_profile_id = p_delegate_profile_id THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: Self-delegation tidak diperbolehkan.';
  END IF;

  PERFORM public.validate_rbac_scope(v_scope, p_scope_id);

  -- Caller must either manage access control or delegate their own direct permissions
  IF v_uid <> p_delegator_profile_id
     AND NOT public.has_permission('access_control.manage', v_scope, p_scope_id) THEN
    RAISE EXCEPTION 'FORBIDDEN: Anda hanya berhak membuat delegasi untuk diri sendiri atau sebagai pengelola akses.';
  END IF;

  IF p_valid_until IS NULL OR p_valid_until <= v_from THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: Waktu berakhir delegasi harus lebih lambat dari waktu mulai.';
  END IF;
  IF char_length(v_reason) < 3 OR char_length(v_reason) > 400 THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: Alasan delegasi wajib diisi (3-400 karakter).';
  END IF;

  SELECT array_agg(DISTINCT trim(x)) INTO v_perms
  FROM unnest(COALESCE(p_delegated_permissions, ARRAY[]::text[])) x
  WHERE trim(x) <> '';

  IF v_perms IS NULL OR cardinality(v_perms) = 0 THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: Pilih minimal satu izin untuk didelegasikan.';
  END IF;

  SELECT pr.role INTO v_del_role FROM public.profiles pr WHERE pr.id = p_delegator_profile_id;
  SELECT pr.role INTO v_target_role FROM public.profiles pr WHERE pr.id = p_delegate_profile_id;
  IF v_del_role IS NULL OR v_target_role IS NULL THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: Profil delegator atau penerima tidak ditemukan.';
  END IF;

  IF v_target_role = 'employee' AND NOT EXISTS (
    SELECT 1 FROM public.employees e WHERE e.profile_id = p_delegate_profile_id AND e.status = 'active'
  ) THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: Penerima delegasi harus karyawan aktif.';
  END IF;

  v_actor_rank := public.actor_max_rbac_rank(v_uid);

  -- Enforce strict subset of delegator's DIRECT permissions (prevents re-delegation & expansion)
  FOREACH v_perm IN ARRAY v_perms LOOP
    SELECT p.is_sensitive_delegation INTO v_is_sensitive
    FROM public.permissions p WHERE p.code = v_perm;

    IF v_is_sensitive IS NULL THEN
      RAISE EXCEPTION 'VALIDATION_FAILED: Kode permission "%" tidak dikenali.', v_perm;
    END IF;

    IF (v_is_sensitive OR v_perm = 'access_control.manage') THEN
      IF NOT (COALESCE(p_allow_sensitive_delegation, false) AND v_actor_rank = 100) THEN
        RAISE EXCEPTION 'FORBIDDEN: Izin sensitif atau kontrol akses (%) tidak boleh didelegasikan tanpa otorisasi Super Admin.', v_perm;
      END IF;
    END IF;

    IF NOT public.profile_has_direct_permission(p_delegator_profile_id, v_perm, v_scope, p_scope_id) THEN
      RAISE EXCEPTION 'FORBIDDEN: Delegator tidak memiliki izin langsung (%) pada scope tersebut (ekspansi/re-delegasi ditolak).', v_perm;
    END IF;
  END LOOP;

  INSERT INTO public.permission_delegations (
    delegator_profile_id, delegate_profile_id, delegated_permissions,
    scope_type, scope_id, valid_from, valid_until, reason, created_by
  )
  VALUES (
    p_delegator_profile_id, p_delegate_profile_id, v_perms,
    v_scope, p_scope_id, v_from, p_valid_until, v_reason, v_uid
  )
  RETURNING * INTO v_row;

  INSERT INTO public.rbac_audit_logs (
    actor_profile_id, action, target_type, target_id, scope_type, scope_id, details
  )
  VALUES (
    v_uid, 'delegation_created', 'permission_delegation', v_row.id::text, v_scope, p_scope_id,
    jsonb_build_object(
      'delegator_profile_id', p_delegator_profile_id,
      'delegate_profile_id', p_delegate_profile_id,
      'permissions', v_perms,
      'valid_until', p_valid_until
    )
  );

  RETURN v_row;
END;
$$;

CREATE OR REPLACE FUNCTION public.admin_revoke_permission_delegation(
  p_delegation_id uuid,
  p_reason text DEFAULT NULL
)
RETURNS public.permission_delegations
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_curr public.permission_delegations;
  v_row public.permission_delegations;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'AUTH_REQUIRED'; END IF;
  IF p_delegation_id IS NULL THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: ID delegasi wajib diisi.';
  END IF;

  SELECT * INTO v_curr FROM public.permission_delegations WHERE id = p_delegation_id FOR UPDATE;
  IF v_curr.id IS NULL THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: Delegasi tidak ditemukan.';
  END IF;

  IF v_curr.delegator_profile_id <> v_uid
     AND NOT public.has_permission('access_control.manage', v_curr.scope_type, v_curr.scope_id) THEN
    RAISE EXCEPTION 'FORBIDDEN: Tidak berhak mencabut delegasi ini.';
  END IF;

  IF v_curr.revoked_at IS NOT NULL THEN
    RAISE EXCEPTION 'INVALID_STATUS: Delegasi sudah dicabut sebelumnya.';
  END IF;

  UPDATE public.permission_delegations
  SET
    revoked_at = now(),
    revoked_by = v_uid,
    revoke_reason = NULLIF(trim(COALESCE(p_reason, '')), '')
  WHERE id = p_delegation_id
  RETURNING * INTO v_row;

  INSERT INTO public.rbac_audit_logs (
    actor_profile_id, action, target_type, target_id, scope_type, scope_id, details
  )
  VALUES (
    v_uid, 'delegation_revoked', 'permission_delegation', v_row.id::text, v_row.scope_type, v_row.scope_id,
    jsonb_build_object('reason', v_row.revoke_reason)
  );

  RETURN v_row;
END;
$$;

CREATE OR REPLACE FUNCTION public.admin_list_rbac_overview(
  p_limit_logs integer DEFAULT 100
)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_today date := public.today_wita();
  v_lim integer := LEAST(GREATEST(COALESCE(p_limit_logs, 100), 10), 250);
  v_summary jsonb;
  v_roles jsonb;
  v_perms jsonb;
  v_assignments jsonb;
  v_delegations jsonb;
  v_logs jsonb;
  v_users jsonb;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'AUTH_REQUIRED'; END IF;
  IF NOT public.has_permission('access_control.view', 'global', NULL) THEN
    RAISE EXCEPTION 'FORBIDDEN';
  END IF;

  SELECT jsonb_build_object(
    'total_roles', (SELECT count(*)::integer FROM public.roles WHERE is_active = true),
    'total_permissions', (SELECT count(*)::integer FROM public.permissions),
    'active_assignments', (
      SELECT count(*)::integer FROM public.user_role_assignments ura
      WHERE ura.is_active = true AND v_today BETWEEN ura.effective_from AND COALESCE(ura.effective_to, '9999-12-31'::date)
    ),
    'active_delegations', (
      SELECT count(*)::integer FROM public.permission_delegations pd
      WHERE pd.revoked_at IS NULL AND now() BETWEEN pd.valid_from AND pd.valid_until
    )
  ) INTO v_summary;

  SELECT COALESCE(jsonb_agg(jsonb_build_object(
    'id', r.id,
    'code', r.code,
    'name', r.name,
    'hierarchy_rank', r.hierarchy_rank,
    'is_system', r.is_system,
    'description', r.description,
    'is_active', r.is_active,
    'permission_codes', COALESCE((
      SELECT jsonb_agg(p.code ORDER BY p.code)
      FROM public.role_permissions rp
      JOIN public.permissions p ON p.id = rp.permission_id
      WHERE rp.role_id = r.id
    ), '[]'::jsonb)
  ) ORDER BY r.hierarchy_rank DESC, r.code ASC), '[]'::jsonb)
  INTO v_roles
  FROM public.roles r;

  SELECT COALESCE(jsonb_agg(jsonb_build_object(
    'id', p.id,
    'code', p.code,
    'category', p.category,
    'name', p.name,
    'description', p.description,
    'is_sensitive_delegation', p.is_sensitive_delegation
  ) ORDER BY p.category, p.code), '[]'::jsonb)
  INTO v_perms
  FROM public.permissions p;

  -- Non-PII profile selector (no personal NIK/phone/address/birth_date/emergency_contact)
  SELECT COALESCE(jsonb_agg(jsonb_build_object(
    'profile_id', pr.id,
    'base_role', pr.role,
    'employee_code', e.employee_code,
    'display_name', COALESCE(e.full_name, CASE WHEN pr.role = 'admin' THEN 'Admin Sistem' ELSE 'Akun Terdaftar' END),
    'employee_status', e.status
  ) ORDER BY pr.role ASC, COALESCE(e.employee_code, pr.id::text) ASC), '[]'::jsonb)
  INTO v_users
  FROM public.profiles pr
  LEFT JOIN public.employees e ON e.profile_id = pr.id;

  SELECT COALESCE(jsonb_agg(jsonb_build_object(
    'id', ura.id,
    'profile_id', ura.profile_id,
    'base_role', pr.role,
    'employee_code', e.employee_code,
    'display_name', COALESCE(e.full_name, 'Admin Sistem'),
    'role_id', r.id,
    'role_code', r.code,
    'role_name', r.name,
    'hierarchy_rank', r.hierarchy_rank,
    'scope_type', ura.scope_type,
    'scope_id', ura.scope_id,
    'scope_label', CASE
      WHEN ura.scope_type = 'global' THEN 'Global'
      WHEN ura.scope_type = 'business_unit' THEN COALESCE((SELECT bu.code || ' — ' || bu.name FROM public.business_units bu WHERE bu.id = ura.scope_id), 'Unit Bisnis')
      WHEN ura.scope_type = 'department' THEN COALESCE((SELECT d.code || ' — ' || d.name FROM public.departments d WHERE d.id = ura.scope_id), 'Departemen')
      WHEN ura.scope_type = 'branch' THEN COALESCE((SELECT b.code || ' — ' || b.name FROM public.branches b WHERE b.id = ura.scope_id), 'Cabang')
      ELSE ura.scope_type
    END,
    'effective_from', ura.effective_from,
    'effective_to', ura.effective_to,
    'note', ura.note,
    'is_active', ura.is_active,
    'created_at', ura.created_at
  ) ORDER BY ura.created_at DESC), '[]'::jsonb)
  INTO v_assignments
  FROM public.user_role_assignments ura
  JOIN public.profiles pr ON pr.id = ura.profile_id
  JOIN public.roles r ON r.id = ura.role_id
  LEFT JOIN public.employees e ON e.profile_id = pr.id;

  SELECT COALESCE(jsonb_agg(jsonb_build_object(
    'id', pd.id,
    'delegator_profile_id', pd.delegator_profile_id,
    'delegator_name', COALESCE(ed.full_name, 'Admin'),
    'delegate_profile_id', pd.delegate_profile_id,
    'delegate_name', COALESCE(ee.full_name, 'Admin'),
    'delegated_permissions', pd.delegated_permissions,
    'scope_type', pd.scope_type,
    'scope_id', pd.scope_id,
    'valid_from', pd.valid_from,
    'valid_until', pd.valid_until,
    'revoked_at', pd.revoked_at,
    'revoke_reason', pd.revoke_reason,
    'reason', pd.reason,
    'created_at', pd.created_at
  ) ORDER BY pd.created_at DESC), '[]'::jsonb)
  INTO v_delegations
  FROM public.permission_delegations pd
  LEFT JOIN public.employees ed ON ed.profile_id = pd.delegator_profile_id
  LEFT JOIN public.employees ee ON ee.profile_id = pd.delegate_profile_id;

  SELECT COALESCE(jsonb_agg(jsonb_build_object(
    'id', l.id,
    'actor_profile_id', l.actor_profile_id,
    'actor_name', COALESCE(ae.full_name, CASE WHEN ap.role = 'admin' THEN 'Admin Sistem' ELSE 'Sistem' END),
    'action', l.action,
    'target_type', l.target_type,
    'target_id', l.target_id,
    'scope_type', l.scope_type,
    'scope_id', l.scope_id,
    'details', l.details,
    'created_at', l.created_at
  ) ORDER BY l.created_at DESC), '[]'::jsonb)
  INTO v_logs
  FROM (
    SELECT * FROM public.rbac_audit_logs ORDER BY created_at DESC LIMIT v_lim
  ) l
  LEFT JOIN public.profiles ap ON ap.id = l.actor_profile_id
  LEFT JOIN public.employees ae ON ae.profile_id = l.actor_profile_id;

  RETURN jsonb_build_object(
    'summary', v_summary,
    'roles', v_roles,
    'permissions', v_perms,
    'users', v_users,
    'assignments', v_assignments,
    'delegations', v_delegations,
    'audit_logs', v_logs
  );
END;
$$;

-- Restrictive RPC grants
REVOKE ALL ON FUNCTION
  public.validate_rbac_scope(text, uuid),
  public.rbac_scope_covers(text, uuid, text, uuid),
  public.profile_has_direct_permission(uuid, text, text, uuid),
  public.has_permission(text, text, uuid),
  public.actor_max_rbac_rank(uuid),
  public.get_my_permissions(),
  public.admin_upsert_role_permissions(text, text[], text, text, integer),
  public.admin_assign_user_role(uuid, uuid, text, text, uuid, date, date, text, boolean),
  public.manage_permission_delegation(uuid, uuid, text[], text, uuid, timestamptz, timestamptz, text, boolean),
  public.admin_revoke_permission_delegation(uuid, text),
  public.admin_list_rbac_overview(integer)
FROM PUBLIC, anon;

GRANT EXECUTE ON FUNCTION
  public.has_permission(text, text, uuid),
  public.get_my_permissions(),
  public.admin_upsert_role_permissions(text, text[], text, text, integer),
  public.admin_assign_user_role(uuid, uuid, text, text, uuid, date, date, text, boolean),
  public.manage_permission_delegation(uuid, uuid, text[], text, uuid, timestamptz, timestamptz, text, boolean),
  public.admin_revoke_permission_delegation(uuid, text),
  public.admin_list_rbac_overview(integer)
TO authenticated;
