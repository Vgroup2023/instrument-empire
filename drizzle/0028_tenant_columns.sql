-- Until every route says which organization and team it is working in, new rows get the group organization (and the
-- table's own team) by default, so the existing app keeps writing valid rows. Existing rows are filled by the same
-- defaults at the moment the column is added. Both functions are STABLE, so adding the column does not rewrite the table.
CREATE FUNCTION "default_org_id"() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT "id" FROM "organizations" WHERE "slug" = 'globlexai' $$;--> statement-breakpoint
CREATE FUNCTION "default_team_id"(dept text) RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT t."id" FROM "teams" t JOIN "organizations" o ON o."id" = t."organization_id" WHERE o."slug" = 'globlexai' AND t."department_key" = dept $$;--> statement-breakpoint
ALTER TABLE "accounts" ADD COLUMN "organization_id" uuid DEFAULT default_org_id() NOT NULL;--> statement-breakpoint
ALTER TABLE "accounts" ADD COLUMN "team_id" uuid;--> statement-breakpoint
ALTER TABLE "agent_findings" ADD COLUMN "organization_id" uuid DEFAULT default_org_id() NOT NULL;--> statement-breakpoint
ALTER TABLE "agent_findings" ADD COLUMN "team_id" uuid DEFAULT default_team_id('operations');--> statement-breakpoint
ALTER TABLE "agent_runs" ADD COLUMN "organization_id" uuid DEFAULT default_org_id() NOT NULL;--> statement-breakpoint
ALTER TABLE "agent_runs" ADD COLUMN "team_id" uuid DEFAULT default_team_id('operations');--> statement-breakpoint
ALTER TABLE "audit_log" ADD COLUMN "organization_id" uuid DEFAULT default_org_id() NOT NULL;--> statement-breakpoint
ALTER TABLE "audit_log" ADD COLUMN "team_id" uuid;--> statement-breakpoint
ALTER TABLE "bank_transactions" ADD COLUMN "organization_id" uuid DEFAULT default_org_id() NOT NULL;--> statement-breakpoint
ALTER TABLE "bank_transactions" ADD COLUMN "team_id" uuid;--> statement-breakpoint
ALTER TABLE "bill_lines" ADD COLUMN "organization_id" uuid DEFAULT default_org_id() NOT NULL;--> statement-breakpoint
ALTER TABLE "bill_lines" ADD COLUMN "team_id" uuid;--> statement-breakpoint
ALTER TABLE "bill_payments" ADD COLUMN "organization_id" uuid DEFAULT default_org_id() NOT NULL;--> statement-breakpoint
ALTER TABLE "bill_payments" ADD COLUMN "team_id" uuid;--> statement-breakpoint
ALTER TABLE "bills" ADD COLUMN "organization_id" uuid DEFAULT default_org_id() NOT NULL;--> statement-breakpoint
ALTER TABLE "bills" ADD COLUMN "team_id" uuid;--> statement-breakpoint
ALTER TABLE "bookkeeping_rules" ADD COLUMN "organization_id" uuid DEFAULT default_org_id() NOT NULL;--> statement-breakpoint
ALTER TABLE "bookkeeping_rules" ADD COLUMN "team_id" uuid;--> statement-breakpoint
ALTER TABLE "crm_activities" ADD COLUMN "organization_id" uuid DEFAULT default_org_id() NOT NULL;--> statement-breakpoint
ALTER TABLE "crm_activities" ADD COLUMN "team_id" uuid DEFAULT default_team_id('sales');--> statement-breakpoint
ALTER TABLE "crm_alerts" ADD COLUMN "organization_id" uuid DEFAULT default_org_id() NOT NULL;--> statement-breakpoint
ALTER TABLE "crm_alerts" ADD COLUMN "team_id" uuid DEFAULT default_team_id('sales');--> statement-breakpoint
ALTER TABLE "crm_contacts" ADD COLUMN "organization_id" uuid DEFAULT default_org_id() NOT NULL;--> statement-breakpoint
ALTER TABLE "crm_contacts" ADD COLUMN "team_id" uuid DEFAULT default_team_id('sales');--> statement-breakpoint
ALTER TABLE "crm_deals" ADD COLUMN "organization_id" uuid DEFAULT default_org_id() NOT NULL;--> statement-breakpoint
ALTER TABLE "crm_deals" ADD COLUMN "team_id" uuid DEFAULT default_team_id('sales');--> statement-breakpoint
ALTER TABLE "crm_drafts" ADD COLUMN "organization_id" uuid DEFAULT default_org_id() NOT NULL;--> statement-breakpoint
ALTER TABLE "crm_drafts" ADD COLUMN "team_id" uuid DEFAULT default_team_id('sales');--> statement-breakpoint
ALTER TABLE "crm_reports" ADD COLUMN "organization_id" uuid DEFAULT default_org_id() NOT NULL;--> statement-breakpoint
ALTER TABLE "crm_reports" ADD COLUMN "team_id" uuid DEFAULT default_team_id('sales');--> statement-breakpoint
ALTER TABLE "crm_targets" ADD COLUMN "organization_id" uuid DEFAULT default_org_id() NOT NULL;--> statement-breakpoint
ALTER TABLE "crm_targets" ADD COLUMN "team_id" uuid DEFAULT default_team_id('sales');--> statement-breakpoint
ALTER TABLE "customers" ADD COLUMN "organization_id" uuid DEFAULT default_org_id() NOT NULL;--> statement-breakpoint
ALTER TABLE "customers" ADD COLUMN "team_id" uuid;--> statement-breakpoint
ALTER TABLE "documents" ADD COLUMN "organization_id" uuid DEFAULT default_org_id() NOT NULL;--> statement-breakpoint
ALTER TABLE "documents" ADD COLUMN "team_id" uuid;--> statement-breakpoint
ALTER TABLE "estimate_lines" ADD COLUMN "organization_id" uuid DEFAULT default_org_id() NOT NULL;--> statement-breakpoint
ALTER TABLE "estimate_lines" ADD COLUMN "team_id" uuid;--> statement-breakpoint
ALTER TABLE "estimates" ADD COLUMN "organization_id" uuid DEFAULT default_org_id() NOT NULL;--> statement-breakpoint
ALTER TABLE "estimates" ADD COLUMN "team_id" uuid;--> statement-breakpoint
ALTER TABLE "expense_lines" ADD COLUMN "organization_id" uuid DEFAULT default_org_id() NOT NULL;--> statement-breakpoint
ALTER TABLE "expense_lines" ADD COLUMN "team_id" uuid;--> statement-breakpoint
ALTER TABLE "expenses" ADD COLUMN "organization_id" uuid DEFAULT default_org_id() NOT NULL;--> statement-breakpoint
ALTER TABLE "expenses" ADD COLUMN "team_id" uuid;--> statement-breakpoint
ALTER TABLE "files" ADD COLUMN "organization_id" uuid DEFAULT default_org_id() NOT NULL;--> statement-breakpoint
ALTER TABLE "files" ADD COLUMN "team_id" uuid;--> statement-breakpoint
ALTER TABLE "invoice_lines" ADD COLUMN "organization_id" uuid DEFAULT default_org_id() NOT NULL;--> statement-breakpoint
ALTER TABLE "invoice_lines" ADD COLUMN "team_id" uuid;--> statement-breakpoint
ALTER TABLE "invoice_payments" ADD COLUMN "organization_id" uuid DEFAULT default_org_id() NOT NULL;--> statement-breakpoint
ALTER TABLE "invoice_payments" ADD COLUMN "team_id" uuid;--> statement-breakpoint
ALTER TABLE "invoices" ADD COLUMN "organization_id" uuid DEFAULT default_org_id() NOT NULL;--> statement-breakpoint
ALTER TABLE "invoices" ADD COLUMN "team_id" uuid;--> statement-breakpoint
ALTER TABLE "journal_entries" ADD COLUMN "organization_id" uuid DEFAULT default_org_id() NOT NULL;--> statement-breakpoint
ALTER TABLE "journal_entries" ADD COLUMN "team_id" uuid;--> statement-breakpoint
ALTER TABLE "journal_lines" ADD COLUMN "organization_id" uuid DEFAULT default_org_id() NOT NULL;--> statement-breakpoint
ALTER TABLE "journal_lines" ADD COLUMN "team_id" uuid;--> statement-breakpoint
ALTER TABLE "material_prices" ADD COLUMN "organization_id" uuid DEFAULT default_org_id() NOT NULL;--> statement-breakpoint
ALTER TABLE "material_prices" ADD COLUMN "team_id" uuid DEFAULT default_team_id('sales');--> statement-breakpoint
ALTER TABLE "order_events" ADD COLUMN "organization_id" uuid DEFAULT default_org_id() NOT NULL;--> statement-breakpoint
ALTER TABLE "order_events" ADD COLUMN "team_id" uuid DEFAULT default_team_id('operations');--> statement-breakpoint
ALTER TABLE "order_lines" ADD COLUMN "organization_id" uuid DEFAULT default_org_id() NOT NULL;--> statement-breakpoint
ALTER TABLE "order_lines" ADD COLUMN "team_id" uuid DEFAULT default_team_id('operations');--> statement-breakpoint
ALTER TABLE "orders" ADD COLUMN "organization_id" uuid DEFAULT default_org_id() NOT NULL;--> statement-breakpoint
ALTER TABLE "orders" ADD COLUMN "team_id" uuid DEFAULT default_team_id('operations');--> statement-breakpoint
ALTER TABLE "pay_run_items" ADD COLUMN "organization_id" uuid DEFAULT default_org_id() NOT NULL;--> statement-breakpoint
ALTER TABLE "pay_run_items" ADD COLUMN "team_id" uuid DEFAULT default_team_id('people');--> statement-breakpoint
ALTER TABLE "pay_runs" ADD COLUMN "organization_id" uuid DEFAULT default_org_id() NOT NULL;--> statement-breakpoint
ALTER TABLE "pay_runs" ADD COLUMN "team_id" uuid DEFAULT default_team_id('people');--> statement-breakpoint
ALTER TABLE "payment_links" ADD COLUMN "organization_id" uuid DEFAULT default_org_id() NOT NULL;--> statement-breakpoint
ALTER TABLE "payment_links" ADD COLUMN "team_id" uuid;--> statement-breakpoint
ALTER TABLE "payroll_employees" ADD COLUMN "organization_id" uuid DEFAULT default_org_id() NOT NULL;--> statement-breakpoint
ALTER TABLE "payroll_employees" ADD COLUMN "team_id" uuid DEFAULT default_team_id('people');--> statement-breakpoint
ALTER TABLE "payroll_profiles" ADD COLUMN "organization_id" uuid DEFAULT default_org_id() NOT NULL;--> statement-breakpoint
ALTER TABLE "payroll_profiles" ADD COLUMN "team_id" uuid DEFAULT default_team_id('people');--> statement-breakpoint
ALTER TABLE "payroll_settings" ADD COLUMN "organization_id" uuid DEFAULT default_org_id() NOT NULL;--> statement-breakpoint
ALTER TABLE "payroll_settings" ADD COLUMN "team_id" uuid DEFAULT default_team_id('people');--> statement-breakpoint
ALTER TABLE "prior_jobs" ADD COLUMN "organization_id" uuid DEFAULT default_org_id() NOT NULL;--> statement-breakpoint
ALTER TABLE "prior_jobs" ADD COLUMN "team_id" uuid DEFAULT default_team_id('sales');--> statement-breakpoint
ALTER TABLE "products" ADD COLUMN "organization_id" uuid DEFAULT default_org_id() NOT NULL;--> statement-breakpoint
ALTER TABLE "products" ADD COLUMN "team_id" uuid;--> statement-breakpoint
ALTER TABLE "quote_settings" ADD COLUMN "organization_id" uuid DEFAULT default_org_id() NOT NULL;--> statement-breakpoint
ALTER TABLE "quote_settings" ADD COLUMN "team_id" uuid DEFAULT default_team_id('sales');--> statement-breakpoint
ALTER TABLE "recurring_templates" ADD COLUMN "organization_id" uuid DEFAULT default_org_id() NOT NULL;--> statement-breakpoint
ALTER TABLE "recurring_templates" ADD COLUMN "team_id" uuid;--> statement-breakpoint
ALTER TABLE "restricted_parties" ADD COLUMN "organization_id" uuid DEFAULT default_org_id() NOT NULL;--> statement-breakpoint
ALTER TABLE "restricted_parties" ADD COLUMN "team_id" uuid DEFAULT default_team_id('operations');--> statement-breakpoint
ALTER TABLE "rfq_files" ADD COLUMN "organization_id" uuid DEFAULT default_org_id() NOT NULL;--> statement-breakpoint
ALTER TABLE "rfq_files" ADD COLUMN "team_id" uuid DEFAULT default_team_id('sales');--> statement-breakpoint
ALTER TABLE "rfq_parts" ADD COLUMN "organization_id" uuid DEFAULT default_org_id() NOT NULL;--> statement-breakpoint
ALTER TABLE "rfq_parts" ADD COLUMN "team_id" uuid DEFAULT default_team_id('sales');--> statement-breakpoint
ALTER TABLE "rfqs" ADD COLUMN "organization_id" uuid DEFAULT default_org_id() NOT NULL;--> statement-breakpoint
ALTER TABLE "rfqs" ADD COLUMN "team_id" uuid DEFAULT default_team_id('sales');--> statement-breakpoint
ALTER TABLE "routing_rules" ADD COLUMN "organization_id" uuid DEFAULT default_org_id() NOT NULL;--> statement-breakpoint
ALTER TABLE "routing_rules" ADD COLUMN "team_id" uuid DEFAULT default_team_id('sales');--> statement-breakpoint
ALTER TABLE "service_messages" ADD COLUMN "organization_id" uuid DEFAULT default_org_id() NOT NULL;--> statement-breakpoint
ALTER TABLE "service_messages" ADD COLUMN "team_id" uuid DEFAULT default_team_id('operations');--> statement-breakpoint
ALTER TABLE "shifts" ADD COLUMN "organization_id" uuid DEFAULT default_org_id() NOT NULL;--> statement-breakpoint
ALTER TABLE "shifts" ADD COLUMN "team_id" uuid DEFAULT default_team_id('people');--> statement-breakpoint
ALTER TABLE "shipment_documents" ADD COLUMN "organization_id" uuid DEFAULT default_org_id() NOT NULL;--> statement-breakpoint
ALTER TABLE "shipment_documents" ADD COLUMN "team_id" uuid DEFAULT default_team_id('operations');--> statement-breakpoint
ALTER TABLE "shipment_events" ADD COLUMN "organization_id" uuid DEFAULT default_org_id() NOT NULL;--> statement-breakpoint
ALTER TABLE "shipment_events" ADD COLUMN "team_id" uuid DEFAULT default_team_id('operations');--> statement-breakpoint
ALTER TABLE "shipment_lines" ADD COLUMN "organization_id" uuid DEFAULT default_org_id() NOT NULL;--> statement-breakpoint
ALTER TABLE "shipment_lines" ADD COLUMN "team_id" uuid DEFAULT default_team_id('operations');--> statement-breakpoint
ALTER TABLE "shipments" ADD COLUMN "organization_id" uuid DEFAULT default_org_id() NOT NULL;--> statement-breakpoint
ALTER TABLE "shipments" ADD COLUMN "team_id" uuid DEFAULT default_team_id('operations');--> statement-breakpoint
ALTER TABLE "tax_returns" ADD COLUMN "organization_id" uuid DEFAULT default_org_id() NOT NULL;--> statement-breakpoint
ALTER TABLE "tax_returns" ADD COLUMN "team_id" uuid;--> statement-breakpoint
ALTER TABLE "team_tasks" ADD COLUMN "organization_id" uuid DEFAULT default_org_id() NOT NULL;--> statement-breakpoint
ALTER TABLE "team_tasks" ADD COLUMN "team_id" uuid;--> statement-breakpoint
ALTER TABLE "time_entries" ADD COLUMN "organization_id" uuid DEFAULT default_org_id() NOT NULL;--> statement-breakpoint
ALTER TABLE "time_entries" ADD COLUMN "team_id" uuid DEFAULT default_team_id('people');--> statement-breakpoint
ALTER TABLE "time_off_requests" ADD COLUMN "organization_id" uuid DEFAULT default_org_id() NOT NULL;--> statement-breakpoint
ALTER TABLE "time_off_requests" ADD COLUMN "team_id" uuid DEFAULT default_team_id('people');--> statement-breakpoint
ALTER TABLE "transfers" ADD COLUMN "organization_id" uuid DEFAULT default_org_id() NOT NULL;--> statement-breakpoint
ALTER TABLE "transfers" ADD COLUMN "team_id" uuid;--> statement-breakpoint
ALTER TABLE "vendors" ADD COLUMN "organization_id" uuid DEFAULT default_org_id() NOT NULL;--> statement-breakpoint
ALTER TABLE "vendors" ADD COLUMN "team_id" uuid;--> statement-breakpoint
ALTER TABLE "warehouse_receipts" ADD COLUMN "organization_id" uuid DEFAULT default_org_id() NOT NULL;--> statement-breakpoint
ALTER TABLE "warehouse_receipts" ADD COLUMN "team_id" uuid DEFAULT default_team_id('operations');--> statement-breakpoint
ALTER TABLE "workforce_settings" ADD COLUMN "organization_id" uuid DEFAULT default_org_id() NOT NULL;--> statement-breakpoint
ALTER TABLE "workforce_settings" ADD COLUMN "team_id" uuid DEFAULT default_team_id('people');
CREATE INDEX "ix_accounts_org_team" ON "accounts" USING btree ("organization_id","team_id");--> statement-breakpoint
CREATE INDEX "ix_agent_findings_org_team" ON "agent_findings" USING btree ("organization_id","team_id");--> statement-breakpoint
CREATE INDEX "ix_agent_runs_org_team" ON "agent_runs" USING btree ("organization_id","team_id");--> statement-breakpoint
CREATE INDEX "ix_audit_log_org_team" ON "audit_log" USING btree ("organization_id","team_id");--> statement-breakpoint
CREATE INDEX "ix_bank_transactions_org_team" ON "bank_transactions" USING btree ("organization_id","team_id");--> statement-breakpoint
CREATE INDEX "ix_bill_lines_org_team" ON "bill_lines" USING btree ("organization_id","team_id");--> statement-breakpoint
CREATE INDEX "ix_bill_payments_org_team" ON "bill_payments" USING btree ("organization_id","team_id");--> statement-breakpoint
CREATE INDEX "ix_bills_org_team" ON "bills" USING btree ("organization_id","team_id");--> statement-breakpoint
CREATE INDEX "ix_bookkeeping_rules_org_team" ON "bookkeeping_rules" USING btree ("organization_id","team_id");--> statement-breakpoint
CREATE INDEX "ix_crm_activities_org_team" ON "crm_activities" USING btree ("organization_id","team_id");--> statement-breakpoint
CREATE INDEX "ix_crm_alerts_org_team" ON "crm_alerts" USING btree ("organization_id","team_id");--> statement-breakpoint
CREATE INDEX "ix_crm_contacts_org_team" ON "crm_contacts" USING btree ("organization_id","team_id");--> statement-breakpoint
CREATE INDEX "ix_crm_deals_org_team" ON "crm_deals" USING btree ("organization_id","team_id");--> statement-breakpoint
CREATE INDEX "ix_crm_drafts_org_team" ON "crm_drafts" USING btree ("organization_id","team_id");--> statement-breakpoint
CREATE INDEX "ix_crm_reports_org_team" ON "crm_reports" USING btree ("organization_id","team_id");--> statement-breakpoint
CREATE INDEX "ix_crm_targets_org_team" ON "crm_targets" USING btree ("organization_id","team_id");--> statement-breakpoint
CREATE INDEX "ix_customers_org_team" ON "customers" USING btree ("organization_id","team_id");--> statement-breakpoint
CREATE INDEX "ix_documents_org_team" ON "documents" USING btree ("organization_id","team_id");--> statement-breakpoint
CREATE INDEX "ix_estimate_lines_org_team" ON "estimate_lines" USING btree ("organization_id","team_id");--> statement-breakpoint
CREATE INDEX "ix_estimates_org_team" ON "estimates" USING btree ("organization_id","team_id");--> statement-breakpoint
CREATE INDEX "ix_expense_lines_org_team" ON "expense_lines" USING btree ("organization_id","team_id");--> statement-breakpoint
CREATE INDEX "ix_expenses_org_team" ON "expenses" USING btree ("organization_id","team_id");--> statement-breakpoint
CREATE INDEX "ix_files_org_team" ON "files" USING btree ("organization_id","team_id");--> statement-breakpoint
CREATE INDEX "ix_invoice_lines_org_team" ON "invoice_lines" USING btree ("organization_id","team_id");--> statement-breakpoint
CREATE INDEX "ix_invoice_payments_org_team" ON "invoice_payments" USING btree ("organization_id","team_id");--> statement-breakpoint
CREATE INDEX "ix_invoices_org_team" ON "invoices" USING btree ("organization_id","team_id");--> statement-breakpoint
CREATE INDEX "ix_journal_entries_org_team" ON "journal_entries" USING btree ("organization_id","team_id");--> statement-breakpoint
CREATE INDEX "ix_journal_lines_org_team" ON "journal_lines" USING btree ("organization_id","team_id");--> statement-breakpoint
CREATE INDEX "ix_material_prices_org_team" ON "material_prices" USING btree ("organization_id","team_id");--> statement-breakpoint
CREATE INDEX "ix_order_events_org_team" ON "order_events" USING btree ("organization_id","team_id");--> statement-breakpoint
CREATE INDEX "ix_order_lines_org_team" ON "order_lines" USING btree ("organization_id","team_id");--> statement-breakpoint
CREATE INDEX "ix_orders_org_team" ON "orders" USING btree ("organization_id","team_id");--> statement-breakpoint
CREATE INDEX "ix_pay_run_items_org_team" ON "pay_run_items" USING btree ("organization_id","team_id");--> statement-breakpoint
CREATE INDEX "ix_pay_runs_org_team" ON "pay_runs" USING btree ("organization_id","team_id");--> statement-breakpoint
CREATE INDEX "ix_payment_links_org_team" ON "payment_links" USING btree ("organization_id","team_id");--> statement-breakpoint
CREATE INDEX "ix_payroll_employees_org_team" ON "payroll_employees" USING btree ("organization_id","team_id");--> statement-breakpoint
CREATE INDEX "ix_payroll_profiles_org_team" ON "payroll_profiles" USING btree ("organization_id","team_id");--> statement-breakpoint
CREATE INDEX "ix_payroll_settings_org_team" ON "payroll_settings" USING btree ("organization_id","team_id");--> statement-breakpoint
CREATE INDEX "ix_prior_jobs_org_team" ON "prior_jobs" USING btree ("organization_id","team_id");--> statement-breakpoint
CREATE INDEX "ix_products_org_team" ON "products" USING btree ("organization_id","team_id");--> statement-breakpoint
CREATE INDEX "ix_quote_settings_org_team" ON "quote_settings" USING btree ("organization_id","team_id");--> statement-breakpoint
CREATE INDEX "ix_recurring_templates_org_team" ON "recurring_templates" USING btree ("organization_id","team_id");--> statement-breakpoint
CREATE INDEX "ix_restricted_parties_org_team" ON "restricted_parties" USING btree ("organization_id","team_id");--> statement-breakpoint
CREATE INDEX "ix_rfq_files_org_team" ON "rfq_files" USING btree ("organization_id","team_id");--> statement-breakpoint
CREATE INDEX "ix_rfq_parts_org_team" ON "rfq_parts" USING btree ("organization_id","team_id");--> statement-breakpoint
CREATE INDEX "ix_rfqs_org_team" ON "rfqs" USING btree ("organization_id","team_id");--> statement-breakpoint
CREATE INDEX "ix_routing_rules_org_team" ON "routing_rules" USING btree ("organization_id","team_id");--> statement-breakpoint
CREATE INDEX "ix_service_messages_org_team" ON "service_messages" USING btree ("organization_id","team_id");--> statement-breakpoint
CREATE INDEX "ix_shifts_org_team" ON "shifts" USING btree ("organization_id","team_id");--> statement-breakpoint
CREATE INDEX "ix_shipment_documents_org_team" ON "shipment_documents" USING btree ("organization_id","team_id");--> statement-breakpoint
CREATE INDEX "ix_shipment_events_org_team" ON "shipment_events" USING btree ("organization_id","team_id");--> statement-breakpoint
CREATE INDEX "ix_shipment_lines_org_team" ON "shipment_lines" USING btree ("organization_id","team_id");--> statement-breakpoint
CREATE INDEX "ix_shipments_org_team" ON "shipments" USING btree ("organization_id","team_id");--> statement-breakpoint
CREATE INDEX "ix_tax_returns_org_team" ON "tax_returns" USING btree ("organization_id","team_id");--> statement-breakpoint
CREATE INDEX "ix_team_tasks_org_team" ON "team_tasks" USING btree ("organization_id","team_id");--> statement-breakpoint
CREATE INDEX "ix_time_entries_org_team" ON "time_entries" USING btree ("organization_id","team_id");--> statement-breakpoint
CREATE INDEX "ix_time_off_requests_org_team" ON "time_off_requests" USING btree ("organization_id","team_id");--> statement-breakpoint
CREATE INDEX "ix_transfers_org_team" ON "transfers" USING btree ("organization_id","team_id");--> statement-breakpoint
CREATE INDEX "ix_vendors_org_team" ON "vendors" USING btree ("organization_id","team_id");--> statement-breakpoint
CREATE INDEX "ix_warehouse_receipts_org_team" ON "warehouse_receipts" USING btree ("organization_id","team_id");--> statement-breakpoint
CREATE INDEX "ix_workforce_settings_org_team" ON "workforce_settings" USING btree ("organization_id","team_id");
