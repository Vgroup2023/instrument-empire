-- The database's own helper functions (who is asking, which organization, which teams, the append-only guards) should
-- not depend on whichever schema search path the caller happens to have: a caller who could put their own objects
-- earlier on the path could make these resolve to something else. Pin them to the public schema.
DO $$
DECLARE r record;
BEGIN
  FOR r IN
    SELECT p.oid::regprocedure AS sig
    FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public'
      AND p.proname IN ('audit_logs_immutable', 'default_org_id', 'default_team_id', 'app_org_id', 'app_team_ids', 'app_org_role', 'append_only_guard')
  LOOP
    EXECUTE format('ALTER FUNCTION %s SET search_path = public, pg_temp', r.sig);
  END LOOP;
END $$;
