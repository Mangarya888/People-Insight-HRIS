-- PeopleInsight HRIS 2.0 — Migration 0020 (Completes Approved DEF-G9.3-08 & DEF-G9.3-09)
-- Additive only:
--   1. Revoke EXECUTE on public.is_current_user_super_admin() from anon (strictly authenticated only).
--   2. Automatically seed default PI-HQ membership ONLY when a profile has role = 'admin'
--      (never for role = 'employee', preventing cross-company membership leakage on Company B users),
--      using ON CONFLICT DO NOTHING so explicit membership revocations are never undone.

BEGIN;

REVOKE ALL ON FUNCTION public.is_current_user_super_admin() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.is_current_user_super_admin() TO authenticated;

CREATE OR REPLACE FUNCTION public.sync_legacy_admin_company_membership()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_default_co uuid := '00000000-0000-4000-8000-000000000010'::uuid;
  v_has_any_membership boolean;
BEGIN
  IF NEW.role <> 'admin' THEN
    RETURN NEW;
  END IF;

  IF EXISTS (SELECT 1 FROM public.companies c WHERE c.id = v_default_co AND c.is_active = true) THEN
    -- Only seed default PI-HQ membership when this admin has no managed memberships yet
    SELECT EXISTS (
      SELECT 1 FROM public.user_company_memberships ucm WHERE ucm.profile_id = NEW.id
    ) INTO v_has_any_membership;

    IF NOT v_has_any_membership THEN
      INSERT INTO public.user_company_memberships (
        profile_id, company_id, membership_role, is_default, is_active
      )
      VALUES (
        NEW.id, v_default_co, 'company_admin', true, true
      )
      ON CONFLICT (profile_id, company_id) DO NOTHING;

      UPDATE public.profiles
      SET active_company_id = v_default_co
      WHERE id = NEW.id
        AND active_company_id IS NULL;
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.sync_legacy_admin_company_membership() FROM PUBLIC, authenticated, anon;

DROP TRIGGER IF EXISTS trg_profiles_sync_legacy_admin_membership ON public.profiles;
CREATE TRIGGER trg_profiles_sync_legacy_admin_membership
  AFTER INSERT OR UPDATE OF role ON public.profiles
  FOR EACH ROW
  WHEN (NEW.role = 'admin')
  EXECUTE FUNCTION public.sync_legacy_admin_company_membership();

COMMIT;
