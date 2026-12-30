// Which tables hold a company's own data, and which team each belongs to. This is the single list the migrations, the
// row-level-security policies and the isolation tests all read from, so a new business table cannot be forgotten.
//
// 'team'   : the rows belong to one team (module). team_id is filled and, once every route supplies it, becomes required.
// 'org'    : organization-wide rows (the books and shared records). team_id stays empty on purpose; the whole organization shares them.
// Tables that are not listed hold no company's data: shared reference data (tariff codes, sanctions lists, sync history),
// the sign-in tables, and the tenancy tables themselves.

import type { ModuleKey } from './permissions';

export type Scoping = { kind: 'team'; module: ModuleKey } | { kind: 'org' };

const team = (module: ModuleKey): Scoping => ({ kind: 'team', module });
const org: Scoping = { kind: 'org' };

export const TENANT_TABLES: Record<string, Scoping> = {
  // Finance: the shared ledger and everything that posts to it.
  accounts: org, customers: org, vendors: org, products: org,
  invoices: org, invoice_lines: org, invoice_payments: org, estimates: org, estimate_lines: org,
  bills: org, bill_lines: org, bill_payments: org, journal_entries: org, journal_lines: org,
  expenses: org, expense_lines: org, transfers: org, payment_links: org, recurring_templates: org,
  bank_transactions: org, bank_connections: org, bank_accounts: org, insurance_policies: org, loans: org, bookkeeping_rules: org, tax_returns: org, audit_log: org,
  // Everyone in the organization can use the files library today, so its rows are shared too.
  documents: org, files: org,
  // Records retention: the period the organization keeps its records, and the archives taken of them.
  retention_settings: org, record_archives: org,
  // Shared task list between departments.
  team_tasks: org,
  // Team chat: the whole organization shares its channels; who reads which is decided in the application.
  chat_channels: org, chat_messages: org, chat_reads: org,
  // Sales & CRM, and quoting.
  crm_contacts: team('sales'), crm_deals: team('sales'), crm_activities: team('sales'), crm_drafts: team('sales'),
  crm_reports: team('sales'), crm_targets: team('sales'), crm_alerts: team('sales'),
  rfqs: team('sales'), rfq_files: team('sales'), rfq_parts: team('sales'), prior_jobs: team('sales'),
  routing_rules: team('sales'), material_prices: team('sales'), quote_settings: team('sales'),
  // Operations & logistics.
  orders: team('operations'), order_lines: team('operations'), order_events: team('operations'), service_messages: team('operations'),
  shipments: team('operations'), shipment_lines: team('operations'), shipment_events: team('operations'), shipment_documents: team('operations'),
  warehouse_receipts: team('operations'), restricted_parties: team('operations'), agent_findings: team('operations'), agent_runs: team('operations'),
  // People & payroll.
  payroll_employees: team('people'), payroll_profiles: team('people'), payroll_settings: team('people'), workforce_settings: team('people'),
  time_entries: team('people'), shifts: team('people'), time_off_requests: team('people'), pay_runs: team('people'), pay_run_items: team('people'),
};

/** Shared reference data and system tables that deliberately carry no organization. */
export const GLOBAL_TABLES = ['hts_codes', 'reference_syncs', 'screening_entries', 'app_users', 'app_user_tokens', 'organizations', 'teams', 'organization_memberships', 'team_memberships', 'audit_logs', 'api_keys'] as const;
