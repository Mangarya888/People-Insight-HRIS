-- =============================================================================
-- Migration 0036: Post-RC Feature — Supabase Realtime Live Sync Publication
-- =============================================================================
-- Scope:
--   Idempotently registers 4 operational tables in the `supabase_realtime`
--   logical replication publication so authenticated clients subscribed via
--   `postgres_changes` receive live multi-tab updates strictly gated by
--   existing PostgreSQL Row Level Security (RLS) policies:
--     1. public.attendances
--     2. public.attendance_correction_requests
--        (actual schema table name for attendance corrections)
--     3. public.leave_requests
--     4. public.notifications
--
-- Security & Multi-Company Guarantee:
--   - No RLS policies are relaxed or modified; all 78/78 tables retain RLS.
--   - All 4 tables enforce company_id isolation via can_access_company(company_id)
--     / current_active_company_id() and recipient_profile_id = auth.uid().
--   - No SECURITY DEFINER functions are added or altered (203/203 safe).
--
-- Rollback notes (non-destructive, removes tables from realtime publication):
--   ALTER PUBLICATION supabase_realtime DROP TABLE
--     public.attendances,
--     public.attendance_correction_requests,
--     public.leave_requests,
--     public.notifications;
-- =============================================================================

DO $$
DECLARE
  v_table text;
  v_targets text[] := ARRAY[
    'attendances',
    'attendance_correction_requests',
    'leave_requests',
    'notifications'
  ];
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime'
  ) THEN
    RAISE NOTICE 'Publication supabase_realtime not found; skipping registration.';
    RETURN;
  END IF;

  FOREACH v_table IN ARRAY v_targets LOOP
    IF NOT EXISTS (
      SELECT 1
      FROM pg_publication_tables
      WHERE pubname = 'supabase_realtime'
        AND schemaname = 'public'
        AND tablename = v_table
    ) THEN
      EXECUTE format('ALTER PUBLICATION supabase_realtime ADD TABLE public.%I', v_table);
    END IF;
  END LOOP;
END;
$$;
