-- Integrity for more than one organization.
--  1. Numbers and keys that were unique across the whole database become unique per organization, so a second company can
--     have its own order number 1001, its own staff codes and its own settings row.
--  2. Every company row must point at a real organization, and at a team of that same organization.
--  3. A row that points at another company table (an invoice line at its invoice, a deal at its contact...) must point at a
--     row of the same organization. Foreign keys are checked by the database itself, below row-level security, so without
--     this a person in one organization could attach a row to another organization's record by knowing its id.

-- ---- 1. per-organization unique keys -------------------------------------------------------------------------------
ALTER TABLE "agent_findings" DROP CONSTRAINT "agent_findings_dedupe_key_unique";--> statement-breakpoint
ALTER TABLE "orders" DROP CONSTRAINT "orders_order_number_unique";--> statement-breakpoint
DROP INDEX "ux_crm_activities_external";--> statement-breakpoint
DROP INDEX "ux_crm_alerts_dedupe";--> statement-breakpoint
DROP INDEX "ux_crm_reports_period";--> statement-breakpoint
DROP INDEX "ux_crm_targets_period_owner";--> statement-breakpoint
DROP INDEX "ux_payroll_employees_staff_code";--> statement-breakpoint
DROP INDEX "ux_team_tasks_source";--> statement-breakpoint
DROP INDEX "ux_accounts_acct_num";--> statement-breakpoint
DROP INDEX "ux_bills_doc_number";--> statement-breakpoint
DROP INDEX "ux_estimates_doc_number";--> statement-breakpoint
DROP INDEX "ux_expenses_doc_number";--> statement-breakpoint
DROP INDEX "ux_invoices_doc_number";--> statement-breakpoint
DROP INDEX "ux_material_prices_material_vendor";--> statement-breakpoint
DROP INDEX "ux_routing_rules_operation";--> statement-breakpoint
DROP INDEX "ux_shipments_reference";--> statement-breakpoint
DROP INDEX "ux_rfqs_rfq_number";--> statement-breakpoint
CREATE UNIQUE INDEX "agent_findings_dedupe_key_unique" ON "agent_findings" USING btree ("organization_id","dedupe_key");--> statement-breakpoint
CREATE UNIQUE INDEX "orders_order_number_unique" ON "orders" USING btree ("organization_id","order_number");--> statement-breakpoint
CREATE UNIQUE INDEX "ux_crm_activities_external" ON "crm_activities" USING btree ("organization_id","external_id") WHERE external_id is not null;--> statement-breakpoint
CREATE UNIQUE INDEX "ux_crm_alerts_dedupe" ON "crm_alerts" USING btree ("organization_id","dedupe_key");--> statement-breakpoint
CREATE UNIQUE INDEX "ux_crm_reports_period" ON "crm_reports" USING btree ("organization_id","kind","period");--> statement-breakpoint
CREATE UNIQUE INDEX "ux_crm_targets_period_owner" ON "crm_targets" USING btree ("organization_id","period","owner");--> statement-breakpoint
CREATE UNIQUE INDEX "ux_payroll_employees_staff_code" ON "payroll_employees" USING btree ("organization_id","staff_code");--> statement-breakpoint
CREATE UNIQUE INDEX "ux_team_tasks_source" ON "team_tasks" USING btree ("organization_id","source") WHERE "team_tasks"."source" is not null;--> statement-breakpoint
CREATE UNIQUE INDEX "ux_accounts_acct_num" ON "accounts" USING btree ("organization_id", lower("acct_num")) WHERE ("acct_num" IS NOT NULL AND "acct_num" <> '');--> statement-breakpoint
CREATE UNIQUE INDEX "ux_bills_doc_number" ON "bills" USING btree ("organization_id","doc_number") WHERE "doc_number" IS NOT NULL;--> statement-breakpoint
CREATE UNIQUE INDEX "ux_estimates_doc_number" ON "estimates" USING btree ("organization_id","doc_number") WHERE "doc_number" IS NOT NULL;--> statement-breakpoint
CREATE UNIQUE INDEX "ux_expenses_doc_number" ON "expenses" USING btree ("organization_id","doc_number") WHERE "doc_number" IS NOT NULL;--> statement-breakpoint
CREATE UNIQUE INDEX "ux_invoices_doc_number" ON "invoices" USING btree ("organization_id","doc_number") WHERE "doc_number" IS NOT NULL;--> statement-breakpoint
CREATE UNIQUE INDEX "ux_material_prices_material_vendor" ON "material_prices" USING btree ("organization_id", lower("material"), lower("vendor"));--> statement-breakpoint
CREATE UNIQUE INDEX "ux_routing_rules_operation" ON "routing_rules" USING btree ("organization_id", lower("operation"));--> statement-breakpoint
CREATE UNIQUE INDEX "ux_shipments_reference" ON "shipments" USING btree ("organization_id", lower("reference"));--> statement-breakpoint
CREATE UNIQUE INDEX "ux_rfqs_rfq_number" ON "rfqs" USING btree ("organization_id","rfq_number");--> statement-breakpoint
-- The three settings tables hold one row each; now one row per organization.
DO $$
DECLARE t text; c text;
BEGIN
  FOREACH t IN ARRAY ARRAY['payroll_settings','quote_settings','workforce_settings'] LOOP
    SELECT conname INTO c FROM pg_constraint WHERE conrelid = format('public.%I', t)::regclass AND contype = 'p';
    EXECUTE format('ALTER TABLE %I DROP CONSTRAINT %I', t, c);
    EXECUTE format('ALTER TABLE %I ADD CONSTRAINT %I PRIMARY KEY (organization_id, id)', t, t || '_organization_id_id_pk');
  END LOOP;
END $$;--> statement-breakpoint

-- ---- 2. every company row belongs to a real organization and to a team of that organization ----------------------------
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
    EXECUTE format('ALTER TABLE %I ADD CONSTRAINT %I FOREIGN KEY (organization_id) REFERENCES organizations(id) ON DELETE RESTRICT', t, t || '_organization_fk');
    EXECUTE format('ALTER TABLE %I ADD CONSTRAINT %I FOREIGN KEY (organization_id, team_id) REFERENCES teams(organization_id, id) ON DELETE RESTRICT', t, t || '_team_org_fk');
  END LOOP;
END $$;--> statement-breakpoint

-- ---- 3. a row that points at another company row must point at one of the same organization ---------------------------
-- For each existing foreign key between two company tables, add the same relationship including organization_id. The
-- parent gets a unique (organization_id, id) to point at. Delete rules are kept; "set null" only clears the pointer column
-- (PostgreSQL 15 and later), never the organization.
DO $$
DECLARE
  r record;
  child_cols text;
  parent_cols text;
  action text;
  tenant text[] := ARRAY[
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
  ];
BEGIN
  FOR r IN
    SELECT c.conname, c.conrelid::regclass::text AS child, c.confrelid::regclass::text AS parent, c.confdeltype AS del,
           (SELECT string_agg(quote_ident(a.attname), ', ' ORDER BY k.ord) FROM unnest(c.conkey) WITH ORDINALITY k(attnum, ord) JOIN pg_attribute a ON a.attrelid = c.conrelid AND a.attnum = k.attnum) AS child_cols,
           (SELECT string_agg(quote_ident(a.attname), ', ' ORDER BY k.ord) FROM unnest(c.confkey) WITH ORDINALITY k(attnum, ord) JOIN pg_attribute a ON a.attrelid = c.confrelid AND a.attnum = k.attnum) AS parent_cols,
           c.conkey, c.confkey
    FROM pg_constraint c
    WHERE c.contype = 'f' AND c.connamespace = 'public'::regnamespace
      AND c.conrelid::regclass::text = ANY (tenant) AND c.confrelid::regclass::text = ANY (tenant)
      AND c.conname NOT LIKE '%organization_fk' AND c.conname NOT LIKE '%team_org_fk'
  LOOP
    -- Only the usual "child column -> parent id" shape (a single column pointing at the parent's id).
    CONTINUE WHEN array_length(r.conkey, 1) <> 1 OR r.parent_cols <> 'id';
    IF NOT EXISTS (SELECT 1 FROM pg_indexes WHERE schemaname = 'public' AND indexname = 'ux_' || r.parent || '_org_id') THEN
      EXECUTE format('CREATE UNIQUE INDEX %I ON %I (organization_id, id)', 'ux_' || r.parent || '_org_id', r.parent);
    END IF;
    action := CASE r.del WHEN 'c' THEN 'ON DELETE CASCADE' WHEN 'n' THEN format('ON DELETE SET NULL (%s)', r.child_cols) WHEN 'r' THEN 'ON DELETE RESTRICT' ELSE 'ON DELETE NO ACTION' END;
    EXECUTE format('ALTER TABLE %I ADD CONSTRAINT %I FOREIGN KEY (organization_id, %s) REFERENCES %I (organization_id, id) %s', r.child, r.conname || '_org', r.child_cols, r.parent, action);
  END LOOP;
END $$;
