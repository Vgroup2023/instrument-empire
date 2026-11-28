-- Row-level security. Every company table gets one policy that only lets a statement see and write rows of the organization
-- (and, for team tables, the teams) it was run for. The application sets those per statement (src/db/tenantClient.ts).
-- The policies apply to the "app_runtime" role, which cannot bypass row-level security. The app keeps connecting as it
-- does today (a role that bypasses it) until DATABASE_URL is switched to a login that is a member of app_runtime, so
-- nothing changes when this migration runs.

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'app_runtime') THEN CREATE ROLE app_runtime NOLOGIN NOBYPASSRLS; END IF;
END $$;--> statement-breakpoint
GRANT USAGE ON SCHEMA public TO app_runtime;--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO app_runtime;--> statement-breakpoint
-- The audit trail can be read and added to, never changed or emptied.
REVOKE UPDATE, DELETE, TRUNCATE ON "audit_logs" FROM app_runtime;--> statement-breakpoint
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO app_runtime;--> statement-breakpoint
GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA public TO app_runtime;--> statement-breakpoint
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO app_runtime;--> statement-breakpoint
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT EXECUTE ON FUNCTIONS TO app_runtime;--> statement-breakpoint

-- What this statement was run for. Empty means nobody, so nothing matches.
CREATE FUNCTION "app_org_id"() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT nullif(current_setting('app.org_id', true), '')::uuid $$;--> statement-breakpoint
CREATE FUNCTION "app_team_ids"() RETURNS uuid[] LANGUAGE sql STABLE AS $$ SELECT coalesce(string_to_array(nullif(current_setting('app.team_ids', true), ''), ',')::uuid[], '{}'::uuid[]) $$;--> statement-breakpoint
CREATE FUNCTION "app_org_role"() RETURNS text LANGUAGE sql STABLE AS $$ SELECT coalesce(current_setting('app.org_role', true), '') $$;--> statement-breakpoint
GRANT EXECUTE ON FUNCTION "app_org_id"(), "app_team_ids"(), "app_org_role"() TO app_runtime;--> statement-breakpoint

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY[
    'accounts',
    'agent_findings',
    'agent_runs',
    'audit_log',
    'bank_transactions',
    'bill_lines',
    'bill_payments',
    'bills',
    'bookkeeping_rules',
    'crm_activities',
    'crm_alerts',
    'crm_contacts',
    'crm_deals',
    'crm_drafts',
    'crm_reports',
    'crm_targets',
    'customers',
    'documents',
    'estimate_lines',
    'estimates',
    'expense_lines',
    'expenses',
    'files',
    'invoice_lines',
    'invoice_payments',
    'invoices',
    'journal_entries',
    'journal_lines',
    'material_prices',
    'order_events',
    'order_lines',
    'orders',
    'pay_run_items',
    'pay_runs',
    'payment_links',
    'payroll_employees',
    'payroll_profiles',
    'payroll_settings',
    'prior_jobs',
    'products',
    'quote_settings',
    'recurring_templates',
    'restricted_parties',
    'rfq_files',
    'rfq_parts',
    'rfqs',
    'routing_rules',
    'service_messages',
    'shifts',
    'shipment_documents',
    'shipment_events',
    'shipment_lines',
    'shipments',
    'tax_returns',
    'team_tasks',
    'time_entries',
    'time_off_requests',
    'transfers',
    'vendors',
    'warehouse_receipts',
    'workforce_settings'
  ] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    -- Own organization only; and rows that belong to a team only to members of that team, owners, and background jobs.
    EXECUTE format($p$CREATE POLICY tenant_isolation ON %I FOR ALL TO app_runtime
      USING (organization_id = (SELECT app_org_id()) AND (team_id IS NULL OR (SELECT app_org_role()) IN ('org_owner','system') OR team_id = ANY (app_team_ids())))
      WITH CHECK (organization_id = (SELECT app_org_id()) AND (team_id IS NULL OR (SELECT app_org_role()) IN ('org_owner','system') OR team_id = ANY (app_team_ids())))$p$, t);
  END LOOP;
END $$;--> statement-breakpoint

-- Sign-in tables and shared reference data have no organization; the application reads them as it always has.
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['app_users','app_user_tokens','hts_codes','reference_syncs','screening_entries'] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('CREATE POLICY app_all ON %I FOR ALL TO app_runtime USING (true) WITH CHECK (true)', t);
  END LOOP;
END $$;--> statement-breakpoint

-- Tenancy tables: an organization sees only its own rows. "lookup" is the system scope used to find out who someone is and
-- which organizations they belong to, before any organization is chosen.
CREATE POLICY org_scope ON "organizations" FOR ALL TO app_runtime
  USING ("id" = (SELECT app_org_id()) OR (SELECT app_org_role()) = 'lookup')
  WITH CHECK ("id" = (SELECT app_org_id()) OR (SELECT app_org_role()) IN ('lookup','system'));--> statement-breakpoint
CREATE POLICY org_scope ON "teams" FOR ALL TO app_runtime
  USING ("organization_id" = (SELECT app_org_id()) OR (SELECT app_org_role()) = 'lookup')
  WITH CHECK ("organization_id" = (SELECT app_org_id()) OR (SELECT app_org_role()) IN ('lookup','system'));--> statement-breakpoint
CREATE POLICY org_scope ON "organization_memberships" FOR ALL TO app_runtime
  USING ("organization_id" = (SELECT app_org_id()) OR (SELECT app_org_role()) = 'lookup')
  WITH CHECK ("organization_id" = (SELECT app_org_id()) OR (SELECT app_org_role()) IN ('lookup','system'));--> statement-breakpoint
CREATE POLICY org_scope ON "team_memberships" FOR ALL TO app_runtime
  USING ("organization_id" = (SELECT app_org_id()) OR (SELECT app_org_role()) = 'lookup')
  WITH CHECK ("organization_id" = (SELECT app_org_id()) OR (SELECT app_org_role()) IN ('lookup','system'));--> statement-breakpoint
CREATE POLICY org_read ON "audit_logs" FOR SELECT TO app_runtime USING ("organization_id" = (SELECT app_org_id()));--> statement-breakpoint
CREATE POLICY org_add ON "audit_logs" FOR INSERT TO app_runtime WITH CHECK ("organization_id" = (SELECT app_org_id()) OR (SELECT app_org_role()) IN ('lookup','system'));
