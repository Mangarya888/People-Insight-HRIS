-- PeopleInsight — Migration 0002: Gate G2 Employee Self-Service & Document Management
-- Tables: employee_documents
-- Private Storage Bucket: employee-documents (JPG/PNG/PDF <= 1 MB)
-- RPCs: update_my_profile, register_document, review_document, get_my_summary

-- 1. Table: employee_documents
CREATE TABLE public.employee_documents (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  employee_id uuid NOT NULL REFERENCES public.employees(id) ON DELETE RESTRICT,
  document_type text NOT NULL CHECK (document_type IN ('ktp_sample', 'cv', 'diploma', 'npwp_sample')),
  version integer NOT NULL CHECK (version >= 1),
  storage_path text NOT NULL UNIQUE,
  mime_type text NOT NULL CHECK (mime_type IN ('image/jpeg', 'image/png', 'application/pdf')),
  size_bytes integer NOT NULL CHECK (size_bytes > 0 AND size_bytes <= 1048576),
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'verified', 'rejected')),
  reviewed_by uuid REFERENCES public.profiles(id) ON DELETE RESTRICT,
  reviewed_at timestamptz,
  review_note text,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT employee_documents_unique_version UNIQUE (employee_id, document_type, version)
);

CREATE INDEX idx_employee_documents_emp_type
  ON public.employee_documents(employee_id, document_type, version DESC);
CREATE INDEX idx_employee_documents_status
  ON public.employee_documents(status);

-- 2. Privileges & RLS on employee_documents
REVOKE ALL ON TABLE public.employee_documents FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.employee_documents TO authenticated;

ALTER TABLE public.employee_documents ENABLE ROW LEVEL SECURITY;

CREATE POLICY employee_documents_select_own_or_admin ON public.employee_documents
  FOR SELECT TO authenticated
  USING (
    public.is_admin()
    OR (
      public.is_active_employee()
      AND employee_id = public.current_employee_id()
    )
  );

-- 3. Private Storage Bucket: employee-documents
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'employee-documents',
  'employee-documents',
  false,
  1048576,
  ARRAY['image/jpeg', 'image/png', 'application/pdf']
)
ON CONFLICT (id) DO UPDATE
SET
  public = false,
  file_size_limit = 1048576,
  allowed_mime_types = ARRAY['image/jpeg', 'image/png', 'application/pdf'];

-- Storage policies for employee-documents
CREATE POLICY employee_documents_storage_insert ON storage.objects
  FOR INSERT TO authenticated
  WITH CHECK (
    bucket_id = 'employee-documents'
    AND public.is_active_employee()
    AND (storage.foldername(name))[1] = auth.uid()::text
  );

CREATE POLICY employee_documents_storage_select ON storage.objects
  FOR SELECT TO authenticated
  USING (
    bucket_id = 'employee-documents'
    AND (
      public.is_admin()
      OR (
        public.is_active_employee()
        AND (storage.foldername(name))[1] = auth.uid()::text
      )
    )
  );

-- Allow orphan cleanup by owner only if not yet referenced in DB
CREATE POLICY employee_documents_storage_delete_orphan ON storage.objects
  FOR DELETE TO authenticated
  USING (
    bucket_id = 'employee-documents'
    AND public.is_active_employee()
    AND (storage.foldername(name))[1] = auth.uid()::text
    AND NOT EXISTS (
      SELECT 1
      FROM public.employee_documents ed
      WHERE ed.storage_path = name
    )
  );

-- 4. RPC: update_my_profile (whitelisted personal columns only)
CREATE OR REPLACE FUNCTION public.update_my_profile(
  p_full_name text,
  p_phone text DEFAULT NULL,
  p_address text DEFAULT NULL,
  p_birth_date date DEFAULT NULL,
  p_emergency_contact text DEFAULT NULL,
  p_nik_demo text DEFAULT NULL
)
RETURNS public.employees
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_emp_id uuid;
  v_name text := trim(COALESCE(p_full_name, ''));
  v_phone text := NULLIF(trim(COALESCE(p_phone, '')), '');
  v_address text := NULLIF(trim(COALESCE(p_address, '')), '');
  v_emergency text := NULLIF(trim(COALESCE(p_emergency_contact, '')), '');
  v_nik text := NULLIF(trim(COALESCE(p_nik_demo, '')), '');
  v_row public.employees;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'AUTH_REQUIRED';
  END IF;
  IF NOT public.is_active_employee() THEN
    IF EXISTS (SELECT 1 FROM public.employees e WHERE e.profile_id = v_uid AND e.status = 'inactive') THEN
      RAISE EXCEPTION 'ACCOUNT_INACTIVE';
    END IF;
    RAISE EXCEPTION 'FORBIDDEN';
  END IF;

  v_emp_id := public.current_employee_id();
  IF v_emp_id IS NULL THEN
    RAISE EXCEPTION 'FORBIDDEN';
  END IF;

  IF char_length(v_name) < 2 OR char_length(v_name) > 100 THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: Nama lengkap harus 2-100 karakter.';
  END IF;

  IF v_phone IS NOT NULL AND v_phone !~ '^[0-9+\-\s()]{8,20}$' THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: Format nomor telepon tidak valid (8-20 karakter angka).';
  END IF;

  IF v_address IS NOT NULL AND char_length(v_address) > 300 THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: Alamat maksimal 300 karakter.';
  END IF;

  IF p_birth_date IS NOT NULL AND p_birth_date > public.today_wita() THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: Tanggal lahir tidak boleh di masa depan.';
  END IF;

  IF v_emergency IS NOT NULL AND char_length(v_emergency) > 150 THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: Kontak darurat maksimal 150 karakter.';
  END IF;

  IF v_nik IS NOT NULL AND v_nik !~ '^[0-9]{16}$' THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: NIK demo harus tepat 16 digit angka sintetis atau dikosongkan.';
  END IF;

  UPDATE public.employees
  SET
    full_name = v_name,
    phone = v_phone,
    address = v_address,
    birth_date = p_birth_date,
    emergency_contact = v_emergency,
    nik_demo = v_nik
  WHERE id = v_emp_id
  RETURNING * INTO v_row;

  RETURN v_row;
END;
$$;

-- 5. RPC: register_document (append-only versioning per employee + document_type)
CREATE OR REPLACE FUNCTION public.register_document(
  p_document_type text,
  p_storage_path text,
  p_mime_type text,
  p_size_bytes integer
)
RETURNS public.employee_documents
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_emp_id uuid;
  v_type text := lower(trim(COALESCE(p_document_type, '')));
  v_path text := trim(COALESCE(p_storage_path, ''));
  v_mime text := lower(trim(COALESCE(p_mime_type, '')));
  v_next_ver integer;
  v_row public.employee_documents;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'AUTH_REQUIRED';
  END IF;
  IF NOT public.is_active_employee() THEN
    IF EXISTS (SELECT 1 FROM public.employees e WHERE e.profile_id = v_uid AND e.status = 'inactive') THEN
      RAISE EXCEPTION 'ACCOUNT_INACTIVE';
    END IF;
    RAISE EXCEPTION 'FORBIDDEN';
  END IF;

  v_emp_id := public.current_employee_id();
  IF v_emp_id IS NULL THEN
    RAISE EXCEPTION 'FORBIDDEN';
  END IF;

  IF v_type NOT IN ('ktp_sample', 'cv', 'diploma', 'npwp_sample') THEN
    RAISE EXCEPTION 'UPLOAD_INVALID: Jenis dokumen tidak valid.';
  END IF;

  IF v_mime NOT IN ('image/jpeg', 'image/png', 'application/pdf') THEN
    RAISE EXCEPTION 'UPLOAD_INVALID: Tipe file harus JPG, PNG, atau PDF.';
  END IF;

  IF p_size_bytes IS NULL OR p_size_bytes <= 0 OR p_size_bytes > 1048576 THEN
    RAISE EXCEPTION 'UPLOAD_INVALID: Ukuran file maksimal 1 MB.';
  END IF;

  IF v_path NOT LIKE (v_uid::text || '/%') THEN
    RAISE EXCEPTION 'FORBIDDEN: Path file tidak sesuai dengan akun Anda.';
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM storage.objects o
    WHERE o.bucket_id = 'employee-documents'
      AND o.name = v_path
  ) THEN
    RAISE EXCEPTION 'UPLOAD_INVALID: File belum ditemukan di penyimpanan privat.';
  END IF;

  PERFORM pg_advisory_xact_lock(hashtext('doc:' || v_emp_id::text || ':' || v_type));

  SELECT COALESCE(MAX(ed.version), 0) + 1
  INTO v_next_ver
  FROM public.employee_documents ed
  WHERE ed.employee_id = v_emp_id
    AND ed.document_type = v_type;

  INSERT INTO public.employee_documents (
    employee_id,
    document_type,
    version,
    storage_path,
    mime_type,
    size_bytes,
    status
  )
  VALUES (
    v_emp_id,
    v_type,
    v_next_ver,
    v_path,
    v_mime,
    p_size_bytes,
    'pending'
  )
  RETURNING * INTO v_row;

  RETURN v_row;
EXCEPTION
  WHEN unique_violation THEN
    RAISE EXCEPTION 'UPLOAD_INVALID: File sudah pernah didaftarkan.';
END;
$$;

-- 6. RPC: review_document (admin verifies or rejects pending document)
CREATE OR REPLACE FUNCTION public.review_document(
  p_document_id uuid,
  p_decision text,
  p_note text DEFAULT NULL
)
RETURNS public.employee_documents
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_decision text := lower(trim(COALESCE(p_decision, '')));
  v_note text := NULLIF(trim(COALESCE(p_note, '')), '');
  v_existing public.employee_documents;
  v_row public.employee_documents;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'AUTH_REQUIRED';
  END IF;
  IF NOT public.is_admin() THEN
    RAISE EXCEPTION 'FORBIDDEN';
  END IF;
  IF v_decision NOT IN ('verified', 'rejected') THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: Keputusan harus verified atau rejected.';
  END IF;
  IF v_decision = 'rejected' AND (v_note IS NULL OR char_length(v_note) < 3) THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: Alasan penolakan wajib diisi minimal 3 karakter.';
  END IF;

  SELECT * INTO v_existing
  FROM public.employee_documents ed
  WHERE ed.id = p_document_id
  FOR UPDATE;

  IF v_existing.id IS NULL THEN
    RAISE EXCEPTION 'VALIDATION_FAILED: Dokumen tidak ditemukan.';
  END IF;

  IF v_existing.status <> 'pending' THEN
    RAISE EXCEPTION 'INVALID_STATUS: Dokumen ini sudah ditinjau sebelumnya.';
  END IF;

  UPDATE public.employee_documents
  SET
    status = v_decision,
    reviewed_by = v_uid,
    reviewed_at = now(),
    review_note = v_note
  WHERE id = p_document_id
  RETURNING * INTO v_row;

  RETURN v_row;
END;
$$;

-- 7. RPC: get_my_summary (own-only profile completeness & required docs summary)
CREATE OR REPLACE FUNCTION public.get_my_summary()
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_emp public.employees;
  v_profile_count integer := 0;
  v_required_verified integer := 0;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'AUTH_REQUIRED';
  END IF;
  IF NOT public.is_active_employee() THEN
    RAISE EXCEPTION 'ACCOUNT_INACTIVE';
  END IF;

  SELECT * INTO v_emp
  FROM public.employees e
  WHERE e.profile_id = v_uid
  LIMIT 1;

  IF v_emp.id IS NULL THEN
    RAISE EXCEPTION 'FORBIDDEN';
  END IF;

  v_profile_count :=
    (CASE WHEN char_length(trim(COALESCE(v_emp.full_name, ''))) >= 2 THEN 1 ELSE 0 END) +
    (CASE WHEN NULLIF(trim(COALESCE(v_emp.phone, '')), '') IS NOT NULL THEN 1 ELSE 0 END) +
    (CASE WHEN NULLIF(trim(COALESCE(v_emp.address, '')), '') IS NOT NULL THEN 1 ELSE 0 END) +
    (CASE WHEN v_emp.birth_date IS NOT NULL THEN 1 ELSE 0 END) +
    (CASE WHEN NULLIF(trim(COALESCE(v_emp.emergency_contact, '')), '') IS NOT NULL THEN 1 ELSE 0 END) +
    (CASE WHEN v_emp.nik_demo ~ '^[0-9]{16}$' THEN 1 ELSE 0 END);

  -- Required docs for demo: ktp_sample and cv (latest version per type)
  SELECT count(*)
  INTO v_required_verified
  FROM (
    SELECT DISTINCT ON (ed.document_type) ed.document_type, ed.status
    FROM public.employee_documents ed
    WHERE ed.employee_id = v_emp.id
      AND ed.document_type IN ('ktp_sample', 'cv')
    ORDER BY ed.document_type, ed.version DESC
  ) latest
  WHERE latest.status = 'verified';

  RETURN jsonb_build_object(
    'employee_id', v_emp.id,
    'profile_completed', v_profile_count,
    'profile_total', 6,
    'required_docs_verified', v_required_verified,
    'required_docs_total', 2
  );
END;
$$;

-- Restrict RPC execute grants
REVOKE ALL ON FUNCTION public.update_my_profile(text, text, text, date, text, text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.register_document(text, text, text, integer) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.review_document(uuid, text, text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.get_my_summary() FROM PUBLIC, anon;

GRANT EXECUTE ON FUNCTION public.update_my_profile(text, text, text, date, text, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.register_document(text, text, text, integer) TO authenticated;
GRANT EXECUTE ON FUNCTION public.review_document(uuid, text, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.get_my_summary() TO authenticated;
