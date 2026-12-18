-- PeopleInsight — Migration 0007: Advanced Leave Policy, Entitlement & Immutable Ledger
-- Task 04B (Hardened): Additive migration preserving G1-G6 (0001-0006)
-- Tables: leave_types, leave_policies, leave_policy_eligibilities, employee_leave_policies,
--         leave_balance_ledger, leave_balance_allocations, leave_balance_allocation_reversals
-- Extensions: btree_gist

CREATE EXTENSION IF NOT EXISTS btree_gist;

-- ============================================================
-- 1. MASTER TABLES (leave_types, leave_policies, eligibilities, assignments)
-- ============================================================

CREATE TABLE public.leave_types (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  code text NOT NULL UNIQUE CHECK (code ~ '^[a-z][a-z0-9_]{1,49}$'),
  name text NOT NULL CHECK (char_length(trim(name)) BETWEEN 2 AND 80),
  description text,
  is_paid boolean NOT NULL DEFAULT true,
  deducts_balance boolean NOT NULL DEFAULT false,
  requires_evidence boolean NOT NULL DEFAULT false,
  evidence_required_after_days integer CHECK (evidence_required_after_days IS NULL OR evidence_required_after_days >= 1),
  max_days_per_request integer NOT NULL DEFAULT 30 CHECK (max_days_per_request BETWEEN 1 AND 30),
  is_system boolean NOT NULL DEFAULT false,
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TRIGGER trg_leave_types_updated_at
  BEFORE UPDATE ON public.leave_types
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- Idempotent seed of legacy system leave types
INSERT INTO public.leave_types (code, name, description, is_paid, deducts_balance, requires_evidence, max_days_per_request, is_system, is_active)
VALUES
  ('annual_leave', 'Cuti Tahunan', 'Cuti tahunan berkuota sesuai kebijakan perusahaan.', true, true, false, 30, true, true),
  ('sick', 'Sakit', 'Izin tidak masuk karena sakit.', true, false, true, 30, true, true),
  ('permission', 'Izin Pribadi', 'Izin keperluan pribadi atau mendesak.', true, false, false, 30, true, true)
ON CONFLICT (code) DO NOTHING;

CREATE TABLE public.leave_policies (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  policy_code text NOT NULL CHECK (policy_code ~ '^[a-z][a-z0-9_]{1,49}$'),
  version integer NOT NULL DEFAULT 1 CHECK (version >= 1),
  leave_type_id uuid NOT NULL REFERENCES public.leave_types(id) ON DELETE RESTRICT,
  name text NOT NULL CHECK (char_length(trim(name)) BETWEEN 2 AND 100),
  effective_from date NOT NULL,
  effective_to date,
  annual_entitlement_days numeric(6,2) NOT NULL CHECK (annual_entitlement_days >= 0),
  accrual_method text NOT NULL CHECK (accrual_method IN ('none', 'upfront_annual', 'monthly_pro_rata')),
  proration_cutoff_day integer NOT NULL DEFAULT 15 CHECK (proration_cutoff_day BETWEEN 1 AND 28),
  require_full_month_end boolean NOT NULL DEFAULT true,
  rounding_mode text NOT NULL DEFAULT 'half_up_2dp' CHECK (rounding_mode IN ('half_up_2dp', 'half_day_floor', 'half_day_nearest')),
  allow_carry_forward boolean NOT NULL DEFAULT false,
  max_carry_forward_days numeric(6,2) NOT NULL DEFAULT 0 CHECK (max_carry_forward_days >= 0),
  carry_forward_expiry_months integer CHECK (carry_forward_expiry_months IS NULL OR carry_forward_expiry_months BETWEEN 1 AND 12),
  allow_negative_balance boolean NOT NULL DEFAULT false CHECK (allow_negative_balance = false),
  is_active boolean NOT NULL DEFAULT true,
  created_by uuid REFERENCES public.profiles(id) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT leave_policies_code_version_unique UNIQUE (policy_code, version),
  CONSTRAINT leave_policies_valid_dates CHECK (effective_to IS NULL OR effective_to >= effective_from),
  CONSTRAINT leave_policies_cf_consistency CHECK (
    (allow_carry_forward = false AND max_carry_forward_days = 0)
    OR allow_carry_forward = true
  )
);

CREATE INDEX idx_leave_policies_type_effective ON public.leave_policies(leave_type_id, effective_from, effective_to);

CREATE TRIGGER trg_leave_policies_updated_at
  BEFORE UPDATE ON public.leave_policies
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

CREATE TABLE public.leave_policy_eligibilities (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  policy_id uuid NOT NULL REFERENCES public.leave_policies(id) ON DELETE RESTRICT,
  employment_types text[] NOT NULL CHECK (
    cardinality(employment_types) >= 1
    AND employment_types <@ ARRAY['permanent', 'contract', 'intern']::text[]
  ),
  min_tenure_months integer NOT NULL DEFAULT 0 CHECK (min_tenure_months >= 0),
  department_id uuid REFERENCES public.departments(id) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX idx_leave_policy_eligibilities_policy ON public.leave_policy_eligibilities(policy_id);

CREATE TABLE public.employee_leave_policies (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  employee_id uuid NOT NULL REFERENCES public.employees(id) ON DELETE RESTRICT,
  leave_type_id uuid NOT NULL REFERENCES public.leave_types(id) ON DELETE RESTRICT,
  policy_id uuid NOT NULL REFERENCES public.leave_policies(id) ON DELETE RESTRICT,
  effective_from date NOT NULL,
  effective_to date,
  assigned_by uuid REFERENCES public.profiles(id) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT employee_leave_policies_valid_dates CHECK (effective_to IS NULL OR effective_to >= effective_from),
  CONSTRAINT employee_leave_policies_no_overlap EXCLUDE USING gist (
    employee_id WITH =,
    leave_type_id WITH =,
    daterange(effective_from, COALESCE(effective_to, 'infinity'::date), '[]') WITH &&
  )
);

CREATE INDEX idx_employee_leave_policies_lookup ON public.employee_leave_policies(employee_id, leave_type_id, effective_from, effective_to);

-- ============================================================
-- 2. EXTEND leave_requests & attendance_daily_facts
-- ============================================================

ALTER TABLE public.leave_requests
  ADD COLUMN IF NOT EXISTS leave_type_id uuid REFERENCES public.leave_types(id) ON DELETE RESTRICT,
  ADD COLUMN IF NOT EXISTS policy_id uuid REFERENCES public.leave_policies(id) ON DELETE RESTRICT,
  ADD COLUMN IF NOT EXISTS employee_leave_policy_id uuid REFERENCES public.employee_leave_policies(id) ON DELETE RESTRICT,
  ADD COLUMN IF NOT EXISTS deducted_working_days numeric(6,2);

-- Backfill leave_type_id for existing rows without touching balances
UPDATE public.leave_requests lr
SET leave_type_id = lt.id
FROM public.leave_types lt
WHERE lt.code = lr.leave_type
  AND lr.leave_type_id IS NULL;

ALTER TABLE public.leave_requests
  ALTER COLUMN leave_type_id SET NOT NULL;

CREATE INDEX IF NOT EXISTS idx_leave_requests_policy ON public.leave_requests(policy_id);

-- Drop hardcoded CHECK constraints on leave_requests.leave_type & attendance_daily_facts.leave_type
DO $$
DECLARE
  v_con record;
BEGIN
  FOR v_con IN
    SELECT c.conname, c.conrelid::regclass AS tbl
    FROM pg_constraint c
    JOIN pg_class t ON t.oid = c.conrelid
    JOIN pg_namespace n ON n.oid = t.relnamespace
    WHERE n.nspname = 'public'
      AND t.relname IN ('leave_requests', 'attendance_daily_facts')
      AND c.contype = 'c'
      AND pg_get_constraintdef(c.oid) ILIKE '%leave_type%'
  LOOP
    EXECUTE format('ALTER TABLE %s DROP CONSTRAINT %I', v_con.tbl, v_con.conname);
  END LOOP;
END $$;

ALTER TABLE public.leave_requests
  ADD CONSTRAINT leave_requests_leave_type_code_fkey
  FOREIGN KEY (leave_type) REFERENCES public.leave_types(code) ON UPDATE RESTRICT ON DELETE RESTRICT;

ALTER TABLE public.attendance_daily_facts
  ADD CONSTRAINT attendance_daily_facts_leave_type_fkey
  FOREIGN KEY (leave_type) REFERENCES public.leave_types(code) ON UPDATE RESTRICT ON DELETE RESTRICT;

-- ============================================================
-- 3. IMMUTABLE LEDGER, ALLOCATIONS & REVERSAL ALLOCATIONS
-- ============================================================

CREATE TABLE public.leave_balance_ledger (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  employee_id uuid NOT NULL REFERENCES public.employees(id) ON DELETE RESTRICT,
  leave_type_id uuid NOT NULL REFERENCES public.leave_types(id) ON DELETE RESTRICT,
  policy_id uuid REFERENCES public.leave_policies(id) ON DELETE RESTRICT,
  leave_request_id uuid REFERENCES public.leave_requests(id) ON DELETE RESTRICT,
  source_ledger_id uuid REFERENCES public.leave_balance_ledger(id) ON DELETE RESTRICT,
  entry_type text NOT NULL CHECK (entry_type IN (
    'opening_balance',
    'entitlement_grant',
    'periodic_accrual',
    'approved_deduction',
    'reversal',
    'hr_adjustment',
    'carry_forward',
    'carry_forward_out',
    'expiry'
  )),
  delta_days numeric(6,2) NOT NULL CHECK (delta_days <> 0),
  effective_date date NOT NULL,
  expires_at date,
  period_key text,
  idempotency_key text NOT NULL UNIQUE,
  payload_hash text NOT NULL,
  note text,
  created_by uuid REFERENCES public.profiles(id) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX idx_leave_ledger_emp_type_date ON public.leave_balance_ledger(employee_id, leave_type_id, effective_date, expires_at);
CREATE INDEX idx_leave_ledger_request ON public.leave_balance_ledger(leave_request_id);
CREATE UNIQUE INDEX uq_leave_ledger_monthly_accrual
  ON public.leave_balance_ledger(employee_id, leave_type_id, period_key)
  WHERE entry_type = 'periodic_accrual';
CREATE UNIQUE INDEX uq_leave_ledger_annual_grant
  ON public.leave_balance_ledger(employee_id, leave_type_id, period_key)
  WHERE entry_type = 'entitlement_grant';

CREATE TABLE public.leave_balance_allocations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  employee_id uuid NOT NULL REFERENCES public.employees(id) ON DELETE RESTRICT,
  leave_type_id uuid NOT NULL REFERENCES public.leave_types(id) ON DELETE RESTRICT,
  debit_ledger_id uuid NOT NULL REFERENCES public.leave_balance_ledger(id) ON DELETE RESTRICT,
  credit_ledger_id uuid NOT NULL REFERENCES public.leave_balance_ledger(id) ON DELETE RESTRICT,
  allocation_effective_date date NOT NULL,
  allocated_days numeric(6,2) NOT NULL CHECK (allocated_days > 0),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX idx_leave_alloc_credit ON public.leave_balance_allocations(credit_ledger_id, allocation_effective_date);
CREATE INDEX idx_leave_alloc_debit ON public.leave_balance_allocations(debit_ledger_id);

CREATE TABLE public.leave_balance_allocation_reversals (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  employee_id uuid NOT NULL REFERENCES public.employees(id) ON DELETE RESTRICT,
  leave_type_id uuid NOT NULL REFERENCES public.leave_types(id) ON DELETE RESTRICT,
  reversal_ledger_id uuid NOT NULL REFERENCES public.leave_balance_ledger(id) ON DELETE RESTRICT,
  original_allocation_id uuid NOT NULL REFERENCES public.leave_balance_allocations(id) ON DELETE RESTRICT,
  original_debit_ledger_id uuid NOT NULL REFERENCES public.leave_balance_ledger(id) ON DELETE RESTRICT,
  credit_ledger_id uuid NOT NULL REFERENCES public.leave_balance_ledger(id) ON DELETE RESTRICT,
  reversed_days numeric(6,2) NOT NULL CHECK (reversed_days > 0),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX idx_leave_alloc_rev_alloc ON public.leave_balance_allocation_reversals(original_allocation_id);
CREATE INDEX idx_leave_alloc_rev_credit ON public.leave_balance_allocation_reversals(credit_ledger_id);

-- ============================================================
-- 4. IMMUTABILITY & INTEGRITY TRIGGERS
-- ============================================================

CREATE OR REPLACE FUNCTION public.prevent_leave_balance_mutation()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
  RAISE EXCEPTION 'LEDGER_IMMUTABLE: Catatan buku besar dan alokasi saldo cuti tidak boleh diubah atau dihapus.';
END;
$$;

CREATE TRIGGER trg_leave_balance_ledger_immutable
  BEFORE UPDATE OR DELETE ON public.leave_balance_ledger
  FOR EACH ROW EXECUTE FUNCTION public.prevent_leave_balance_mutation();

CREATE TRIGGER trg_leave_balance_allocations_immutable
  BEFORE UPDATE OR DELETE ON public.leave_balance_allocations
  FOR EACH ROW EXECUTE FUNCTION public.prevent_leave_balance_mutation();

CREATE TRIGGER trg_leave_balance_alloc_reversals_immutable
  BEFORE UPDATE OR DELETE ON public.leave_balance_allocation_reversals
  FOR EACH ROW EXECUTE FUNCTION public.prevent_leave_balance_mutation();

CREATE OR REPLACE FUNCTION public.leave_type_is_referenced(p_leave_type_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SET search_path = ''
AS $$
  SELECT EXISTS (SELECT 1 FROM public.leave_requests WHERE leave_type_id = p_leave_type_id)
      OR EXISTS (SELECT 1 FROM public.leave_policies WHERE leave_type_id = p_leave_type_id)
      OR EXISTS (SELECT 1 FROM public.leave_balance_ledger WHERE leave_type_id = p_leave_type_id);
$$;

-- Protect system/referenced leave types (code, deducts_balance, is_paid)
CREATE OR REPLACE FUNCTION public.guard_leave_type_mutation()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $$
DECLARE
  v_ref boolean;
BEGIN
  v_ref := public.leave_type_is_referenced(OLD.id);
  IF TG_OP = 'DELETE' THEN
    IF OLD.is_system THEN
      RAISE EXCEPTION 'VALIDATION_FAILED: Jenis izin sistem tidak dapat dihapus.';
    END IF;
    IF v_ref THEN
      RAISE EXCEPTION 'VALIDATION_FAILED: Jenis izin yang sudah direferensikan tidak dapat dihapus.';
    END IF;
    RETURN OLD;
  END IF;

  IF NEW.code IS DISTINCT FROM OLD.code AND (OLD.is_system OR v_ref) THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: Kode jenis izin sistem atau yang sudah dipakai tidak dapat diubah.';
  END IF;
  IF v_ref AND (NEW.deducts_balance IS DISTINCT FROM OLD.deducts_balance OR NEW.is_paid IS DISTINCT FROM OLD.is_paid) THEN
    RAISE EXCEPTION 'LEAVE_TYPE_IMMUTABLE: deducts_balance dan is_paid pada jenis izin yang sudah direferensikan tidak dapat diubah.';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER trg_guard_leave_type_mutation
  BEFORE UPDATE OR DELETE ON public.leave_types
  FOR EACH ROW EXECUTE FUNCTION public.guard_leave_type_mutation();

-- Protect used policy versions & eligibility rules from silent historical modification
CREATE OR REPLACE FUNCTION public.policy_is_used(p_policy_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SET search_path = ''
AS $$
  SELECT EXISTS (SELECT 1 FROM public.employee_leave_policies WHERE policy_id = p_policy_id)
      OR EXISTS (SELECT 1 FROM public.leave_requests WHERE policy_id = p_policy_id)
      OR EXISTS (SELECT 1 FROM public.leave_balance_ledger WHERE policy_id = p_policy_id);
$$;

CREATE OR REPLACE FUNCTION public.guard_leave_policy_mutation()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    IF public.policy_is_used(OLD.id) THEN
      RAISE EXCEPTION 'POLICY_IMMUTABLE: Kebijakan cuti yang sudah digunakan tidak dapat dihapus.';
    END IF;
    RETURN OLD;
  END IF;

  IF public.policy_is_used(OLD.id) THEN
    IF NEW.policy_code IS DISTINCT FROM OLD.policy_code
       OR NEW.version IS DISTINCT FROM OLD.version
       OR NEW.leave_type_id IS DISTINCT FROM OLD.leave_type_id
       OR NEW.effective_from IS DISTINCT FROM OLD.effective_from
       OR NEW.effective_to IS DISTINCT FROM OLD.effective_to
       OR NEW.annual_entitlement_days IS DISTINCT FROM OLD.annual_entitlement_days
       OR NEW.accrual_method IS DISTINCT FROM OLD.accrual_method
       OR NEW.proration_cutoff_day IS DISTINCT FROM OLD.proration_cutoff_day
       OR NEW.require_full_month_end IS DISTINCT FROM OLD.require_full_month_end
       OR NEW.rounding_mode IS DISTINCT FROM OLD.rounding_mode
       OR NEW.allow_carry_forward IS DISTINCT FROM OLD.allow_carry_forward
       OR NEW.max_carry_forward_days IS DISTINCT FROM OLD.max_carry_forward_days
       OR NEW.carry_forward_expiry_months IS DISTINCT FROM OLD.carry_forward_expiry_months
       OR NEW.allow_negative_balance IS DISTINCT FROM OLD.allow_negative_balance THEN
      RAISE EXCEPTION 'POLICY_IMMUTABLE: Aturan kebijakan yang sudah digunakan (termasuk effective_to) tidak boleh diubah; buat versi kebijakan baru.';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER trg_guard_leave_policy_mutation
  BEFORE UPDATE OR DELETE ON public.leave_policies
  FOR EACH ROW EXECUTE FUNCTION public.guard_leave_policy_mutation();

CREATE OR REPLACE FUNCTION public.guard_leave_policy_eligibility_mutation()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
  IF TG_OP IN ('UPDATE', 'DELETE') AND public.policy_is_used(OLD.policy_id) THEN
    RAISE EXCEPTION 'POLICY_IMMUTABLE: Aturan kelayakan kebijakan yang sudah digunakan tidak dapat diubah atau dihapus; buat versi kebijakan baru.';
  END IF;
  IF TG_OP IN ('INSERT', 'UPDATE') AND public.policy_is_used(NEW.policy_id) THEN
    RAISE EXCEPTION 'POLICY_IMMUTABLE: Aturan kelayakan kebijakan yang sudah digunakan tidak dapat ditambah atau dipindah; buat versi kebijakan baru.';
  END IF;
  RETURN COALESCE(NEW, OLD);
END;
$$;

CREATE TRIGGER trg_guard_leave_policy_eligibility_mutation
  BEFORE INSERT OR UPDATE OR DELETE ON public.leave_policy_eligibilities
  FOR EACH ROW EXECUTE FUNCTION public.guard_leave_policy_eligibility_mutation();

-- Validate assignment matches policy's leave_type_id and effective date bounds
CREATE OR REPLACE FUNCTION public.validate_employee_leave_policy()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $$
DECLARE
  v_pol public.leave_policies;
BEGIN
  SELECT * INTO v_pol FROM public.leave_policies WHERE id = NEW.policy_id;
  IF v_pol.id IS NULL THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: Kebijakan cuti tidak ditemukan.';
  END IF;
  IF v_pol.leave_type_id <> NEW.leave_type_id THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: Jenis cuti pada penugasan tidak sesuai dengan kebijakan.';
  END IF;
  IF NEW.effective_from < v_pol.effective_from
     OR (v_pol.effective_to IS NOT NULL AND (NEW.effective_to IS NULL OR NEW.effective_to > v_pol.effective_to)) THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: Rentang tanggal penugasan berada di luar masa berlaku kebijakan.';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER trg_validate_employee_leave_policy
  BEFORE INSERT OR UPDATE ON public.employee_leave_policies
  FOR EACH ROW EXECUTE FUNCTION public.validate_employee_leave_policy();

-- Keep leave_requests.leave_type and leave_type_id synchronized
CREATE OR REPLACE FUNCTION public.sync_leave_request_type()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $$
DECLARE
  v_lt public.leave_types;
BEGIN
  IF NEW.leave_type_id IS NOT NULL THEN
    SELECT * INTO v_lt FROM public.leave_types WHERE id = NEW.leave_type_id;
    IF v_lt.id IS NULL THEN
      RAISE EXCEPTION 'VALIDATION_FAILED: Jenis izin tidak valid.';
    END IF;
    NEW.leave_type := v_lt.code;
  ELSE
    SELECT * INTO v_lt FROM public.leave_types WHERE code = lower(trim(COALESCE(NEW.leave_type, '')));
    IF v_lt.id IS NULL THEN
      RAISE EXCEPTION 'VALIDATION_FAILED: Jenis izin tidak valid.';
    END IF;
    NEW.leave_type := v_lt.code;
    NEW.leave_type_id := v_lt.id;
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER trg_sync_leave_request_type
  BEFORE INSERT OR UPDATE OF leave_type, leave_type_id ON public.leave_requests
  FOR EACH ROW EXECUTE FUNCTION public.sync_leave_request_type();

-- ============================================================
-- 5. HELPER FUNCTIONS (Working Days, Rounding, Eligibility, Lot Balance)
-- ============================================================

-- Canonical working-day set (Monday-Friday, consistent with 0003-0006)
CREATE OR REPLACE FUNCTION public.leave_working_dates(p_start_date date, p_end_date date)
RETURNS SETOF date
LANGUAGE sql
IMMUTABLE
SET search_path = ''
AS $$
  SELECT d::date
  FROM generate_series(p_start_date, p_end_date, interval '1 day') AS d
  WHERE EXTRACT(ISODOW FROM d) BETWEEN 1 AND 5
  ORDER BY d ASC;
$$;

CREATE OR REPLACE FUNCTION public.count_leave_working_days(p_start_date date, p_end_date date)
RETURNS integer
LANGUAGE sql
IMMUTABLE
SET search_path = ''
AS $$
  SELECT COALESCE(count(*)::integer, 0)
  FROM public.leave_working_dates(p_start_date, p_end_date);
$$;

CREATE OR REPLACE FUNCTION public.round_leave_days(p_val numeric, p_mode text)
RETURNS numeric
LANGUAGE sql
IMMUTABLE
SET search_path = ''
AS $$
  SELECT CASE p_mode
    WHEN 'half_day_floor' THEN FLOOR(p_val * 2.0) / 2.0
    WHEN 'half_day_nearest' THEN ROUND(p_val * 2.0) / 2.0
    ELSE ROUND(p_val, 2)
  END;
$$;

CREATE OR REPLACE FUNCTION public.is_employee_eligible_for_policy(
  p_emp public.employees,
  p_policy_id uuid,
  p_as_of_date date
)
RETURNS boolean
LANGUAGE plpgsql
STABLE
SET search_path = ''
AS $$
DECLARE
  v_has_rules boolean;
  v_matched boolean;
BEGIN
  IF p_emp.hire_date > p_as_of_date THEN
    RETURN false;
  END IF;
  IF p_emp.end_date IS NOT NULL THEN
    IF p_emp.end_date < p_as_of_date THEN
      RETURN false;
    END IF;
  ELSIF p_emp.status = 'inactive' THEN
    RETURN false;
  END IF;

  SELECT EXISTS (SELECT 1 FROM public.leave_policy_eligibilities WHERE policy_id = p_policy_id)
  INTO v_has_rules;

  IF NOT v_has_rules THEN
    RETURN true;
  END IF;

  SELECT EXISTS (
    SELECT 1
    FROM public.leave_policy_eligibilities el
    WHERE el.policy_id = p_policy_id
      AND p_emp.employment_type = ANY(el.employment_types)
      AND (p_emp.hire_date + make_interval(months => el.min_tenure_months))::date <= p_as_of_date
      AND (el.department_id IS NULL OR el.department_id = p_emp.department_id)
  ) INTO v_matched;

  RETURN v_matched;
END;
$$;

CREATE OR REPLACE FUNCTION public.get_lot_remaining_days(
  p_credit_ledger_id uuid,
  p_as_of_date date DEFAULT NULL
)
RETURNS numeric
LANGUAGE sql
STABLE
SET search_path = ''
AS $$
  SELECT COALESCE(c.delta_days, 0)
    - COALESCE((
        SELECT SUM(a.allocated_days)
        FROM public.leave_balance_allocations a
        WHERE a.credit_ledger_id = c.id
          AND (p_as_of_date IS NULL OR a.allocation_effective_date <= p_as_of_date)
      ), 0)
    + COALESCE((
        SELECT SUM(r.reversed_days)
        FROM public.leave_balance_allocation_reversals r
        JOIN public.leave_balance_ledger rl ON rl.id = r.reversal_ledger_id
        WHERE r.credit_ledger_id = c.id
          AND (p_as_of_date IS NULL OR rl.effective_date <= p_as_of_date)
      ), 0)
  FROM public.leave_balance_ledger c
  WHERE c.id = p_credit_ledger_id
    AND c.delta_days > 0
    AND c.entry_type <> 'reversal';
$$;

-- Enforce full allocation & reversal integrity (must follow get_lot_remaining_days)
CREATE OR REPLACE FUNCTION public.validate_leave_allocation_insert()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $$
DECLARE
  v_debit public.leave_balance_ledger;
  v_credit public.leave_balance_ledger;
  v_debit_used numeric(6,2);
  v_credit_rem numeric(6,2);
BEGIN
  SELECT * INTO v_debit FROM public.leave_balance_ledger WHERE id = NEW.debit_ledger_id;
  SELECT * INTO v_credit FROM public.leave_balance_ledger WHERE id = NEW.credit_ledger_id;

  IF v_debit.id IS NULL OR v_credit.id IS NULL THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: Referensi ledger alokasi tidak ditemukan.';
  END IF;
  IF v_debit.entry_type NOT IN ('approved_deduction', 'hr_adjustment', 'carry_forward_out', 'expiry')
     OR v_debit.delta_days >= 0 THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: debit_ledger_id harus bertipe debit yang valid dan bernilai negatif.';
  END IF;
  IF v_credit.entry_type NOT IN ('opening_balance', 'entitlement_grant', 'periodic_accrual', 'hr_adjustment', 'carry_forward')
     OR v_credit.delta_days <= 0 THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: credit_ledger_id harus berupa lot kredit yang valid (bukan reversal).';
  END IF;
  IF v_debit.employee_id <> NEW.employee_id OR v_credit.employee_id <> NEW.employee_id THEN
    RAISE EXCEPTION 'CROSS_ENTITY_VIOLATION: Alokasi tidak boleh menghubungkan karyawan yang berbeda.';
  END IF;
  IF v_debit.leave_type_id <> NEW.leave_type_id OR v_credit.leave_type_id <> NEW.leave_type_id THEN
    RAISE EXCEPTION 'CROSS_ENTITY_VIOLATION: Alokasi tidak boleh menghubungkan jenis cuti yang berbeda.';
  END IF;
  IF NEW.allocation_effective_date < v_credit.effective_date
     OR (v_credit.expires_at IS NOT NULL AND NEW.allocation_effective_date > v_credit.expires_at) THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: Tanggal efektif alokasi berada di luar masa berlaku lot kredit.';
  END IF;

  SELECT COALESCE(SUM(a.allocated_days), 0) INTO v_debit_used
  FROM public.leave_balance_allocations a
  WHERE a.debit_ledger_id = NEW.debit_ledger_id;

  IF (v_debit_used + NEW.allocated_days) > ABS(v_debit.delta_days) THEN
    RAISE EXCEPTION 'ALLOCATION_EXCEEDS_DEBIT: Total alokasi melebihi nilai transaksi debit.';
  END IF;

  v_credit_rem := public.get_lot_remaining_days(v_credit.id);
  IF NEW.allocated_days > v_credit_rem THEN
    RAISE EXCEPTION 'ALLOCATION_EXCEEDS_CREDIT: Total alokasi melebihi sisa lot kredit.';
  END IF;

  RETURN NEW;
END;
$$;

CREATE TRIGGER trg_validate_leave_allocation_insert
  BEFORE INSERT ON public.leave_balance_allocations
  FOR EACH ROW EXECUTE FUNCTION public.validate_leave_allocation_insert();

CREATE OR REPLACE FUNCTION public.validate_leave_allocation_reversal_insert()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $$
DECLARE
  v_rev public.leave_balance_ledger;
  v_alloc public.leave_balance_allocations;
  v_debit public.leave_balance_ledger;
  v_already_reversed numeric(6,2);
  v_rev_used numeric(6,2);
BEGIN
  SELECT * INTO v_rev FROM public.leave_balance_ledger WHERE id = NEW.reversal_ledger_id;
  SELECT * INTO v_alloc FROM public.leave_balance_allocations WHERE id = NEW.original_allocation_id;

  IF v_rev.id IS NULL OR v_alloc.id IS NULL THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: Referensi reversal atau alokasi asal tidak ditemukan.';
  END IF;
  SELECT * INTO v_debit FROM public.leave_balance_ledger WHERE id = v_alloc.debit_ledger_id;
  IF v_debit.entry_type NOT IN ('approved_deduction', 'hr_adjustment') THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: Reversal hanya didukung untuk transaksi approved_deduction atau hr_adjustment.';
  END IF;
  IF v_rev.entry_type <> 'reversal' OR v_rev.delta_days <= 0 THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: reversal_ledger_id harus bertipe reversal dan bernilai positif.';
  END IF;
  IF NEW.original_debit_ledger_id <> v_alloc.debit_ledger_id OR NEW.credit_ledger_id <> v_alloc.credit_ledger_id THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: Referensi debit/kredit reversal tidak sesuai alokasi asal.';
  END IF;
  IF v_rev.employee_id <> NEW.employee_id OR v_alloc.employee_id <> NEW.employee_id THEN
    RAISE EXCEPTION 'CROSS_ENTITY_VIOLATION: Reversal tidak boleh lintas karyawan.';
  END IF;
  IF v_rev.leave_type_id <> NEW.leave_type_id OR v_alloc.leave_type_id <> NEW.leave_type_id THEN
    RAISE EXCEPTION 'CROSS_ENTITY_VIOLATION: Reversal tidak boleh lintas jenis cuti.';
  END IF;

  SELECT COALESCE(SUM(r.reversed_days), 0) INTO v_already_reversed
  FROM public.leave_balance_allocation_reversals r
  WHERE r.original_allocation_id = NEW.original_allocation_id;

  IF (v_already_reversed + NEW.reversed_days) > v_alloc.allocated_days THEN
    RAISE EXCEPTION 'REVERSAL_EXCEEDS_ALLOCATION: Jumlah reversal melebihi alokasi asal.';
  END IF;

  SELECT COALESCE(SUM(r.reversed_days), 0) INTO v_rev_used
  FROM public.leave_balance_allocation_reversals r
  WHERE r.reversal_ledger_id = NEW.reversal_ledger_id;

  IF (v_rev_used + NEW.reversed_days) > v_rev.delta_days THEN
    RAISE EXCEPTION 'REVERSAL_EXCEEDS_LEDGER: Total alokasi reversal melebihi nilai ledger reversal.';
  END IF;

  RETURN NEW;
END;
$$;

CREATE TRIGGER trg_validate_leave_allocation_reversal_insert
  BEFORE INSERT ON public.leave_balance_allocation_reversals
  FOR EACH ROW EXECUTE FUNCTION public.validate_leave_allocation_reversal_insert();

-- ============================================================
-- 6. RLS & PRIVILEGES
-- ============================================================

REVOKE ALL ON TABLE
  public.leave_types,
  public.leave_policies,
  public.leave_policy_eligibilities,
  public.employee_leave_policies,
  public.leave_balance_ledger,
  public.leave_balance_allocations,
  public.leave_balance_allocation_reversals
FROM PUBLIC, anon, authenticated;

GRANT SELECT ON TABLE
  public.leave_types,
  public.leave_policies,
  public.leave_policy_eligibilities,
  public.employee_leave_policies,
  public.leave_balance_ledger,
  public.leave_balance_allocations,
  public.leave_balance_allocation_reversals
TO authenticated;

ALTER TABLE public.leave_types ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.leave_policies ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.leave_policy_eligibilities ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.employee_leave_policies ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.leave_balance_ledger ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.leave_balance_allocations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.leave_balance_allocation_reversals ENABLE ROW LEVEL SECURITY;

CREATE POLICY leave_types_select_authenticated ON public.leave_types
  FOR SELECT TO authenticated
  USING (public.is_admin() OR public.is_active_employee());

CREATE POLICY leave_policies_select_authenticated ON public.leave_policies
  FOR SELECT TO authenticated
  USING (public.is_admin() OR public.is_active_employee());

CREATE POLICY leave_policy_eligibilities_select_authenticated ON public.leave_policy_eligibilities
  FOR SELECT TO authenticated
  USING (public.is_admin() OR public.is_active_employee());

CREATE POLICY employee_leave_policies_select_own_or_admin ON public.employee_leave_policies
  FOR SELECT TO authenticated
  USING (public.is_admin() OR (public.is_active_employee() AND employee_id = public.current_employee_id()));

CREATE POLICY leave_balance_ledger_select_own_or_admin ON public.leave_balance_ledger
  FOR SELECT TO authenticated
  USING (public.is_admin() OR (public.is_active_employee() AND employee_id = public.current_employee_id()));

CREATE POLICY leave_balance_allocations_select_own_or_admin ON public.leave_balance_allocations
  FOR SELECT TO authenticated
  USING (public.is_admin() OR (public.is_active_employee() AND employee_id = public.current_employee_id()));

CREATE POLICY leave_balance_alloc_reversals_select_own_or_admin ON public.leave_balance_allocation_reversals
  FOR SELECT TO authenticated
  USING (public.is_admin() OR (public.is_active_employee() AND employee_id = public.current_employee_id()));

-- ============================================================
-- 7. ADMINISTRATIVE & SELF-SERVICE RPCs
-- ============================================================

CREATE OR REPLACE FUNCTION public.admin_upsert_leave_type(
  p_id uuid,
  p_code text,
  p_name text,
  p_description text,
  p_is_paid boolean,
  p_deducts_balance boolean,
  p_requires_evidence boolean,
  p_evidence_required_after_days integer,
  p_max_days_per_request integer,
  p_is_active boolean
)
RETURNS public.leave_types
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_code text := lower(trim(COALESCE(p_code, '')));
  v_name text := trim(COALESCE(p_name, ''));
  v_row public.leave_types;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'AUTH_REQUIRED'; END IF;
  IF NOT public.is_admin() THEN RAISE EXCEPTION 'FORBIDDEN'; END IF;

  IF v_code !~ '^[a-z][a-z0-9_]{1,49}$' THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: Kode jenis izin harus huruf kecil/angka/underscore (2-50 karakter).';
  END IF;
  IF char_length(v_name) < 2 OR char_length(v_name) > 80 THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: Nama jenis izin harus 2-80 karakter.';
  END IF;
  IF p_max_days_per_request IS NULL OR p_max_days_per_request NOT BETWEEN 1 AND 30 THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: Maksimal hari per pengajuan harus antara 1 dan 30.';
  END IF;

  IF p_id IS NULL THEN
    INSERT INTO public.leave_types (
      code, name, description, is_paid, deducts_balance, requires_evidence,
      evidence_required_after_days, max_days_per_request, is_system, is_active
    )
    VALUES (
      v_code, v_name, NULLIF(trim(COALESCE(p_description, '')), ''),
      COALESCE(p_is_paid, true), COALESCE(p_deducts_balance, false),
      COALESCE(p_requires_evidence, false), p_evidence_required_after_days,
      p_max_days_per_request, false, COALESCE(p_is_active, true)
    )
    RETURNING * INTO v_row;
  ELSE
    UPDATE public.leave_types
    SET
      code = v_code,
      name = v_name,
      description = NULLIF(trim(COALESCE(p_description, '')), ''),
      is_paid = COALESCE(p_is_paid, true),
      deducts_balance = COALESCE(p_deducts_balance, false),
      requires_evidence = COALESCE(p_requires_evidence, false),
      evidence_required_after_days = p_evidence_required_after_days,
      max_days_per_request = p_max_days_per_request,
      is_active = COALESCE(p_is_active, true)
    WHERE id = p_id
    RETURNING * INTO v_row;

    IF v_row.id IS NULL THEN
      RAISE EXCEPTION 'VALIDATION_FAILED: Jenis izin tidak ditemukan.';
    END IF;
  END IF;

  RETURN v_row;
END;
$$;

CREATE OR REPLACE FUNCTION public.admin_upsert_leave_policy(
  p_id uuid,
  p_policy_code text,
  p_leave_type_id uuid,
  p_name text,
  p_effective_from date,
  p_effective_to date,
  p_annual_entitlement_days numeric,
  p_accrual_method text,
  p_proration_cutoff_day integer,
  p_require_full_month_end boolean,
  p_rounding_mode text,
  p_allow_carry_forward boolean,
  p_max_carry_forward_days numeric,
  p_carry_forward_expiry_months integer,
  p_allow_negative_balance boolean,
  p_is_active boolean,
  p_eligibilities jsonb DEFAULT '[]'::jsonb
)
RETURNS public.leave_policies
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_code text := lower(trim(COALESCE(p_policy_code, '')));
  v_name text := trim(COALESCE(p_name, ''));
  v_existing public.leave_policies;
  v_next_ver integer;
  v_row public.leave_policies;
  v_item jsonb;
  v_emp_types text[];
  v_min_tenure integer;
  v_dept_id uuid;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'AUTH_REQUIRED'; END IF;
  IF NOT public.is_admin() THEN RAISE EXCEPTION 'FORBIDDEN'; END IF;

  IF COALESCE(p_allow_negative_balance, false) = true THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: Saldo negatif belum didukung pada rilis ini.';
  END IF;
  IF v_code !~ '^[a-z][a-z0-9_]{1,49}$' THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: Kode kebijakan tidak valid.';
  END IF;
  IF char_length(v_name) < 2 OR char_length(v_name) > 100 THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: Nama kebijakan harus 2-100 karakter.';
  END IF;
  IF p_effective_from IS NULL OR (p_effective_to IS NOT NULL AND p_effective_to < p_effective_from) THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: Tanggal efektif kebijakan tidak valid.';
  END IF;
  IF p_annual_entitlement_days IS NULL OR p_annual_entitlement_days < 0 THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: Kuota tahunan tidak valid.';
  END IF;

  IF p_id IS NOT NULL THEN
    SELECT * INTO v_existing FROM public.leave_policies WHERE id = p_id FOR UPDATE;
    IF v_existing.id IS NULL THEN
      RAISE EXCEPTION 'VALIDATION_FAILED: Kebijakan cuti tidak ditemukan.';
    END IF;
  END IF;

  IF p_id IS NOT NULL AND NOT public.policy_is_used(p_id) THEN
    UPDATE public.leave_policies
    SET
      policy_code = v_code,
      leave_type_id = p_leave_type_id,
      name = v_name,
      effective_from = p_effective_from,
      effective_to = p_effective_to,
      annual_entitlement_days = p_annual_entitlement_days,
      accrual_method = p_accrual_method,
      proration_cutoff_day = COALESCE(p_proration_cutoff_day, 15),
      require_full_month_end = COALESCE(p_require_full_month_end, true),
      rounding_mode = COALESCE(p_rounding_mode, 'half_up_2dp'),
      allow_carry_forward = COALESCE(p_allow_carry_forward, false),
      max_carry_forward_days = CASE WHEN COALESCE(p_allow_carry_forward, false) THEN COALESCE(p_max_carry_forward_days, 0) ELSE 0 END,
      carry_forward_expiry_months = CASE WHEN COALESCE(p_allow_carry_forward, false) THEN p_carry_forward_expiry_months ELSE NULL END,
      allow_negative_balance = false,
      is_active = COALESCE(p_is_active, true)
    WHERE id = p_id
    RETURNING * INTO v_row;

    DELETE FROM public.leave_policy_eligibilities WHERE policy_id = v_row.id;
  ELSE
    SELECT COALESCE(MAX(version), 0) + 1 INTO v_next_ver
    FROM public.leave_policies
    WHERE policy_code = v_code;

    INSERT INTO public.leave_policies (
      policy_code, version, leave_type_id, name, effective_from, effective_to,
      annual_entitlement_days, accrual_method, proration_cutoff_day, require_full_month_end,
      rounding_mode, allow_carry_forward, max_carry_forward_days, carry_forward_expiry_months,
      allow_negative_balance, is_active, created_by
    )
    VALUES (
      v_code, v_next_ver, p_leave_type_id, v_name, p_effective_from, p_effective_to,
      p_annual_entitlement_days, p_accrual_method, COALESCE(p_proration_cutoff_day, 15),
      COALESCE(p_require_full_month_end, true), COALESCE(p_rounding_mode, 'half_up_2dp'),
      COALESCE(p_allow_carry_forward, false),
      CASE WHEN COALESCE(p_allow_carry_forward, false) THEN COALESCE(p_max_carry_forward_days, 0) ELSE 0 END,
      CASE WHEN COALESCE(p_allow_carry_forward, false) THEN p_carry_forward_expiry_months ELSE NULL END,
      false, COALESCE(p_is_active, true), v_uid
    )
    RETURNING * INTO v_row;
  END IF;

  IF p_eligibilities IS NOT NULL AND jsonb_typeof(p_eligibilities) = 'array' THEN
    FOR v_item IN SELECT * FROM jsonb_array_elements(p_eligibilities)
    LOOP
      SELECT array_agg(val) INTO v_emp_types
      FROM jsonb_array_elements_text(COALESCE(v_item->'employment_types', '["permanent"]'::jsonb)) AS val;

      v_min_tenure := COALESCE((v_item->>'min_tenure_months')::integer, 0);
      v_dept_id := NULLIF(trim(COALESCE(v_item->>'department_id', '')), '')::uuid;

      INSERT INTO public.leave_policy_eligibilities (policy_id, employment_types, min_tenure_months, department_id)
      VALUES (v_row.id, v_emp_types, v_min_tenure, v_dept_id);
    END LOOP;
  END IF;

  RETURN v_row;
END;
$$;

CREATE OR REPLACE FUNCTION public.admin_assign_employee_leave_policy(
  p_employee_id uuid,
  p_policy_id uuid,
  p_effective_from date,
  p_effective_to date DEFAULT NULL
)
RETURNS public.employee_leave_policies
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_emp public.employees;
  v_pol public.leave_policies;
  v_row public.employee_leave_policies;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'AUTH_REQUIRED'; END IF;
  IF NOT public.is_admin() THEN RAISE EXCEPTION 'FORBIDDEN'; END IF;
  IF p_effective_from IS NULL THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: Tanggal efektif wajib diisi.';
  END IF;

  PERFORM pg_advisory_xact_lock(hashtext('att_leave:' || p_employee_id::text));

  SELECT * INTO v_emp FROM public.employees WHERE id = p_employee_id;
  IF v_emp.id IS NULL THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: Karyawan tidak ditemukan.';
  END IF;

  SELECT * INTO v_pol FROM public.leave_policies WHERE id = p_policy_id;
  IF v_pol.id IS NULL OR NOT v_pol.is_active THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: Kebijakan cuti tidak ditemukan atau tidak aktif.';
  END IF;

  IF NOT public.is_employee_eligible_for_policy(v_emp, v_pol.id, p_effective_from) THEN
    RAISE EXCEPTION 'ELIGIBILITY_FAILED: Karyawan tidak memenuhi syarat kelayakan kebijakan pada tanggal efektif tersebut.';
  END IF;

  INSERT INTO public.employee_leave_policies (
    employee_id, leave_type_id, policy_id, effective_from, effective_to, assigned_by
  )
  VALUES (
    p_employee_id, v_pol.leave_type_id, v_pol.id, p_effective_from, p_effective_to, v_uid
  )
  RETURNING * INTO v_row;

  RETURN v_row;
END;
$$;

-- Full-range boundary check for legacy snapshot attachment
CREATE OR REPLACE FUNCTION public.admin_attach_leave_policy_snapshot(
  p_leave_id uuid,
  p_employee_leave_policy_id uuid
)
RETURNS public.leave_requests
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_lr public.leave_requests;
  v_assign public.employee_leave_policies;
  v_pol public.leave_policies;
  v_row public.leave_requests;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'AUTH_REQUIRED'; END IF;
  IF NOT public.is_admin() THEN RAISE EXCEPTION 'FORBIDDEN'; END IF;

  SELECT * INTO v_lr FROM public.leave_requests WHERE id = p_leave_id FOR UPDATE;
  IF v_lr.id IS NULL THEN RAISE EXCEPTION 'VALIDATION_FAILED: Pengajuan izin tidak ditemukan.'; END IF;
  IF v_lr.status <> 'pending' THEN RAISE EXCEPTION 'INVALID_STATUS'; END IF;

  PERFORM pg_advisory_xact_lock(hashtext('att_leave:' || v_lr.employee_id::text));

  SELECT * INTO v_assign FROM public.employee_leave_policies WHERE id = p_employee_leave_policy_id;
  IF v_assign.id IS NULL OR v_assign.employee_id <> v_lr.employee_id OR v_assign.leave_type_id <> v_lr.leave_type_id THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: Penugasan kebijakan tidak sesuai dengan karyawan atau jenis cuti.';
  END IF;

  SELECT * INTO v_pol FROM public.leave_policies WHERE id = v_assign.policy_id;
  IF v_pol.id IS NULL THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: Kebijakan cuti tidak ditemukan.';
  END IF;

  IF v_lr.start_date < v_assign.effective_from
     OR (v_assign.effective_to IS NOT NULL AND v_lr.end_date > v_assign.effective_to)
     OR v_lr.start_date < v_pol.effective_from
     OR (v_pol.effective_to IS NOT NULL AND v_lr.end_date > v_pol.effective_to) THEN
    RAISE EXCEPTION 'POLICY_BOUNDARY_CROSSED: Rentang tanggal izin melewati batas berlaku penugasan atau kebijakan.';
  END IF;

  UPDATE public.leave_requests
  SET
    policy_id = v_assign.policy_id,
    employee_leave_policy_id = v_assign.id
  WHERE id = p_leave_id
  RETURNING * INTO v_row;

  RETURN v_row;
END;
$$;

CREATE OR REPLACE FUNCTION public.admin_adjust_leave_balance(
  p_employee_id uuid,
  p_leave_type_id uuid,
  p_entry_type text,
  p_delta_days numeric,
  p_effective_date date,
  p_note text,
  p_expires_at date DEFAULT NULL,
  p_idempotency_key text DEFAULT NULL
)
RETURNS public.leave_balance_ledger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_type text := lower(trim(COALESCE(p_entry_type, '')));
  v_note text := trim(COALESCE(p_note, ''));
  v_idem text;
  v_hash text;
  v_existing public.leave_balance_ledger;
  v_row public.leave_balance_ledger;
  v_rem numeric(6,2);
  v_need numeric(6,2);
  v_take numeric(6,2);
  v_lot record;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'AUTH_REQUIRED'; END IF;
  IF NOT public.is_admin() THEN RAISE EXCEPTION 'FORBIDDEN'; END IF;

  IF v_type NOT IN ('opening_balance', 'hr_adjustment') THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: entry_type harus opening_balance atau hr_adjustment.';
  END IF;
  IF p_delta_days IS NULL OR p_delta_days = 0 THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: delta_days tidak boleh 0.';
  END IF;
  IF v_type = 'opening_balance' AND p_delta_days < 0 THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: opening_balance harus positif.';
  END IF;
  IF p_effective_date IS NULL OR char_length(v_note) < 5 THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: Tanggal efektif dan catatan (min 5 karakter) wajib diisi.';
  END IF;

  PERFORM pg_advisory_xact_lock(hashtext('att_leave:' || p_employee_id::text));

  v_idem := COALESCE(
    NULLIF(trim(COALESCE(p_idempotency_key, '')), ''),
    v_type || ':' || p_employee_id::text || ':' || p_leave_type_id::text || ':' || p_effective_date::text || ':' || gen_random_uuid()::text
  );
  v_hash := md5(p_employee_id::text || '|' || p_leave_type_id::text || '|' || v_type || '|' || p_delta_days::text || '|' || p_effective_date::text || '|' || COALESCE(p_expires_at::text, ''));

  SELECT * INTO v_existing FROM public.leave_balance_ledger WHERE idempotency_key = v_idem;
  IF v_existing.id IS NOT NULL THEN
    IF v_existing.payload_hash = v_hash THEN
      RETURN v_existing;
    END IF;
    RAISE EXCEPTION 'IDEMPOTENCY_CONFLICT';
  END IF;

  IF p_delta_days < 0 THEN
    v_need := ABS(p_delta_days);
    SELECT COALESCE(SUM(public.get_lot_remaining_days(c.id)), 0)
    INTO v_rem
    FROM public.leave_balance_ledger c
    WHERE c.employee_id = p_employee_id
      AND c.leave_type_id = p_leave_type_id
      AND c.delta_days > 0
      AND c.entry_type <> 'reversal'
      AND c.effective_date <= p_effective_date
      AND (c.expires_at IS NULL OR c.expires_at >= p_effective_date);

    IF v_rem < v_need THEN
      RAISE EXCEPTION 'INSUFFICIENT_LEAVE_BALANCE';
    END IF;
  END IF;

  INSERT INTO public.leave_balance_ledger (
    employee_id, leave_type_id, entry_type, delta_days, effective_date, expires_at,
    idempotency_key, payload_hash, note, created_by
  )
  VALUES (
    p_employee_id, p_leave_type_id, v_type, p_delta_days, p_effective_date, p_expires_at,
    v_idem, v_hash, v_note, v_uid
  )
  RETURNING * INTO v_row;

  IF p_delta_days < 0 THEN
    v_need := ABS(p_delta_days);
    FOR v_lot IN
      SELECT c.id, public.get_lot_remaining_days(c.id) AS rem
      FROM public.leave_balance_ledger c
      WHERE c.employee_id = p_employee_id
        AND c.leave_type_id = p_leave_type_id
        AND c.delta_days > 0
        AND c.entry_type <> 'reversal'
        AND c.effective_date <= p_effective_date
        AND (c.expires_at IS NULL OR c.expires_at >= p_effective_date)
      ORDER BY c.expires_at ASC NULLS LAST, c.effective_date ASC, c.created_at ASC, c.id ASC
    LOOP
      EXIT WHEN v_need <= 0;
      IF v_lot.rem > 0 THEN
        v_take := LEAST(v_need, v_lot.rem);
        INSERT INTO public.leave_balance_allocations (
          employee_id, leave_type_id, debit_ledger_id, credit_ledger_id, allocation_effective_date, allocated_days
        )
        VALUES (
          p_employee_id, p_leave_type_id, v_row.id, v_lot.id, p_effective_date, v_take
        );
        v_need := v_need - v_take;
      END IF;
    END LOOP;
  END IF;

  RETURN v_row;
END;
$$;

CREATE OR REPLACE FUNCTION public.admin_reverse_leave_deduction(
  p_original_debit_ledger_id uuid,
  p_reverse_days numeric,
  p_note text,
  p_idempotency_key text DEFAULT NULL
)
RETURNS public.leave_balance_ledger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_debit public.leave_balance_ledger;
  v_note text := trim(COALESCE(p_note, ''));
  v_idem text;
  v_hash text;
  v_existing public.leave_balance_ledger;
  v_row public.leave_balance_ledger;
  v_reversible numeric(6,2);
  v_need numeric(6,2);
  v_take numeric(6,2);
  v_alloc record;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'AUTH_REQUIRED'; END IF;
  IF NOT public.is_admin() THEN RAISE EXCEPTION 'FORBIDDEN'; END IF;
  IF p_reverse_days IS NULL OR p_reverse_days <= 0 THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: Jumlah reversal harus lebih dari 0.';
  END IF;
  IF char_length(v_note) < 5 THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: Catatan reversal wajib minimal 5 karakter.';
  END IF;

  SELECT * INTO v_debit FROM public.leave_balance_ledger WHERE id = p_original_debit_ledger_id;
  IF v_debit.id IS NULL OR v_debit.delta_days >= 0 THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: Transaksi debit asal tidak ditemukan.';
  END IF;
  IF v_debit.entry_type NOT IN ('approved_deduction', 'hr_adjustment') THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: Reversal hanya berlaku untuk approved_deduction atau hr_adjustment.';
  END IF;

  PERFORM pg_advisory_xact_lock(hashtext('att_leave:' || v_debit.employee_id::text));

  v_idem := COALESCE(
    NULLIF(trim(COALESCE(p_idempotency_key, '')), ''),
    'reversal:' || p_original_debit_ledger_id::text || ':' || gen_random_uuid()::text
  );
  v_hash := md5(p_original_debit_ledger_id::text || '|' || p_reverse_days::text || '|' || v_note);

  SELECT * INTO v_existing FROM public.leave_balance_ledger WHERE idempotency_key = v_idem;
  IF v_existing.id IS NOT NULL THEN
    IF v_existing.payload_hash = v_hash THEN
      RETURN v_existing;
    END IF;
    RAISE EXCEPTION 'IDEMPOTENCY_CONFLICT';
  END IF;

  SELECT COALESCE(SUM(
    a.allocated_days - COALESCE((
      SELECT SUM(r.reversed_days)
      FROM public.leave_balance_allocation_reversals r
      WHERE r.original_allocation_id = a.id
    ), 0)
  ), 0)
  INTO v_reversible
  FROM public.leave_balance_allocations a
  WHERE a.debit_ledger_id = v_debit.id;

  IF v_reversible < p_reverse_days THEN
    RAISE EXCEPTION 'REVERSAL_EXCEEDS_ALLOCATION: Jumlah reversal melebihi sisa alokasi yang dapat dikembalikan.';
  END IF;

  INSERT INTO public.leave_balance_ledger (
    employee_id, leave_type_id, policy_id, leave_request_id, source_ledger_id,
    entry_type, delta_days, effective_date, idempotency_key, payload_hash, note, created_by
  )
  VALUES (
    v_debit.employee_id, v_debit.leave_type_id, v_debit.policy_id, v_debit.leave_request_id, v_debit.id,
    'reversal', p_reverse_days, public.today_wita(), v_idem, v_hash, v_note, v_uid
  )
  RETURNING * INTO v_row;

  v_need := p_reverse_days;
  FOR v_alloc IN
    SELECT
      a.id AS alloc_id,
      a.credit_ledger_id,
      (a.allocated_days - COALESCE((
        SELECT SUM(r.reversed_days)
        FROM public.leave_balance_allocation_reversals r
        WHERE r.original_allocation_id = a.id
      ), 0)) AS avail_rev
    FROM public.leave_balance_allocations a
    WHERE a.debit_ledger_id = v_debit.id
    ORDER BY a.allocation_effective_date DESC, a.created_at DESC, a.id DESC
  LOOP
    EXIT WHEN v_need <= 0;
    IF v_alloc.avail_rev > 0 THEN
      v_take := LEAST(v_need, v_alloc.avail_rev);
      INSERT INTO public.leave_balance_allocation_reversals (
        employee_id, leave_type_id, reversal_ledger_id, original_allocation_id,
        original_debit_ledger_id, credit_ledger_id, reversed_days
      )
      VALUES (
        v_debit.employee_id, v_debit.leave_type_id, v_row.id, v_alloc.alloc_id,
        v_debit.id, v_alloc.credit_ledger_id, v_take
      );
      v_need := v_need - v_take;
    END IF;
  END LOOP;

  RETURN v_row;
END;
$$;

-- Deterministic accrual: selects single authoritative assignment at month_end (or latest overlapping)
CREATE OR REPLACE FUNCTION public.admin_run_leave_accrual(
  p_period_month date,
  p_policy_id uuid DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_month_start date := date_trunc('month', p_period_month)::date;
  v_month_end date := (date_trunc('month', p_period_month) + interval '1 month - 1 day')::date;
  v_year integer := EXTRACT(YEAR FROM p_period_month)::integer;
  v_year_start date := make_date(v_year, 1, 1);
  v_year_end date := make_date(v_year, 12, 31);
  v_emp public.employees;
  v_lt_rec record;
  v_assign public.employee_leave_policies;
  v_pol public.leave_policies;
  v_credit numeric(6,2);
  v_k integer;
  v_m integer;
  v_ms date;
  v_me date;
  v_elig_start date;
  v_elig_end date;
  v_min_tenure integer;
  v_entry_type text;
  v_period_key text;
  v_idem text;
  v_hash text;
  v_existing public.leave_balance_ledger;
  v_processed integer := 0;
  v_created integer := 0;
  v_skipped integer := 0;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'AUTH_REQUIRED'; END IF;
  IF NOT public.is_admin() THEN RAISE EXCEPTION 'FORBIDDEN'; END IF;
  IF p_period_month IS NULL THEN RAISE EXCEPTION 'VALIDATION_FAILED: Periode bulan wajib diisi.'; END IF;

  FOR v_emp IN
    SELECT * FROM public.employees ORDER BY id ASC
  LOOP
    PERFORM pg_advisory_xact_lock(hashtext('att_leave:' || v_emp.id::text));

    -- One deterministic assignment per (employee, leave_type) for the period
    FOR v_lt_rec IN
      SELECT DISTINCT a.leave_type_id
      FROM public.employee_leave_policies a
      JOIN public.leave_policies p ON p.id = a.policy_id
      WHERE a.employee_id = v_emp.id
        AND (p_policy_id IS NULL OR p.id = p_policy_id)
        AND p.accrual_method IN ('upfront_annual', 'monthly_pro_rata')
        AND a.effective_from <= v_month_end
        AND (a.effective_to IS NULL OR a.effective_to >= v_month_start)
      ORDER BY a.leave_type_id ASC
    LOOP
      -- Prefer assignment active at month_end, else latest overlapping assignment in the month
      SELECT a.* INTO v_assign
      FROM public.employee_leave_policies a
      JOIN public.leave_policies p ON p.id = a.policy_id
      WHERE a.employee_id = v_emp.id
        AND a.leave_type_id = v_lt_rec.leave_type_id
        AND (p_policy_id IS NULL OR p.id = p_policy_id)
        AND p.accrual_method IN ('upfront_annual', 'monthly_pro_rata')
        AND a.effective_from <= v_month_end
        AND (a.effective_to IS NULL OR a.effective_to >= v_month_start)
      ORDER BY (a.effective_to IS NULL OR a.effective_to >= v_month_end) DESC, a.effective_from DESC
      LIMIT 1;

      v_processed := v_processed + 1;
      SELECT * INTO v_pol FROM public.leave_policies WHERE id = v_assign.policy_id;

      SELECT COALESCE(MIN(el.min_tenure_months), 0) INTO v_min_tenure
      FROM public.leave_policy_eligibilities el
      WHERE el.policy_id = v_pol.id
        AND v_emp.employment_type = ANY(el.employment_types)
        AND (el.department_id IS NULL OR el.department_id = v_emp.department_id);

      v_elig_start := GREATEST(
        (v_emp.hire_date + make_interval(months => COALESCE(v_min_tenure, 0)))::date,
        v_assign.effective_from,
        v_pol.effective_from
      );
      v_elig_end := LEAST(
        COALESCE(v_emp.end_date, '9999-12-31'::date),
        COALESCE(v_assign.effective_to, '9999-12-31'::date),
        COALESCE(v_pol.effective_to, '9999-12-31'::date)
      );

      v_credit := 0;
      IF v_pol.accrual_method = 'monthly_pro_rata' THEN
        IF public.is_employee_eligible_for_policy(v_emp, v_pol.id, v_month_end)
           AND v_elig_start <= (v_month_start + (v_pol.proration_cutoff_day - 1))
           AND (NOT v_pol.require_full_month_end OR v_elig_end >= v_month_end) THEN
          v_credit := public.round_leave_days(v_pol.annual_entitlement_days / 12.0, v_pol.rounding_mode);
        END IF;
        v_entry_type := 'periodic_accrual';
        v_period_key := to_char(v_month_start, 'YYYY-MM');
        v_idem := 'accrual:' || v_emp.id::text || ':' || v_pol.leave_type_id::text || ':' || v_assign.id::text || ':' || v_pol.id::text || ':' || v_period_key;
      ELSE
        v_k := 0;
        FOR v_m IN 1..12 LOOP
          v_ms := make_date(v_year, v_m, 1);
          v_me := (v_ms + interval '1 month - 1 day')::date;
          IF public.is_employee_eligible_for_policy(v_emp, v_pol.id, v_me)
             AND v_elig_start <= (v_ms + (v_pol.proration_cutoff_day - 1))
             AND (NOT v_pol.require_full_month_end OR v_elig_end >= v_me) THEN
            v_k := v_k + 1;
          END IF;
        END LOOP;
        IF v_k > 0 THEN
          v_credit := public.round_leave_days((v_pol.annual_entitlement_days * v_k) / 12.0, v_pol.rounding_mode);
        END IF;
        v_entry_type := 'entitlement_grant';
        v_period_key := v_year::text;
        v_idem := 'grant:' || v_emp.id::text || ':' || v_pol.leave_type_id::text || ':' || v_assign.id::text || ':' || v_pol.id::text || ':' || v_period_key;
      END IF;

      IF v_credit <= 0 THEN
        v_skipped := v_skipped + 1;
        CONTINUE;
      END IF;

      v_hash := md5(
        v_emp.id::text || '|' || v_pol.leave_type_id::text || '|' || v_assign.id::text || '|' ||
        v_pol.id::text || '|' || v_entry_type || '|' || v_credit::text || '|' || v_period_key
      );

      SELECT * INTO v_existing
      FROM public.leave_balance_ledger l
      WHERE l.employee_id = v_emp.id
        AND l.leave_type_id = v_pol.leave_type_id
        AND l.entry_type = v_entry_type
        AND l.period_key = v_period_key
      LIMIT 1;

      IF v_existing.id IS NOT NULL THEN
        IF v_existing.idempotency_key = v_idem AND v_existing.payload_hash = v_hash THEN
          v_skipped := v_skipped + 1;
          CONTINUE;
        END IF;
        RAISE EXCEPTION 'IDEMPOTENCY_CONFLICT';
      END IF;

      INSERT INTO public.leave_balance_ledger (
        employee_id, leave_type_id, policy_id, entry_type, delta_days,
        effective_date, expires_at, period_key, idempotency_key, payload_hash, note, created_by
      )
      VALUES (
        v_emp.id, v_pol.leave_type_id, v_pol.id, v_entry_type, v_credit,
        CASE WHEN v_entry_type = 'periodic_accrual' THEN v_month_start ELSE GREATEST(v_year_start, v_elig_start) END,
        v_year_end,
        v_period_key,
        v_idem,
        v_hash,
        CASE WHEN v_entry_type = 'periodic_accrual' THEN 'Accrual bulanan ' || v_period_key ELSE 'Kuota tahunan ' || v_period_key END,
        v_uid
      );
      v_created := v_created + 1;
    END LOOP;
  END LOOP;

  RETURN jsonb_build_object('processed', v_processed, 'created', v_created, 'skipped', v_skipped);
END;
$$;

-- Hardened carry-forward: checks cf_out, cf_in, cf_exp & handles v_transfer = 0 safely on retries
CREATE OR REPLACE FUNCTION public.admin_run_leave_carry_forward(
  p_from_year integer,
  p_to_year integer,
  p_leave_type_id uuid DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_cutoff date;
  v_dest_date date;
  v_period_key text;
  v_emp public.employees;
  v_lt record;
  v_pol public.leave_policies;
  v_total_rem numeric(6,2);
  v_transfer numeric(6,2);
  v_excess numeric(6,2);
  v_idem_out text;
  v_idem_in text;
  v_idem_exp text;
  v_hash text;
  v_existing_out public.leave_balance_ledger;
  v_existing_in public.leave_balance_ledger;
  v_existing_exp public.leave_balance_ledger;
  v_out_row public.leave_balance_ledger;
  v_exp_row public.leave_balance_ledger;
  v_dest_exp date;
  v_need numeric(6,2);
  v_take numeric(6,2);
  v_lot record;
  v_transferred integer := 0;
  v_expired integer := 0;
  v_skipped integer := 0;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'AUTH_REQUIRED'; END IF;
  IF NOT public.is_admin() THEN RAISE EXCEPTION 'FORBIDDEN'; END IF;
  IF p_from_year IS NULL OR p_to_year IS NULL OR p_to_year <> (p_from_year + 1) THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: p_to_year harus p_from_year + 1.';
  END IF;

  v_cutoff := make_date(p_from_year, 12, 31);
  v_dest_date := make_date(p_to_year, 1, 1);
  v_period_key := p_from_year::text || '->' || p_to_year::text;

  FOR v_emp IN SELECT * FROM public.employees ORDER BY id ASC LOOP
    PERFORM pg_advisory_xact_lock(hashtext('att_leave:' || v_emp.id::text));

    FOR v_lt IN
      SELECT DISTINCT l.leave_type_id
      FROM public.leave_balance_ledger l
      WHERE l.employee_id = v_emp.id
        AND (p_leave_type_id IS NULL OR l.leave_type_id = p_leave_type_id)
        AND l.effective_date <= v_cutoff
      ORDER BY l.leave_type_id ASC
    LOOP
      SELECT p.* INTO v_pol
      FROM public.employee_leave_policies a
      JOIN public.leave_policies p ON p.id = a.policy_id
      WHERE a.employee_id = v_emp.id
        AND a.leave_type_id = v_lt.leave_type_id
        AND a.effective_from <= v_cutoff
        AND (a.effective_to IS NULL OR a.effective_to >= v_cutoff)
      ORDER BY a.effective_from DESC
      LIMIT 1;

      v_idem_out := 'cf_out:' || v_emp.id::text || ':' || v_lt.leave_type_id::text || ':' || v_period_key;
      v_idem_in := 'cf_in:' || v_emp.id::text || ':' || v_lt.leave_type_id::text || ':' || v_period_key;
      v_idem_exp := 'cf_exp:' || v_emp.id::text || ':' || v_lt.leave_type_id::text || ':' || v_period_key;

      SELECT * INTO v_existing_out FROM public.leave_balance_ledger WHERE idempotency_key = v_idem_out;
      SELECT * INTO v_existing_in FROM public.leave_balance_ledger WHERE idempotency_key = v_idem_in;
      SELECT * INTO v_existing_exp FROM public.leave_balance_ledger WHERE idempotency_key = v_idem_exp;

      IF v_existing_out.id IS NOT NULL OR v_existing_in.id IS NOT NULL OR v_existing_exp.id IS NOT NULL THEN
        -- Verify transfer balance & policy hash consistency on retry
        IF (v_existing_out.id IS NOT NULL) <> (v_existing_in.id IS NOT NULL) THEN
          RAISE EXCEPTION 'IDEMPOTENCY_CONFLICT';
        END IF;
        IF v_existing_out.id IS NOT NULL AND v_existing_in.delta_days <> ABS(v_existing_out.delta_days) THEN
          RAISE EXCEPTION 'IDEMPOTENCY_CONFLICT';
        END IF;
        IF COALESCE(v_existing_out.policy_id, v_existing_exp.policy_id) IS DISTINCT FROM v_pol.id THEN
          RAISE EXCEPTION 'IDEMPOTENCY_CONFLICT';
        END IF;
        v_skipped := v_skipped + 1;
        CONTINUE;
      END IF;

      SELECT COALESCE(SUM(public.get_lot_remaining_days(c.id, v_cutoff)), 0)
      INTO v_total_rem
      FROM public.leave_balance_ledger c
      WHERE c.employee_id = v_emp.id
        AND c.leave_type_id = v_lt.leave_type_id
        AND c.delta_days > 0
        AND c.entry_type <> 'reversal'
        AND c.effective_date <= v_cutoff
        AND (c.expires_at IS NULL OR c.expires_at >= v_cutoff);

      IF v_total_rem <= 0 THEN
        CONTINUE;
      END IF;

      IF v_pol.id IS NOT NULL AND v_pol.allow_carry_forward THEN
        v_transfer := LEAST(v_total_rem, v_pol.max_carry_forward_days);
      ELSE
        v_transfer := 0;
      END IF;
      v_excess := v_total_rem - v_transfer;

      v_hash := md5(
        v_emp.id::text || '|' || v_lt.leave_type_id::text || '|' || COALESCE(v_pol.id::text, '') || '|' ||
        v_total_rem::text || '|' || v_transfer::text || '|' || v_excess::text
      );

      IF v_transfer > 0 THEN
        INSERT INTO public.leave_balance_ledger (
          employee_id, leave_type_id, policy_id, entry_type, delta_days, effective_date,
          period_key, idempotency_key, payload_hash, note, created_by
        )
        VALUES (
          v_emp.id, v_lt.leave_type_id, v_pol.id, 'carry_forward_out', -v_transfer, v_cutoff,
          v_period_key, v_idem_out, v_hash, 'Transfer carry-forward keluar ' || p_from_year::text, v_uid
        )
        RETURNING * INTO v_out_row;

        v_need := v_transfer;
        FOR v_lot IN
          SELECT c.id, public.get_lot_remaining_days(c.id, v_cutoff) AS rem
          FROM public.leave_balance_ledger c
          WHERE c.employee_id = v_emp.id
            AND c.leave_type_id = v_lt.leave_type_id
            AND c.delta_days > 0
            AND c.entry_type <> 'reversal'
            AND c.effective_date <= v_cutoff
            AND (c.expires_at IS NULL OR c.expires_at >= v_cutoff)
          ORDER BY c.expires_at ASC NULLS LAST, c.effective_date ASC, c.created_at ASC, c.id ASC
        LOOP
          EXIT WHEN v_need <= 0;
          IF v_lot.rem > 0 THEN
            v_take := LEAST(v_need, v_lot.rem);
            INSERT INTO public.leave_balance_allocations (
              employee_id, leave_type_id, debit_ledger_id, credit_ledger_id, allocation_effective_date, allocated_days
            )
            VALUES (
              v_emp.id, v_lt.leave_type_id, v_out_row.id, v_lot.id, v_cutoff, v_take
            );
            v_need := v_need - v_take;
          END IF;
        END LOOP;

        v_dest_exp := CASE
          WHEN v_pol.carry_forward_expiry_months IS NOT NULL
          THEN (v_dest_date + make_interval(months => v_pol.carry_forward_expiry_months) - interval '1 day')::date
          ELSE make_date(p_to_year, 12, 31)
        END;

        INSERT INTO public.leave_balance_ledger (
          employee_id, leave_type_id, policy_id, source_ledger_id, entry_type, delta_days,
          effective_date, expires_at, period_key, idempotency_key, payload_hash, note, created_by
        )
        VALUES (
          v_emp.id, v_lt.leave_type_id, v_pol.id, v_out_row.id, 'carry_forward', v_transfer,
          v_dest_date, v_dest_exp, v_period_key, v_idem_in, v_hash,
          'Saldo carry-forward dari ' || p_from_year::text, v_uid
        );
        v_transferred := v_transferred + 1;
      END IF;

      IF v_excess > 0 THEN
        INSERT INTO public.leave_balance_ledger (
          employee_id, leave_type_id, policy_id, entry_type, delta_days, effective_date,
          period_key, idempotency_key, payload_hash, note, created_by
        )
        VALUES (
          v_emp.id, v_lt.leave_type_id, v_pol.id, 'expiry', -v_excess, v_cutoff,
          v_period_key, v_idem_exp, v_hash, 'Kelebihan kuota akhir tahun hangus', v_uid
        )
        RETURNING * INTO v_exp_row;

        v_need := v_excess;
        FOR v_lot IN
          SELECT c.id, public.get_lot_remaining_days(c.id, v_cutoff) AS rem
          FROM public.leave_balance_ledger c
          WHERE c.employee_id = v_emp.id
            AND c.leave_type_id = v_lt.leave_type_id
            AND c.delta_days > 0
            AND c.entry_type <> 'reversal'
            AND c.effective_date <= v_cutoff
            AND (c.expires_at IS NULL OR c.expires_at >= v_cutoff)
          ORDER BY c.expires_at ASC NULLS LAST, c.effective_date ASC, c.created_at ASC, c.id ASC
        LOOP
          EXIT WHEN v_need <= 0;
          IF v_lot.rem > 0 THEN
            v_take := LEAST(v_need, v_lot.rem);
            INSERT INTO public.leave_balance_allocations (
              employee_id, leave_type_id, debit_ledger_id, credit_ledger_id, allocation_effective_date, allocated_days
            )
            VALUES (
              v_emp.id, v_lt.leave_type_id, v_exp_row.id, v_lot.id, v_cutoff, v_take
            );
            v_need := v_need - v_take;
          END IF;
        END LOOP;
        v_expired := v_expired + 1;
      END IF;
    END LOOP;
  END LOOP;

  RETURN jsonb_build_object('transferred', v_transferred, 'expired', v_expired, 'skipped', v_skipped);
END;
$$;

CREATE OR REPLACE FUNCTION public.admin_expire_leave_balances(p_as_of_date date DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_as_of date := COALESCE(p_as_of_date, public.today_wita());
  v_lot record;
  v_rem numeric(6,2);
  v_idem text;
  v_hash text;
  v_existing public.leave_balance_ledger;
  v_exp_row public.leave_balance_ledger;
  v_expired_count integer := 0;
  v_skipped integer := 0;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'AUTH_REQUIRED'; END IF;
  IF NOT public.is_admin() THEN RAISE EXCEPTION 'FORBIDDEN'; END IF;

  FOR v_lot IN
    SELECT c.*
    FROM public.leave_balance_ledger c
    WHERE c.delta_days > 0
      AND c.entry_type <> 'reversal'
      AND c.expires_at IS NOT NULL
      AND c.expires_at < v_as_of
    ORDER BY c.employee_id ASC, c.expires_at ASC, c.id ASC
  LOOP
    PERFORM pg_advisory_xact_lock(hashtext('att_leave:' || v_lot.employee_id::text));

    v_idem := 'expiry:' || v_lot.id::text;
    SELECT * INTO v_existing FROM public.leave_balance_ledger WHERE idempotency_key = v_idem;
    IF v_existing.id IS NOT NULL THEN
      v_skipped := v_skipped + 1;
      CONTINUE;
    END IF;

    v_rem := public.get_lot_remaining_days(v_lot.id, v_lot.expires_at);
    IF v_rem <= 0 THEN
      CONTINUE;
    END IF;

    v_hash := md5(v_lot.id::text || '|' || v_rem::text || '|' || v_lot.expires_at::text);

    INSERT INTO public.leave_balance_ledger (
      employee_id, leave_type_id, policy_id, source_ledger_id, entry_type, delta_days,
      effective_date, idempotency_key, payload_hash, note, created_by
    )
    VALUES (
      v_lot.employee_id, v_lot.leave_type_id, v_lot.policy_id, v_lot.id, 'expiry', -v_rem,
      v_lot.expires_at, v_idem, v_hash, 'Saldo lot kedaluwarsa per ' || v_lot.expires_at::text, v_uid
    )
    RETURNING * INTO v_exp_row;

    INSERT INTO public.leave_balance_allocations (
      employee_id, leave_type_id, debit_ledger_id, credit_ledger_id, allocation_effective_date, allocated_days
    )
    VALUES (
      v_lot.employee_id, v_lot.leave_type_id, v_exp_row.id, v_lot.id, v_lot.expires_at, v_rem
    );

    v_expired_count := v_expired_count + 1;
  END LOOP;

  RETURN jsonb_build_object('expired_lots', v_expired_count, 'skipped', v_skipped);
END;
$$;

-- Consistent historical as-of balance report (distinguishes gross_credited & carry_forward_credited)
CREATE OR REPLACE FUNCTION public.get_my_leave_balances(p_as_of_date date DEFAULT NULL)
RETURNS TABLE (
  leave_type_id uuid,
  leave_type_code text,
  leave_type_name text,
  deducts_balance boolean,
  gross_credited numeric,
  carry_forward_credited numeric,
  total_credited numeric,
  total_deducted numeric,
  total_expired numeric,
  available_balance numeric,
  next_expiry_date date
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_emp_id uuid;
  v_as_of date := COALESCE(p_as_of_date, public.today_wita());
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'AUTH_REQUIRED'; END IF;
  IF NOT public.is_active_employee() THEN RAISE EXCEPTION 'FORBIDDEN'; END IF;
  v_emp_id := public.current_employee_id();
  IF v_emp_id IS NULL THEN RAISE EXCEPTION 'FORBIDDEN'; END IF;

  RETURN QUERY
  SELECT
    lt.id AS leave_type_id,
    lt.code AS leave_type_code,
    lt.name AS leave_type_name,
    lt.deducts_balance,
    COALESCE((
      SELECT SUM(c.delta_days)
      FROM public.leave_balance_ledger c
      WHERE c.employee_id = v_emp_id
        AND c.leave_type_id = lt.id
        AND c.entry_type IN ('opening_balance', 'entitlement_grant', 'periodic_accrual', 'hr_adjustment')
        AND c.delta_days > 0
        AND c.effective_date <= v_as_of
    ), 0)::numeric AS gross_credited,
    COALESCE((
      SELECT SUM(c.delta_days)
      FROM public.leave_balance_ledger c
      WHERE c.employee_id = v_emp_id
        AND c.leave_type_id = lt.id
        AND c.entry_type = 'carry_forward'
        AND c.effective_date <= v_as_of
    ), 0)::numeric AS carry_forward_credited,
    COALESCE((
      SELECT SUM(c.delta_days)
      FROM public.leave_balance_ledger c
      WHERE c.employee_id = v_emp_id
        AND c.leave_type_id = lt.id
        AND c.delta_days > 0
        AND c.entry_type <> 'reversal'
        AND c.effective_date <= v_as_of
    ), 0)::numeric AS total_credited,
    COALESCE((
      SELECT SUM(a.allocated_days) - COALESCE((
        SELECT SUM(r.reversed_days)
        FROM public.leave_balance_allocation_reversals r
        JOIN public.leave_balance_ledger rl ON rl.id = r.reversal_ledger_id
        WHERE r.original_debit_ledger_id = d.id
          AND rl.effective_date <= v_as_of
      ), 0)
      FROM public.leave_balance_ledger d
      JOIN public.leave_balance_allocations a ON a.debit_ledger_id = d.id
      WHERE d.employee_id = v_emp_id
        AND d.leave_type_id = lt.id
        AND d.entry_type IN ('approved_deduction', 'hr_adjustment')
        AND d.delta_days < 0
        AND a.allocation_effective_date <= v_as_of
    ), 0)::numeric AS total_deducted,
    COALESCE((
      SELECT ABS(SUM(e.delta_days))
      FROM public.leave_balance_ledger e
      WHERE e.employee_id = v_emp_id
        AND e.leave_type_id = lt.id
        AND e.entry_type = 'expiry'
        AND e.effective_date <= v_as_of
    ), 0)::numeric AS total_expired,
    COALESCE((
      SELECT SUM(public.get_lot_remaining_days(c.id, v_as_of))
      FROM public.leave_balance_ledger c
      WHERE c.employee_id = v_emp_id
        AND c.leave_type_id = lt.id
        AND c.delta_days > 0
        AND c.entry_type <> 'reversal'
        AND c.effective_date <= v_as_of
        AND (c.expires_at IS NULL OR c.expires_at >= v_as_of)
    ), 0)::numeric AS available_balance,
    (
      SELECT MIN(c.expires_at)
      FROM public.leave_balance_ledger c
      WHERE c.employee_id = v_emp_id
        AND c.leave_type_id = lt.id
        AND c.delta_days > 0
        AND c.entry_type <> 'reversal'
        AND c.effective_date <= v_as_of
        AND c.expires_at IS NOT NULL
        AND c.expires_at >= v_as_of
        AND public.get_lot_remaining_days(c.id, v_as_of) > 0
    ) AS next_expiry_date
  FROM public.leave_types lt
  WHERE lt.is_active = true
  ORDER BY lt.deducts_balance DESC, lt.name ASC;
END;
$$;

CREATE OR REPLACE FUNCTION public.get_employee_leave_ledger(
  p_employee_id uuid DEFAULT NULL,
  p_leave_type_id uuid DEFAULT NULL
)
RETURNS SETOF public.leave_balance_ledger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_target_emp uuid;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'AUTH_REQUIRED'; END IF;

  IF public.is_admin() THEN
    v_target_emp := COALESCE(p_employee_id, public.current_employee_id());
  ELSE
    IF NOT public.is_active_employee() THEN RAISE EXCEPTION 'FORBIDDEN'; END IF;
    v_target_emp := public.current_employee_id();
    IF p_employee_id IS NOT NULL AND p_employee_id <> v_target_emp THEN
      RAISE EXCEPTION 'FORBIDDEN';
    END IF;
  END IF;

  RETURN QUERY
  SELECT l.*
  FROM public.leave_balance_ledger l
  WHERE l.employee_id = v_target_emp
    AND (p_leave_type_id IS NULL OR l.leave_type_id = p_leave_type_id)
  ORDER BY l.effective_date DESC, l.created_at DESC;
END;
$$;

-- ============================================================
-- 8. INTEGRATED APPROVAL WORKFLOW RPCs (0006 signatures preserved)
-- ============================================================

CREATE OR REPLACE FUNCTION public.create_leave_request(
  p_leave_type text,
  p_start_date date,
  p_end_date date,
  p_reason text,
  p_evidence_path text DEFAULT NULL
)
RETURNS public.leave_requests
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_emp public.employees;
  v_lt public.leave_types;
  v_type text := lower(trim(COALESCE(p_leave_type, '')));
  v_reason text := trim(COALESCE(p_reason, ''));
  v_path text := NULLIF(trim(COALESCE(p_evidence_path, '')), '');
  v_today date := public.today_wita();
  v_working_days integer;
  v_assign public.employee_leave_policies;
  v_pol public.leave_policies;
  v_avail numeric(6,2);
  v_stage text;
  v_row public.leave_requests;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'AUTH_REQUIRED'; END IF;
  IF NOT public.is_active_employee() THEN
    IF EXISTS (SELECT 1 FROM public.employees e WHERE e.profile_id = v_uid AND e.status = 'inactive') THEN
      RAISE EXCEPTION 'ACCOUNT_INACTIVE';
    END IF;
    RAISE EXCEPTION 'FORBIDDEN';
  END IF;

  SELECT * INTO v_emp FROM public.employees e WHERE e.profile_id = v_uid LIMIT 1;
  IF v_emp.id IS NULL THEN RAISE EXCEPTION 'FORBIDDEN'; END IF;

  SELECT * INTO v_lt FROM public.leave_types WHERE code = v_type AND is_active = true;
  IF v_lt.id IS NULL THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: Jenis izin tidak valid atau tidak aktif.';
  END IF;

  IF p_start_date IS NULL OR p_end_date IS NULL OR p_start_date < v_today OR p_end_date < p_start_date THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: Rentang tanggal izin tidak valid (mulai minimal hari ini WITA).';
  END IF;
  IF (p_end_date - p_start_date + 1) > v_lt.max_days_per_request THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: Rentang izin melebihi batas maksimal (%) hari.', v_lt.max_days_per_request;
  END IF;
  IF char_length(v_reason) < 5 OR char_length(v_reason) > 500 THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: Alasan izin harus 5-500 karakter.';
  END IF;

  v_working_days := public.count_leave_working_days(p_start_date, p_end_date);
  IF v_working_days <= 0 THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: Rentang izin harus mencakup minimal satu hari kerja Senin-Jumat.';
  END IF;

  IF (v_lt.requires_evidence OR (v_lt.evidence_required_after_days IS NOT NULL AND v_working_days >= v_lt.evidence_required_after_days))
     AND v_path IS NULL THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: Jenis izin ini mewajibkan lampiran bukti.';
  END IF;

  IF v_path IS NOT NULL THEN
    IF v_path NOT LIKE (v_uid::text || '/%') THEN
      RAISE EXCEPTION 'FORBIDDEN: Path bukti bukan milik Anda.';
    END IF;
    IF NOT EXISTS (
      SELECT 1 FROM storage.objects o
      WHERE o.bucket_id = 'leave-evidence' AND o.name = v_path
    ) THEN
      RAISE EXCEPTION 'UPLOAD_INVALID: File bukti izin tidak ditemukan.';
    END IF;
  END IF;

  PERFORM pg_advisory_xact_lock(hashtext('att_leave:' || v_emp.id::text));

  IF v_lt.deducts_balance THEN
    SELECT a.* INTO v_assign
    FROM public.employee_leave_policies a
    WHERE a.employee_id = v_emp.id
      AND a.leave_type_id = v_lt.id
      AND a.effective_from <= p_end_date
      AND (a.effective_to IS NULL OR a.effective_to >= p_start_date)
    ORDER BY a.effective_from ASC
    LIMIT 1;

    IF v_assign.id IS NULL THEN
      RAISE EXCEPTION 'POLICY_NOT_ASSIGNED: Anda belum memiliki kebijakan cuti aktif untuk jenis cuti ini.';
    END IF;

    SELECT * INTO v_pol FROM public.leave_policies WHERE id = v_assign.policy_id;
    IF p_start_date < v_assign.effective_from
       OR (v_assign.effective_to IS NOT NULL AND p_end_date > v_assign.effective_to)
       OR p_start_date < v_pol.effective_from
       OR (v_pol.effective_to IS NOT NULL AND p_end_date > v_pol.effective_to) THEN
      RAISE EXCEPTION 'POLICY_BOUNDARY_CROSSED: Rentang tanggal izin melewati batas berlaku penugasan atau kebijakan.';
    END IF;

    SELECT COALESCE(SUM(public.get_lot_remaining_days(c.id)), 0)
    INTO v_avail
    FROM public.leave_balance_ledger c
    WHERE c.employee_id = v_emp.id
      AND c.leave_type_id = v_lt.id
      AND c.delta_days > 0
      AND c.entry_type <> 'reversal'
      AND c.effective_date <= p_end_date
      AND (c.expires_at IS NULL OR c.expires_at >= p_start_date);

    IF v_avail < v_working_days THEN
      RAISE EXCEPTION 'INSUFFICIENT_LEAVE_BALANCE';
    END IF;
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.leave_requests lr
    WHERE lr.employee_id = v_emp.id
      AND lr.status IN ('pending', 'approved')
      AND lr.start_date <= p_end_date
      AND lr.end_date >= p_start_date
  ) THEN
    RAISE EXCEPTION 'LEAVE_CONFLICT';
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.attendances a
    WHERE a.employee_id = v_emp.id
      AND a.work_date IN (SELECT public.leave_working_dates(p_start_date, p_end_date))
  ) THEN
    RAISE EXCEPTION 'LEAVE_CONFLICT';
  END IF;

  v_stage := CASE WHEN v_emp.manager_id IS NOT NULL THEN 'manager' ELSE 'hr' END;

  INSERT INTO public.leave_requests (
    employee_id, leave_type, leave_type_id, policy_id, employee_leave_policy_id,
    start_date, end_date, reason, evidence_path,
    status, assigned_manager_id, approval_stage
  )
  VALUES (
    v_emp.id, v_lt.code, v_lt.id, v_assign.policy_id, v_assign.id,
    p_start_date, p_end_date, v_reason, v_path,
    'pending', v_emp.manager_id, v_stage
  )
  RETURNING * INTO v_row;

  INSERT INTO public.leave_approval_logs (
    leave_request_id, actor_profile_id, actor_role_label, action, note
  )
  VALUES (
    v_row.id, v_uid, 'employee', 'submitted', NULL
  );

  RETURN v_row;
END;
$$;

CREATE OR REPLACE FUNCTION public.resubmit_leave_request(
  p_leave_id uuid,
  p_leave_type text,
  p_start_date date,
  p_end_date date,
  p_reason text,
  p_evidence_path text DEFAULT NULL
)
RETURNS public.leave_requests
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_emp_id uuid;
  v_existing public.leave_requests;
  v_lt public.leave_types;
  v_type text := lower(trim(COALESCE(p_leave_type, '')));
  v_reason text := trim(COALESCE(p_reason, ''));
  v_path text := NULLIF(trim(COALESCE(p_evidence_path, '')), '');
  v_today date := public.today_wita();
  v_working_days integer;
  v_assign public.employee_leave_policies;
  v_pol public.leave_policies;
  v_policy_id uuid;
  v_assign_id uuid;
  v_avail numeric(6,2);
  v_next_stage text;
  v_row public.leave_requests;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'AUTH_REQUIRED'; END IF;
  IF NOT public.is_active_employee() THEN
    IF EXISTS (SELECT 1 FROM public.employees e WHERE e.profile_id = v_uid AND e.status = 'inactive') THEN
      RAISE EXCEPTION 'ACCOUNT_INACTIVE';
    END IF;
    RAISE EXCEPTION 'FORBIDDEN';
  END IF;

  v_emp_id := public.current_employee_id();
  IF v_emp_id IS NULL THEN RAISE EXCEPTION 'FORBIDDEN'; END IF;

  SELECT * INTO v_existing FROM public.leave_requests lr WHERE lr.id = p_leave_id FOR UPDATE;
  IF v_existing.id IS NULL OR v_existing.employee_id <> v_emp_id THEN
    RAISE EXCEPTION 'FORBIDDEN';
  END IF;
  IF v_existing.status <> 'pending' OR v_existing.approval_stage <> 'returned' THEN
    RAISE EXCEPTION 'INVALID_STATUS';
  END IF;

  SELECT * INTO v_lt FROM public.leave_types WHERE code = v_type AND is_active = true;
  IF v_lt.id IS NULL THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: Jenis izin tidak valid atau tidak aktif.';
  END IF;

  IF p_start_date IS NULL OR p_end_date IS NULL OR p_start_date < v_today OR p_end_date < p_start_date THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: Rentang tanggal izin tidak valid (mulai minimal hari ini WITA).';
  END IF;
  IF (p_end_date - p_start_date + 1) > v_lt.max_days_per_request THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: Rentang izin melebihi batas maksimal (%) hari.', v_lt.max_days_per_request;
  END IF;
  IF char_length(v_reason) < 5 OR char_length(v_reason) > 500 THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: Alasan izin harus 5-500 karakter.';
  END IF;

  v_working_days := public.count_leave_working_days(p_start_date, p_end_date);
  IF v_working_days <= 0 THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: Rentang izin harus mencakup minimal satu hari kerja Senin-Jumat.';
  END IF;

  IF (v_lt.requires_evidence OR (v_lt.evidence_required_after_days IS NOT NULL AND v_working_days >= v_lt.evidence_required_after_days))
     AND v_path IS NULL THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: Jenis izin ini mewajibkan lampiran bukti.';
  END IF;

  IF v_path IS NOT NULL AND v_path IS DISTINCT FROM v_existing.evidence_path THEN
    IF v_path NOT LIKE (v_uid::text || '/%') THEN
      RAISE EXCEPTION 'FORBIDDEN: Path bukti bukan milik Anda.';
    END IF;
    IF NOT EXISTS (
      SELECT 1 FROM storage.objects o
      WHERE o.bucket_id = 'leave-evidence' AND o.name = v_path
    ) THEN
      RAISE EXCEPTION 'UPLOAD_INVALID: File bukti izin tidak ditemukan.';
    END IF;
  END IF;

  PERFORM pg_advisory_xact_lock(hashtext('att_leave:' || v_emp_id::text));

  IF v_lt.deducts_balance THEN
    IF v_existing.leave_type_id = v_lt.id
       AND v_existing.start_date = p_start_date
       AND v_existing.end_date = p_end_date
       AND v_existing.policy_id IS NOT NULL THEN
      v_policy_id := v_existing.policy_id;
      v_assign_id := v_existing.employee_leave_policy_id;
    ELSE
      SELECT a.* INTO v_assign
      FROM public.employee_leave_policies a
      WHERE a.employee_id = v_emp_id
        AND a.leave_type_id = v_lt.id
        AND a.effective_from <= p_end_date
        AND (a.effective_to IS NULL OR a.effective_to >= p_start_date)
      ORDER BY a.effective_from ASC
      LIMIT 1;

      IF v_assign.id IS NULL THEN
        RAISE EXCEPTION 'POLICY_NOT_ASSIGNED: Anda belum memiliki kebijakan cuti aktif untuk tanggal/jenis cuti baru.';
      END IF;

      SELECT * INTO v_pol FROM public.leave_policies WHERE id = v_assign.policy_id;
      IF p_start_date < v_assign.effective_from
         OR (v_assign.effective_to IS NOT NULL AND p_end_date > v_assign.effective_to)
         OR p_start_date < v_pol.effective_from
         OR (v_pol.effective_to IS NOT NULL AND p_end_date > v_pol.effective_to) THEN
        RAISE EXCEPTION 'POLICY_BOUNDARY_CROSSED: Rentang tanggal izin melewati batas berlaku penugasan atau kebijakan.';
      END IF;

      v_policy_id := v_assign.policy_id;
      v_assign_id := v_assign.id;
    END IF;

    SELECT COALESCE(SUM(public.get_lot_remaining_days(c.id)), 0)
    INTO v_avail
    FROM public.leave_balance_ledger c
    WHERE c.employee_id = v_emp_id
      AND c.leave_type_id = v_lt.id
      AND c.delta_days > 0
      AND c.entry_type <> 'reversal'
      AND c.effective_date <= p_end_date
      AND (c.expires_at IS NULL OR c.expires_at >= p_start_date);

    IF v_avail < v_working_days THEN
      RAISE EXCEPTION 'INSUFFICIENT_LEAVE_BALANCE';
    END IF;
  ELSE
    v_policy_id := NULL;
    v_assign_id := NULL;
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.leave_requests lr
    WHERE lr.employee_id = v_emp_id
      AND lr.id <> v_existing.id
      AND lr.status IN ('pending', 'approved')
      AND lr.start_date <= p_end_date
      AND lr.end_date >= p_start_date
  ) THEN
    RAISE EXCEPTION 'LEAVE_CONFLICT';
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.attendances a
    WHERE a.employee_id = v_emp_id
      AND a.work_date IN (SELECT public.leave_working_dates(p_start_date, p_end_date))
  ) THEN
    RAISE EXCEPTION 'LEAVE_CONFLICT';
  END IF;

  v_next_stage := CASE WHEN v_existing.assigned_manager_id IS NOT NULL THEN 'manager' ELSE 'hr' END;

  UPDATE public.leave_requests
  SET
    leave_type = v_lt.code,
    leave_type_id = v_lt.id,
    policy_id = v_policy_id,
    employee_leave_policy_id = v_assign_id,
    start_date = p_start_date,
    end_date = p_end_date,
    reason = v_reason,
    evidence_path = v_path,
    approval_stage = v_next_stage
  WHERE id = p_leave_id
  RETURNING * INTO v_row;

  INSERT INTO public.leave_approval_logs (
    leave_request_id, actor_profile_id, actor_role_label, action, note
  )
  VALUES (
    v_row.id, v_uid, 'employee', 'resubmitted', NULL
  );

  RETURN v_row;
END;
$$;

CREATE OR REPLACE FUNCTION public.review_leave_request(
  p_leave_id uuid,
  p_decision text,
  p_note text DEFAULT NULL
)
RETURNS public.leave_requests
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_decision text := lower(trim(COALESCE(p_decision, '')));
  v_note text := NULLIF(trim(COALESCE(p_note, '')), '');
  v_existing public.leave_requests;
  v_lt public.leave_types;
  v_pol public.leave_policies;
  v_assign public.employee_leave_policies;
  v_row public.leave_requests;
  v_period_finalized boolean := false;
  v_month_start date;
  v_working_days integer := 0;
  v_debit_row public.leave_balance_ledger;
  v_idem text;
  v_hash text;
  v_d date;
  v_need numeric(6,2);
  v_take numeric(6,2);
  v_lot record;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'AUTH_REQUIRED'; END IF;
  IF NOT public.is_admin() THEN RAISE EXCEPTION 'FORBIDDEN'; END IF;
  IF v_decision NOT IN ('approved', 'rejected') THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: Keputusan harus approved atau rejected.';
  END IF;
  IF v_decision = 'rejected' AND (v_note IS NULL OR char_length(v_note) < 3) THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: Alasan penolakan wajib diisi minimal 3 karakter.';
  END IF;

  SELECT * INTO v_existing FROM public.leave_requests lr WHERE lr.id = p_leave_id FOR UPDATE;
  IF v_existing.id IS NULL THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: Pengajuan izin tidak ditemukan.';
  END IF;
  IF v_existing.status <> 'pending' OR v_existing.approval_stage <> 'hr' THEN
    RAISE EXCEPTION 'INVALID_STATUS';
  END IF;

  PERFORM pg_advisory_xact_lock(hashtext('att_leave:' || v_existing.employee_id::text));

  IF v_decision = 'approved' THEN
    FOR v_month_start IN
      SELECT DISTINCT date_trunc('month', d)::date AS m_start
      FROM generate_series(v_existing.start_date, v_existing.end_date, interval '1 day') AS d
      ORDER BY m_start ASC
    LOOP
      PERFORM pg_advisory_xact_lock(hashtext('payroll:' || v_month_start::text));
    END LOOP;

    IF EXISTS (
      SELECT 1 FROM public.leave_requests lr
      WHERE lr.employee_id = v_existing.employee_id
        AND lr.id <> v_existing.id
        AND lr.status = 'approved'
        AND lr.start_date <= v_existing.end_date
        AND lr.end_date >= v_existing.start_date
    ) THEN
      RAISE EXCEPTION 'LEAVE_CONFLICT';
    END IF;

    IF EXISTS (
      SELECT 1 FROM public.attendances a
      WHERE a.employee_id = v_existing.employee_id
        AND a.work_date IN (SELECT public.leave_working_dates(v_existing.start_date, v_existing.end_date))
    ) THEN
      RAISE EXCEPTION 'LEAVE_CONFLICT';
    END IF;

    IF to_regclass('public.payroll_periods') IS NOT NULL THEN
      EXECUTE 'SELECT EXISTS(SELECT 1 FROM public.payroll_periods WHERE status = ''finalized'' AND period_start <= $1 AND period_end >= $2)'
      INTO v_period_finalized
      USING v_existing.end_date, v_existing.start_date;

      IF v_period_finalized THEN
        RAISE EXCEPTION 'PERIOD_FINALIZED';
      END IF;
    END IF;

    SELECT * INTO v_lt FROM public.leave_types WHERE id = v_existing.leave_type_id;
    v_working_days := public.count_leave_working_days(v_existing.start_date, v_existing.end_date);

    IF v_lt.deducts_balance THEN
      IF v_existing.policy_id IS NULL THEN
        RAISE EXCEPTION 'POLICY_SNAPSHOT_REQUIRED: Pengajuan legacy belum memiliki snapshot kebijakan cuti.';
      END IF;

      SELECT * INTO v_pol FROM public.leave_policies WHERE id = v_existing.policy_id;
      IF v_pol.id IS NULL THEN
        RAISE EXCEPTION 'VALIDATION_FAILED: Snapshot kebijakan cuti tidak ditemukan.';
      END IF;

      IF v_existing.start_date < v_pol.effective_from
         OR (v_pol.effective_to IS NOT NULL AND v_existing.end_date > v_pol.effective_to) THEN
        RAISE EXCEPTION 'POLICY_BOUNDARY_CROSSED: Rentang tanggal izin melewati batas berlaku kebijakan.';
      END IF;

      IF v_existing.employee_leave_policy_id IS NOT NULL THEN
        SELECT * INTO v_assign FROM public.employee_leave_policies WHERE id = v_existing.employee_leave_policy_id;
        IF v_assign.id IS NULL
           OR v_existing.start_date < v_assign.effective_from
           OR (v_assign.effective_to IS NOT NULL AND v_existing.end_date > v_assign.effective_to) THEN
          RAISE EXCEPTION 'POLICY_BOUNDARY_CROSSED: Rentang tanggal izin melewati batas berlaku penugasan kebijakan.';
        END IF;
      END IF;

      v_idem := 'deduct:' || v_existing.id::text;
      v_hash := md5(v_existing.id::text || '|' || v_existing.employee_id::text || '|' || v_lt.id::text || '|' || v_working_days::text);

      IF NOT EXISTS (SELECT 1 FROM public.leave_balance_ledger WHERE idempotency_key = v_idem) THEN
        INSERT INTO public.leave_balance_ledger (
          employee_id, leave_type_id, policy_id, leave_request_id, entry_type,
          delta_days, effective_date, idempotency_key, payload_hash, note, created_by
        )
        VALUES (
          v_existing.employee_id, v_lt.id, v_pol.id, v_existing.id, 'approved_deduction',
          -v_working_days, v_existing.start_date, v_idem, v_hash,
          'Potongan cuti disetujui HR (' || v_working_days::text || ' hari kerja)', v_uid
        )
        RETURNING * INTO v_debit_row;

        -- Date-aware FEFO allocation across canonical working dates
        FOR v_d IN
          SELECT d FROM public.leave_working_dates(v_existing.start_date, v_existing.end_date) AS d
        LOOP
          v_need := 1.00;
          FOR v_lot IN
            SELECT c.id, public.get_lot_remaining_days(c.id) AS rem
            FROM public.leave_balance_ledger c
            WHERE c.employee_id = v_existing.employee_id
              AND c.leave_type_id = v_lt.id
              AND c.delta_days > 0
              AND c.entry_type <> 'reversal'
              AND c.effective_date <= v_d
              AND (c.expires_at IS NULL OR c.expires_at >= v_d)
            ORDER BY c.expires_at ASC NULLS LAST, c.effective_date ASC, c.created_at ASC, c.id ASC
          LOOP
            EXIT WHEN v_need <= 0;
            IF v_lot.rem > 0 THEN
              v_take := LEAST(v_need, v_lot.rem);
              INSERT INTO public.leave_balance_allocations (
                employee_id, leave_type_id, debit_ledger_id, credit_ledger_id, allocation_effective_date, allocated_days
              )
              VALUES (
                v_existing.employee_id, v_lt.id, v_debit_row.id, v_lot.id, v_d, v_take
              );
              v_need := v_need - v_take;
            END IF;
          END LOOP;

          IF v_need > 0 THEN
            RAISE EXCEPTION 'INSUFFICIENT_LEAVE_BALANCE';
          END IF;
        END LOOP;
      END IF;
    END IF;
  END IF;

  UPDATE public.leave_requests
  SET
    status = v_decision,
    approval_stage = 'completed',
    reviewed_by = v_uid,
    reviewed_at = now(),
    review_note = v_note,
    deducted_working_days = CASE WHEN v_decision = 'approved' AND v_lt.deducts_balance THEN v_working_days ELSE NULL END
  WHERE id = p_leave_id
  RETURNING * INTO v_row;

  INSERT INTO public.leave_approval_logs (
    leave_request_id, actor_profile_id, actor_role_label, action, note
  )
  VALUES (
    v_row.id, v_uid, 'hr', v_decision, v_note
  );

  RETURN v_row;
END;
$$;

-- ============================================================
-- 9. FUNCTION EXECUTION GRANTS
-- ============================================================

REVOKE ALL ON FUNCTION
  public.admin_upsert_leave_type(uuid, text, text, text, boolean, boolean, boolean, integer, integer, boolean),
  public.admin_upsert_leave_policy(uuid, text, uuid, text, date, date, numeric, text, integer, boolean, text, boolean, numeric, integer, boolean, boolean, jsonb),
  public.admin_assign_employee_leave_policy(uuid, uuid, date, date),
  public.admin_attach_leave_policy_snapshot(uuid, uuid),
  public.admin_adjust_leave_balance(uuid, uuid, text, numeric, date, text, date, text),
  public.admin_reverse_leave_deduction(uuid, numeric, text, text),
  public.admin_run_leave_accrual(date, uuid),
  public.admin_run_leave_carry_forward(integer, integer, uuid),
  public.admin_expire_leave_balances(date),
  public.get_my_leave_balances(date),
  public.get_employee_leave_ledger(uuid, uuid)
FROM PUBLIC, anon;

GRANT EXECUTE ON FUNCTION
  public.admin_upsert_leave_type(uuid, text, text, text, boolean, boolean, boolean, integer, integer, boolean),
  public.admin_upsert_leave_policy(uuid, text, uuid, text, date, date, numeric, text, integer, boolean, text, boolean, numeric, integer, boolean, boolean, jsonb),
  public.admin_assign_employee_leave_policy(uuid, uuid, date, date),
  public.admin_attach_leave_policy_snapshot(uuid, uuid),
  public.admin_adjust_leave_balance(uuid, uuid, text, numeric, date, text, date, text),
  public.admin_reverse_leave_deduction(uuid, numeric, text, text),
  public.admin_run_leave_accrual(date, uuid),
  public.admin_run_leave_carry_forward(integer, integer, uuid),
  public.admin_expire_leave_balances(date),
  public.get_my_leave_balances(date),
  public.get_employee_leave_ledger(uuid, uuid)
TO authenticated;
