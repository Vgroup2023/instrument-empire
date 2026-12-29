import {
  check,
  pgTable,
  pgEnum,
  uuid,
  text,
  numeric,
  integer,
  boolean,
  date,
  time,
  timestamp,
  jsonb,
  uniqueIndex,
  index,
  primaryKey,
} from 'drizzle-orm/pg-core';
import { sql } from 'drizzle-orm';

// This schema is this app's own ledger — the source of truth when running
// standalone (no QuickBooks connection required). QuickBooks stays available
// as an optional, separate integration (see src/lib/quickbooks/*), but
// nothing here depends on it.

export const employmentStatusEnum = pgEnum('employment_status', ['active', 'terminated', 'pending']);
export const payPeriodEnum = pgEnum('pay_period', ['hourly', 'salary-annual']);
export const paymentTypeEnum = pgEnum('payment_type', ['Cash', 'Check', 'CreditCard']);
export const postingTypeEnum = pgEnum('posting_type', ['Debit', 'Credit']);
export const productTypeEnum = pgEnum('product_type', ['Service', 'Inventory', 'NonInventory']);
export const estimateStatusEnum = pgEnum('estimate_status', ['Pending', 'Accepted', 'Rejected', 'Closed']);
export const paymentLinkStatusEnum = pgEnum('payment_link_status', [
  'active',
  'sent',
  'paid',
  'expired',
  'cancelled',
]);
export const recurringDocTypeEnum = pgEnum('recurring_doc_type', ['invoice', 'estimate']);
export const recurringFrequencyEnum = pgEnum('recurring_frequency', ['weekly', 'monthly', 'quarterly', 'yearly']);
export const documentEntityTypeEnum = pgEnum('document_entity_type', [
  'invoice',
  'estimate',
  'customer',
  'product',
  'payment_link',
]);
export const auditLogEntityTypeEnum = pgEnum('audit_log_entity_type', [
  'journal_entry', 'account',
  'invoice', 'invoice_payment', 'estimate', 'bill', 'bill_payment', 'expense', 'customer', 'vendor', 'product', 'transfer',
  'pay_run', 'tax_return', 'bank_connection', 'bank_account', 'insurance_policy', 'loan',
]);
export const auditLogActionEnum = pgEnum('audit_log_action', ['create', 'update', 'delete']);

const timestamps = {
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
};

// ---------------------------------------------------------------------------
// Chart of accounts — every other table posts money against a row here.
// ---------------------------------------------------------------------------
export const accounts = pgTable('accounts', {
    organizationId: uuid('organization_id').notNull().default(sql`default_org_id()`),
    teamId: uuid('team_id'),
  id: uuid('id').primaryKey().defaultRandom(),
  name: text('name').notNull(),
  accountType: text('account_type').notNull(),
  accountSubType: text('account_sub_type'),
  acctNum: text('acct_num'),
  description: text('description'),
  active: boolean('active').notNull().default(true),
  ...timestamps,
});

// ---------------------------------------------------------------------------
// Customers / Vendors
// ---------------------------------------------------------------------------
export const customers = pgTable('customers', {
    organizationId: uuid('organization_id').notNull().default(sql`default_org_id()`),
    teamId: uuid('team_id'),
  id: uuid('id').primaryKey().defaultRandom(),
  displayName: text('display_name').notNull(),
  companyName: text('company_name'),
  email: text('email'),
  phone: text('phone'),
  currencyCode: text('currency_code').notNull().default('USD'),
  active: boolean('active').notNull().default(true),
  // Who to talk to, where to bill and ship, and the tax / customs numbers a brokerage needs on file.
  contactName: text('contact_name'),
  contactTitle: text('contact_title'),
  contactPhone: text('contact_phone'),
  billLine1: text('bill_line1'),
  billLine2: text('bill_line2'),
  billCity: text('bill_city'),
  billRegion: text('bill_region'),
  billPostal: text('bill_postal'),
  billCountry: text('bill_country'),
  shipLine1: text('ship_line1'),
  shipLine2: text('ship_line2'),
  shipCity: text('ship_city'),
  shipRegion: text('ship_region'),
  shipPostal: text('ship_postal'),
  shipCountry: text('ship_country'),
  taxId: text('tax_id'),
  importerNumber: text('importer_number'),
  notes: text('notes'),
  /** The same customer's id in another system (the ACE platform), so a re-sent record updates instead of duplicating. */
  externalRef: text('external_ref'),
  ...timestamps,
}, (t) => [uniqueIndex('ux_customers_external_ref').on(t.organizationId, t.externalRef).where(sql`${t.externalRef} is not null`)]);

export const vendors = pgTable('vendors', {
    organizationId: uuid('organization_id').notNull().default(sql`default_org_id()`),
    teamId: uuid('team_id'),
  id: uuid('id').primaryKey().defaultRandom(),
  displayName: text('display_name').notNull(),
  companyName: text('company_name'),
  email: text('email'),
  phone: text('phone'),
  currencyCode: text('currency_code').notNull().default('USD'),
  active: boolean('active').notNull().default(true),
  ...timestamps,
});

// ---------------------------------------------------------------------------
// Products & services
// ---------------------------------------------------------------------------
export const products = pgTable('products', {
    organizationId: uuid('organization_id').notNull().default(sql`default_org_id()`),
    teamId: uuid('team_id'),
  id: uuid('id').primaryKey().defaultRandom(),
  name: text('name').notNull(),
  description: text('description'),
  type: productTypeEnum('type').notNull().default('Service'),
  unitPrice: numeric('unit_price', { precision: 14, scale: 2 }),
  qtyOnHand: numeric('qty_on_hand', { precision: 14, scale: 2 }),
  incomeAccountId: uuid('income_account_id').references(() => accounts.id),
  active: boolean('active').notNull().default(true),
  ...timestamps,
});

// ---------------------------------------------------------------------------
// Invoices (Accounts Receivable)
// ---------------------------------------------------------------------------
export const invoices = pgTable('invoices', {
    organizationId: uuid('organization_id').notNull().default(sql`default_org_id()`),
    teamId: uuid('team_id'),
  id: uuid('id').primaryKey().defaultRandom(),
  docNumber: text('doc_number'),
  customerId: uuid('customer_id')
    .notNull()
    .references(() => customers.id),
  txnDate: date('txn_date').notNull(),
  dueDate: date('due_date'),
  billEmail: text('bill_email'),
  currencyCode: text('currency_code').notNull().default('USD'),
  exchangeRate: numeric('exchange_rate', { precision: 14, scale: 6 }).notNull().default('1'),
  // Tracked so reminder suggestions can avoid nagging right after one went out.
  lastReminderSentAt: timestamp('last_reminder_sent_at', { withTimezone: true }),
  // Milestone/progress invoicing: a group of invoices created together from
  // one contract value, split by percentage (e.g. "50% deposit", "50% on
  // completion"). Null on an ordinary, one-off invoice.
  milestoneGroupId: uuid('milestone_group_id'),
  milestoneLabel: text('milestone_label'),
  // What the printed invoice shows besides the lines: the customer's PO/SO number, the bill-to and ship-to blocks,
  // payment terms, notes/terms, and which layout (pro-forma or classic) it prints in.
  poNumber: text('po_number'),
  billToAddress: text('bill_to_address'),
  shipTo: text('ship_to'),
  paymentTerms: text('payment_terms'),
  notes: text('notes'),
  template: text('template').notNull().default('pro-forma'),
  /** The invoice's number in another system (the ACE platform). Unique, so sending it again updates this invoice. */
  externalRef: text('external_ref'),
  /** The customs entry number the invoice bills for. */
  entryNumber: text('entry_number'),
  ...timestamps,
}, (t) => [uniqueIndex('ux_invoices_external_ref').on(t.organizationId, t.externalRef).where(sql`${t.externalRef} is not null`)]);

export const invoiceLines = pgTable('invoice_lines', {
    organizationId: uuid('organization_id').notNull().default(sql`default_org_id()`),
    teamId: uuid('team_id'),
  id: uuid('id').primaryKey().defaultRandom(),
  invoiceId: uuid('invoice_id')
    .notNull()
    .references(() => invoices.id, { onDelete: 'cascade' }),
  productId: uuid('product_id').references(() => products.id),
  description: text('description'),
  qty: numeric('qty', { precision: 14, scale: 4 }).notNull(),
  unitPrice: numeric('unit_price', { precision: 14, scale: 4 }).notNull(),
  amount: numeric('amount', { precision: 14, scale: 2 }).notNull(),
  lineNumber: integer('line_number').notNull(),
});

/** A payment received against an invoice — QuickBooks tracked this for us; standalone, this app must. */
export const invoicePayments = pgTable('invoice_payments', {
    organizationId: uuid('organization_id').notNull().default(sql`default_org_id()`),
    teamId: uuid('team_id'),
  id: uuid('id').primaryKey().defaultRandom(),
  invoiceId: uuid('invoice_id')
    .notNull()
    .references(() => invoices.id, { onDelete: 'cascade' }),
  amount: numeric('amount', { precision: 14, scale: 2 }).notNull(),
  paymentDate: date('payment_date').notNull(),
  depositAccountId: uuid('deposit_account_id')
    .notNull()
    .references(() => accounts.id),
  memo: text('memo'),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});

// ---------------------------------------------------------------------------
// Estimates
// ---------------------------------------------------------------------------
export const estimates = pgTable('estimates', {
    organizationId: uuid('organization_id').notNull().default(sql`default_org_id()`),
    teamId: uuid('team_id'),
  id: uuid('id').primaryKey().defaultRandom(),
  docNumber: text('doc_number'),
  customerId: uuid('customer_id')
    .notNull()
    .references(() => customers.id),
  txnDate: date('txn_date').notNull(),
  expirationDate: date('expiration_date'),
  billEmail: text('bill_email'),
  status: estimateStatusEnum('status').notNull().default('Pending'),
  ...timestamps,
});

export const estimateLines = pgTable('estimate_lines', {
    organizationId: uuid('organization_id').notNull().default(sql`default_org_id()`),
    teamId: uuid('team_id'),
  id: uuid('id').primaryKey().defaultRandom(),
  estimateId: uuid('estimate_id')
    .notNull()
    .references(() => estimates.id, { onDelete: 'cascade' }),
  productId: uuid('product_id').references(() => products.id),
  description: text('description'),
  qty: numeric('qty', { precision: 14, scale: 4 }).notNull(),
  unitPrice: numeric('unit_price', { precision: 14, scale: 4 }).notNull(),
  amount: numeric('amount', { precision: 14, scale: 2 }).notNull(),
  lineNumber: integer('line_number').notNull(),
});

// ---------------------------------------------------------------------------
// Bills (Accounts Payable)
// ---------------------------------------------------------------------------
export const bills = pgTable('bills', {
    organizationId: uuid('organization_id').notNull().default(sql`default_org_id()`),
    teamId: uuid('team_id'),
  id: uuid('id').primaryKey().defaultRandom(),
  docNumber: text('doc_number'),
  vendorId: uuid('vendor_id')
    .notNull()
    .references(() => vendors.id),
  txnDate: date('txn_date').notNull(),
  dueDate: date('due_date'),
  currencyCode: text('currency_code').notNull().default('USD'),
  exchangeRate: numeric('exchange_rate', { precision: 14, scale: 6 }).notNull().default('1'),
  // AP approval queue: a bill must be approved before it can be paid — a
  // human still clicks Pay when it's actually due, this just adds a
  // deliberate sign-off step and an optional planned pay date ahead of that.
  approved: boolean('approved').notNull().default(false),
  scheduledPaymentDate: date('scheduled_payment_date'),
  ...timestamps,
});

export const billLines = pgTable('bill_lines', {
    organizationId: uuid('organization_id').notNull().default(sql`default_org_id()`),
    teamId: uuid('team_id'),
  id: uuid('id').primaryKey().defaultRandom(),
  billId: uuid('bill_id')
    .notNull()
    .references(() => bills.id, { onDelete: 'cascade' }),
  accountId: uuid('account_id')
    .notNull()
    .references(() => accounts.id),
  description: text('description'),
  amount: numeric('amount', { precision: 14, scale: 2 }).notNull(),
  lineNumber: integer('line_number').notNull(),
});

export const billPayments = pgTable('bill_payments', {
    organizationId: uuid('organization_id').notNull().default(sql`default_org_id()`),
    teamId: uuid('team_id'),
  id: uuid('id').primaryKey().defaultRandom(),
  billId: uuid('bill_id')
    .notNull()
    .references(() => bills.id, { onDelete: 'cascade' }),
  vendorId: uuid('vendor_id')
    .notNull()
    .references(() => vendors.id),
  amount: numeric('amount', { precision: 14, scale: 2 }).notNull(),
  paymentDate: date('payment_date').notNull(),
  bankAccountId: uuid('bank_account_id')
    .notNull()
    .references(() => accounts.id),
  currencyCode: text('currency_code').notNull().default('USD'),
  exchangeRate: numeric('exchange_rate', { precision: 14, scale: 6 }).notNull().default('1'),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});

// ---------------------------------------------------------------------------
// Journal entries — manual double-entry postings.
// ---------------------------------------------------------------------------
export const journalEntries = pgTable('journal_entries', {
    organizationId: uuid('organization_id').notNull().default(sql`default_org_id()`),
    teamId: uuid('team_id'),
  id: uuid('id').primaryKey().defaultRandom(),
  txnDate: date('txn_date').notNull(),
  privateNote: text('private_note'),
  ...timestamps,
});

export const journalLines = pgTable('journal_lines', {
    organizationId: uuid('organization_id').notNull().default(sql`default_org_id()`),
    teamId: uuid('team_id'),
  id: uuid('id').primaryKey().defaultRandom(),
  journalEntryId: uuid('journal_entry_id')
    .notNull()
    .references(() => journalEntries.id, { onDelete: 'cascade' }),
  accountId: uuid('account_id')
    .notNull()
    .references(() => accounts.id),
  postingType: postingTypeEnum('posting_type').notNull(),
  amount: numeric('amount', { precision: 14, scale: 2 }).notNull(),
  description: text('description'),
  lineNumber: integer('line_number').notNull(),
});

// ---------------------------------------------------------------------------
// Expenses (Purchases) — paid immediately, as opposed to a Bill.
// ---------------------------------------------------------------------------
export const expenses = pgTable('expenses', {
    organizationId: uuid('organization_id').notNull().default(sql`default_org_id()`),
    teamId: uuid('team_id'),
  id: uuid('id').primaryKey().defaultRandom(),
  docNumber: text('doc_number'),
  txnDate: date('txn_date').notNull(),
  paymentAccountId: uuid('payment_account_id')
    .notNull()
    .references(() => accounts.id),
  paymentType: paymentTypeEnum('payment_type').notNull().default('CreditCard'),
  vendorId: uuid('vendor_id').references(() => vendors.id),
  ...timestamps,
});

export const expenseLines = pgTable('expense_lines', {
    organizationId: uuid('organization_id').notNull().default(sql`default_org_id()`),
    teamId: uuid('team_id'),
  id: uuid('id').primaryKey().defaultRandom(),
  expenseId: uuid('expense_id')
    .notNull()
    .references(() => expenses.id, { onDelete: 'cascade' }),
  accountId: uuid('account_id')
    .notNull()
    .references(() => accounts.id),
  description: text('description'),
  amount: numeric('amount', { precision: 14, scale: 2 }).notNull(),
  lineNumber: integer('line_number').notNull(),
});

// ---------------------------------------------------------------------------
// Transfers — moving money between two of the company's own accounts.
// ---------------------------------------------------------------------------
export const transfers = pgTable('transfers', {
    organizationId: uuid('organization_id').notNull().default(sql`default_org_id()`),
    teamId: uuid('team_id'),
  id: uuid('id').primaryKey().defaultRandom(),
  txnDate: date('txn_date').notNull(),
  fromAccountId: uuid('from_account_id')
    .notNull()
    .references(() => accounts.id),
  toAccountId: uuid('to_account_id')
    .notNull()
    .references(() => accounts.id),
  amount: numeric('amount', { precision: 14, scale: 2 }).notNull(),
  memo: text('memo'),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});

// ---------------------------------------------------------------------------
// Payroll — this app's own employee directory (no QuickBooks Payroll product
// access implied; see src/lib/quickbooks/payroll.ts for that optional path).
// ---------------------------------------------------------------------------
export const payrollEmployees = pgTable(
  'payroll_employees',
  {
    organizationId: uuid('organization_id').notNull().default(sql`default_org_id()`),
    teamId: uuid('team_id').default(sql`default_team_id('people')`),
  id: uuid('id').primaryKey().defaultRandom(),
  displayName: text('display_name').notNull(),
  email: text('email'),
  jobTitle: text('job_title'),
  department: text('department'),
  hiredDate: date('hired_date').notNull(),
  status: employmentStatusEnum('status').notNull().default('active'),
  basePayAmount: numeric('base_pay_amount', { precision: 14, scale: 2 }).notNull(),
  basePayPeriod: payPeriodEnum('base_pay_period').notNull(),
  // Time clock and Payroll Based Journal. staff_code is the ID used at the clock and in the PBJ file: unique, never an SSN.
  staffCode: text('staff_code'),
  pbjJobTitleCode: integer('pbj_job_title_code'),
  pbjPayTypeCode: integer('pbj_pay_type_code'),
  terminationDate: date('termination_date'),
  clockPinHash: text('clock_pin_hash'),
  pinFailures: integer('pin_failures').notNull().default(0),
  pinLockedUntil: timestamp('pin_locked_until', { withTimezone: true }),
  ...timestamps,
  },
  (t) => [uniqueIndex('ux_payroll_employees_staff_code').on(t.organizationId, t.staffCode)],
);

// ---------------------------------------------------------------------------
// Payment links — this app's own record of a link offered to a customer.
// ---------------------------------------------------------------------------
export const paymentLinks = pgTable('payment_links', {
    organizationId: uuid('organization_id').notNull().default(sql`default_org_id()`),
    teamId: uuid('team_id'),
  id: uuid('id').primaryKey().defaultRandom(),
  customerId: uuid('customer_id')
    .notNull()
    .references(() => customers.id),
  customerName: text('customer_name').notNull(),
  email: text('email'),
  amount: numeric('amount', { precision: 14, scale: 2 }).notNull(),
  description: text('description'),
  status: paymentLinkStatusEnum('status').notNull().default('active'),
  url: text('url').notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  sentAt: timestamp('sent_at', { withTimezone: true }),
});

// ---------------------------------------------------------------------------
// Recurring invoice/estimate schedules.
// ---------------------------------------------------------------------------
export const recurringTemplates = pgTable('recurring_templates', {
    organizationId: uuid('organization_id').notNull().default(sql`default_org_id()`),
    teamId: uuid('team_id'),
  id: uuid('id').primaryKey().defaultRandom(),
  docType: recurringDocTypeEnum('doc_type').notNull(),
  customerId: uuid('customer_id')
    .notNull()
    .references(() => customers.id),
  customerName: text('customer_name').notNull(),
  email: text('email'),
  /** Snapshot of line items to recreate on each run — kept as JSON since it mirrors LineItemInput[], not its own relational entity. */
  lines: text('lines_json').notNull(),
  frequency: recurringFrequencyEnum('frequency').notNull(),
  startDate: date('start_date').notNull(),
  nextRunDate: date('next_run_date').notNull(),
  autoSend: boolean('auto_send').notNull().default(false),
  active: boolean('active').notNull().default(true),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  lastRunDate: date('last_run_date'),
  lastCreatedDocId: uuid('last_created_doc_id'),
  lastError: text('last_error'),
});

// ---------------------------------------------------------------------------
// Documents — files uploaded and attached to a specific record (an invoice,
// estimate, customer, product, or payment link). Stored directly in this
// app's own database (base64-encoded) rather than a separate object-storage
// service, so no extra credentials/setup are needed beyond DATABASE_URL.
// Meant for typical supporting documents (contracts, receipts, spec sheets),
// not large media files — see the file-size cap in src/lib/accounting/documents.ts.
// ---------------------------------------------------------------------------
export const documents = pgTable('documents', {
    organizationId: uuid('organization_id').notNull().default(sql`default_org_id()`),
    teamId: uuid('team_id'),
  id: uuid('id').primaryKey().defaultRandom(),
  entityType: documentEntityTypeEnum('entity_type').notNull(),
  // Null means a general document for this entity type, not tied to one record —
  // lets the Documents button work from the tab itself even before any rows exist.
  entityId: uuid('entity_id'),
  fileName: text('file_name').notNull(),
  contentType: text('content_type').notNull(),
  fileSize: integer('file_size').notNull(),
  contentBase64: text('content_base64').notNull(),
  uploadedAt: timestamp('uploaded_at', { withTimezone: true }).notNull().defaultNow(),
});

// ---------------------------------------------------------------------------
// Audit log — a change-history trail for month-end/audit review: what
// changed, the before/after snapshot, and when. There's a single shared
// login for this app (no individual user accounts), so this deliberately
// doesn't try to record "who" — only "what" and "when", which is still real
// value for reviewing what happened to the ledger before period close.
// ---------------------------------------------------------------------------
export const auditLog = pgTable('audit_log', {
    organizationId: uuid('organization_id').notNull().default(sql`default_org_id()`),
    teamId: uuid('team_id'),
  id: uuid('id').primaryKey().defaultRandom(),
  entityType: auditLogEntityTypeEnum('entity_type').notNull(),
  entityId: uuid('entity_id').notNull(),
  action: auditLogActionEnum('action').notNull(),
  before: jsonb('before'),
  after: jsonb('after'),
  /** Who made the change: the signed-in person's id, or null for an API key or a system job. */
  actorId: uuid('actor_id'),
  /** A readable name for who or what made the change, e.g. "Mario Viegas" or "API key: ACE platform". */
  actorLabel: text('actor_label'),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});

// ---------------------------------------------------------------------------
// Trade operations + AI agents (shipments the agents watch, and what they find)
// ---------------------------------------------------------------------------
export const shipmentDirectionEnum = pgEnum('shipment_direction', ['import', 'export']);
export const shipmentStatusEnum = pgEnum('shipment_status', ['open', 'completed', 'cancelled']);
export const agentFindingStatusEnum = pgEnum('agent_finding_status', ['open', 'resolved', 'dismissed']);

export const shipments = pgTable('shipments', {
    organizationId: uuid('organization_id').notNull().default(sql`default_org_id()`),
    teamId: uuid('team_id').default(sql`default_team_id('operations')`),
  id: uuid('id').primaryKey().defaultRandom(),
  reference: text('reference').notNull(),
  customerId: uuid('customer_id').references(() => customers.id),
  direction: shipmentDirectionEnum('direction').notNull().default('import'),
  status: shipmentStatusEnum('status').notNull().default('open'),
  originCountry: text('origin_country'),
  destinationCountry: text('destination_country'),
  shipper: text('shipper'),
  consignee: text('consignee'),
  // Foreign port of loading date for imports, US port of export for exports.
  loadingDate: date('loading_date'),
  arrivalDate: date('arrival_date'),
  isfFiledAt: timestamp('isf_filed_at', { withTimezone: true }),
  entryFiledAt: timestamp('entry_filed_at', { withTimezone: true }),
  eeiFiledAt: timestamp('eei_filed_at', { withTimezone: true }),
  invoicedAt: timestamp('invoiced_at', { withTimezone: true }),
  // Document types on file, e.g. ["commercial_invoice","packing_list"].
  receivedDocs: jsonb('received_docs').$type<string[]>().notNull().default([]),
  declaredValue: numeric('declared_value', { precision: 14, scale: 2 }),
  // Logistics: who is moving it and when the free time on the container ends.
  carrier: text('carrier'),
  containerNo: text('container_no'),
  lastFreeDate: date('last_free_date'),
  deliveredAt: timestamp('delivered_at', { withTimezone: true }),
  ...timestamps,
});

export const shipmentLines = pgTable('shipment_lines', {
    organizationId: uuid('organization_id').notNull().default(sql`default_org_id()`),
    teamId: uuid('team_id').default(sql`default_team_id('operations')`),
  id: uuid('id').primaryKey().defaultRandom(),
  shipmentId: uuid('shipment_id')
    .notNull()
    .references(() => shipments.id, { onDelete: 'cascade' }),
  description: text('description').notNull(),
  htsCode: text('hts_code'),
  quantity: numeric('quantity', { precision: 14, scale: 2 }),
  value: numeric('value', { precision: 14, scale: 2 }),
  eccn: text('eccn'),
  // Cached HTS Oracle suggestion, keyed by a hash of the description so it is
  // only recomputed when the description changes.
  htsSuggestion: jsonb('hts_suggestion').$type<Record<string, unknown> | null>(),
  htsSuggestionKey: text('hts_suggestion_key'),
  ...timestamps,
});

// Timeline of what happened to a shipment, entered by staff or pushed in by a
// carrier / TMS / WMS through /api/integrations/events.
export const shipmentEvents = pgTable('shipment_events', {
    organizationId: uuid('organization_id').notNull().default(sql`default_org_id()`),
    teamId: uuid('team_id').default(sql`default_team_id('operations')`),
  id: uuid('id').primaryKey().defaultRandom(),
  shipmentId: uuid('shipment_id')
    .notNull()
    .references(() => shipments.id, { onDelete: 'cascade' }),
  type: text('type').notNull(),
  location: text('location'),
  note: text('note'),
  source: text('source').notNull().default('manual'),
  occurredAt: timestamp('occurred_at', { withTimezone: true }).notNull().defaultNow(),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});

// Warehouse receipt for a shipment: what was expected, what arrived, where it
// sits, and the storage terms used to bill after the free days.
export const warehouseReceipts = pgTable('warehouse_receipts', {
    organizationId: uuid('organization_id').notNull().default(sql`default_org_id()`),
    teamId: uuid('team_id').default(sql`default_team_id('operations')`),
  id: uuid('id').primaryKey().defaultRandom(),
  shipmentId: uuid('shipment_id')
    .notNull()
    .unique()
    .references(() => shipments.id, { onDelete: 'cascade' }),
  binLocation: text('bin_location'),
  expectedPieces: integer('expected_pieces'),
  receivedPieces: integer('received_pieces'),
  damagedPieces: integer('damaged_pieces').notNull().default(0),
  receivedAt: timestamp('received_at', { withTimezone: true }),
  releasedAt: timestamp('released_at', { withTimezone: true }),
  freeDays: integer('free_days').notNull().default(5),
  dailyRate: numeric('daily_rate', { precision: 10, scale: 2 }),
  storageBilledAt: timestamp('storage_billed_at', { withTimezone: true }),
  ...timestamps,
});

export const restrictedParties = pgTable('restricted_parties', {
    organizationId: uuid('organization_id').notNull().default(sql`default_org_id()`),
    teamId: uuid('team_id').default(sql`default_team_id('operations')`),
  id: uuid('id').primaryKey().defaultRandom(),
  name: text('name').notNull(),
  listName: text('list_name').notNull().default('Internal'),
  ...timestamps,
});

export const agentFindings = pgTable('agent_findings', {
    organizationId: uuid('organization_id').notNull().default(sql`default_org_id()`),
    teamId: uuid('team_id').default(sql`default_team_id('operations')`),
  id: uuid('id').primaryKey().defaultRandom(),
  agent: text('agent').notNull(),
  severity: text('severity').notNull(),
  title: text('title').notNull(),
  detail: text('detail').notNull(),
  shipmentId: uuid('shipment_id').references(() => shipments.id, { onDelete: 'cascade' }),
  // Stable key so a repeat run updates the same finding instead of duplicating it.
  dedupeKey: text('dedupe_key').notNull(),
  // Which team owns the follow-up: customs, compliance, shipping, logistics, warehouse or accounts.
  department: text('department').notNull().default('customs'),
  // Optional one-click action, e.g. { type: 'apply_hts', lineId, htsCode } or { type: 'link', href }.
  action: jsonb('action').$type<Record<string, string> | null>(),
  status: agentFindingStatusEnum('status').notNull().default('open'),
  ...timestamps,
}, (t) => [uniqueIndex('agent_findings_dedupe_key_unique').on(t.organizationId, t.dedupeKey)]);

export const agentRuns = pgTable('agent_runs', {
    organizationId: uuid('organization_id').notNull().default(sql`default_org_id()`),
    teamId: uuid('team_id').default(sql`default_team_id('operations')`),
  id: uuid('id').primaryKey().defaultRandom(),
  agent: text('agent').notNull(),
  startedAt: timestamp('started_at', { withTimezone: true }).notNull().defaultNow(),
  finishedAt: timestamp('finished_at', { withTimezone: true }),
  findingsCount: integer('findings_count').notNull().default(0),
  error: text('error'),
});

// ---------------------------------------------------------------------------
// Customer service desk: order intake, customer service, order processing and
// shipping processing. Agents move orders along and log everything they do.
// ---------------------------------------------------------------------------
export const orderStatusEnum = pgEnum('order_status', [
  'received',
  'parsing',
  'needs_review',
  'confirmed',
  'on_hold',
  'processing',
  'ready_to_ship',
  'shipped',
  'delivered',
  'cancelled',
]);
export const serviceMessageStatusEnum = pgEnum('service_message_status', [
  'open',
  'handling',
  'auto_replied',
  'awaiting_approval',
  'escalated',
  'closed',
]);

export const orders = pgTable('orders', {
    organizationId: uuid('organization_id').notNull().default(sql`default_org_id()`),
    teamId: uuid('team_id').default(sql`default_team_id('operations')`),
  id: uuid('id').primaryKey().defaultRandom(),
  orderNumber: text('order_number').notNull(),
  channel: text('channel').notNull().default('manual'),
  status: orderStatusEnum('status').notNull().default('received'),
  customerId: uuid('customer_id').references(() => customers.id),
  customerName: text('customer_name'),
  customerEmail: text('customer_email'),
  poNumber: text('po_number'),
  shipLine1: text('ship_line1'),
  shipCity: text('ship_city'),
  shipRegion: text('ship_region'),
  shipPostal: text('ship_postal'),
  shipCountry: text('ship_country'),
  // The original message or payload, kept so a person can check the agent's reading.
  rawText: text('raw_text'),
  currency: text('currency').notNull().default('USD'),
  total: numeric('total', { precision: 14, scale: 2 }),
  // Why the order is waiting on a person or on stock.
  holdReason: text('hold_reason'),
  shippingMethod: text('shipping_method'),
  shipByDate: date('ship_by_date'),
  carrier: text('carrier'),
  trackingNo: text('tracking_no'),
  shippedAt: timestamp('shipped_at', { withTimezone: true }),
  deliveredAt: timestamp('delivered_at', { withTimezone: true }),
  ...timestamps,
}, (t) => [uniqueIndex('orders_order_number_unique').on(t.organizationId, t.orderNumber)]);

export const orderLines = pgTable('order_lines', {
    organizationId: uuid('organization_id').notNull().default(sql`default_org_id()`),
    teamId: uuid('team_id').default(sql`default_team_id('operations')`),
  id: uuid('id').primaryKey().defaultRandom(),
  orderId: uuid('order_id')
    .notNull()
    .references(() => orders.id, { onDelete: 'cascade' }),
  sku: text('sku'),
  description: text('description').notNull(),
  quantity: integer('quantity').notNull().default(1),
  unitPrice: numeric('unit_price', { precision: 14, scale: 2 }),
  productId: uuid('product_id').references(() => products.id),
  // Set once stock has been taken for this line, so a cancel can give it back.
  reservedQty: integer('reserved_qty').notNull().default(0),
});

export const serviceMessages = pgTable('service_messages', {
    organizationId: uuid('organization_id').notNull().default(sql`default_org_id()`),
    teamId: uuid('team_id').default(sql`default_team_id('operations')`),
  id: uuid('id').primaryKey().defaultRandom(),
  orderId: uuid('order_id').references(() => orders.id, { onDelete: 'set null' }),
  fromEmail: text('from_email').notNull(),
  subject: text('subject'),
  body: text('body').notNull(),
  channel: text('channel').notNull().default('manual'),
  intent: text('intent'),
  status: serviceMessageStatusEnum('status').notNull().default('open'),
  replyDraft: text('reply_draft'),
  repliedAt: timestamp('replied_at', { withTimezone: true }),
  handledBy: text('handled_by'),
  // Why the agent did not answer on its own.
  escalationReason: text('escalation_reason'),
  ...timestamps,
});

export const orderEvents = pgTable('order_events', {
    organizationId: uuid('organization_id').notNull().default(sql`default_org_id()`),
    teamId: uuid('team_id').default(sql`default_team_id('operations')`),
  id: uuid('id').primaryKey().defaultRandom(),
  orderId: uuid('order_id').references(() => orders.id, { onDelete: 'cascade' }),
  messageId: uuid('message_id').references(() => serviceMessages.id, { onDelete: 'cascade' }),
  agent: text('agent').notNull(),
  action: text('action').notNull(),
  detail: text('detail'),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});

// ---------------------------------------------------------------------------
// Reference data pulled from public sources: the USITC Harmonized Tariff
// Schedule and the trade.gov Consolidated Screening List.
// ---------------------------------------------------------------------------
export const referenceSyncs = pgTable('reference_syncs', {
  id: uuid('id').primaryKey().defaultRandom(),
  dataset: text('dataset').notNull(),
  syncedAt: timestamp('synced_at', { withTimezone: true }).notNull().defaultNow(),
  rowCount: integer('row_count').notNull().default(0),
  error: text('error'),
});

export const htsCodes = pgTable('hts_codes', {
  htsno: text('htsno').primaryKey(),
  indent: integer('indent').notNull(),
  description: text('description').notNull(),
  // Parent descriptions joined, so a line like "Other" still says what it is other than.
  path: text('path').notNull(),
  // The general duty rate, taken from the nearest line above that states one.
  general: text('general'),
  special: text('special'),
  other: text('other'),
  units: jsonb('units').$type<string[]>().notNull().default([]),
  chapter: integer('chapter').notNull(),
});

export const screeningEntries = pgTable('screening_entries', {
  id: text('id').primaryKey(),
  source: text('source').notNull(),
  type: text('type'),
  name: text('name').notNull(),
  altNames: jsonb('alt_names').$type<string[]>().notNull().default([]),
  programs: text('programs'),
});

// Documents read by DocuPilot. The file itself is not kept, only what was read from it.
export const shipmentDocuments = pgTable('shipment_documents', {
    organizationId: uuid('organization_id').notNull().default(sql`default_org_id()`),
    teamId: uuid('team_id').default(sql`default_team_id('operations')`),
  id: uuid('id').primaryKey().defaultRandom(),
  shipmentId: uuid('shipment_id')
    .notNull()
    .references(() => shipments.id, { onDelete: 'cascade' }),
  docType: text('doc_type').notNull().default('commercial_invoice'),
  fileName: text('file_name'),
  extracted: jsonb('extracted').$type<Record<string, unknown>>().notNull(),
  status: text('status').notNull().default('extracted'),
  ...timestamps,
});

// ---------------------------------------------------------------------------
// RFQ-to-quote. An incoming request for quote is read, costed against the
// shop's own rules, and held for an estimator to approve before anything goes out.
// ---------------------------------------------------------------------------
export const rfqStatusEnum = pgEnum('rfq_status', [
  'estimator_review',
  'approved',
  'returned',
  'declined',
  'won',
  'lost',
]);

// One row: the shop's pricing policy.
export const quoteSettings = pgTable('quote_settings', {
    organizationId: uuid('organization_id').notNull().default(sql`default_org_id()`),
    teamId: uuid('team_id').default(sql`default_team_id('sales')`),
  id: integer('id').default(1).notNull(),
  targetMarginPct: numeric('target_margin_pct', { precision: 6, scale: 2 }).notNull().default('28'),
  overheadPct: numeric('overhead_pct', { precision: 6, scale: 2 }).notNull().default('12'),
  scrapPct: numeric('scrap_pct', { precision: 6, scale: 2 }).notNull().default('5'),
  // A material price older than this many days is flagged as stale.
  priceStaleDays: integer('price_stale_days').notNull().default(30),
  // Fewest days the shop needs between receiving an order and shipping it.
  minLeadDays: integer('min_lead_days').notNull().default(10),
  quoteValidDays: integer('quote_valid_days').notNull().default(30),
  // Certifications the shop actually holds, e.g. ISO 9001:2015, AS9100D.
  certifications: jsonb('certifications').$type<string[]>().notNull().default([]),
  ...timestamps,
}, (t) => [primaryKey({ columns: [t.organizationId, t.id] })]);

export const materialPrices = pgTable('material_prices', {
    organizationId: uuid('organization_id').notNull().default(sql`default_org_id()`),
    teamId: uuid('team_id').default(sql`default_team_id('sales')`),
  id: uuid('id').primaryKey().defaultRandom(),
  material: text('material').notNull(),
  vendor: text('vendor').notNull(),
  price: numeric('price', { precision: 14, scale: 4 }).notNull(),
  unit: text('unit').notNull().default('LB'),
  priceDate: date('price_date').notNull(),
  notes: text('notes'),
  ...timestamps,
});

// How the shop routes work: what an operation costs in setup and run time.
export const routingRules = pgTable('routing_rules', {
    organizationId: uuid('organization_id').notNull().default(sql`default_org_id()`),
    teamId: uuid('team_id').default(sql`default_team_id('sales')`),
  id: uuid('id').primaryKey().defaultRandom(),
  operation: text('operation').notNull(),
  keywords: jsonb('keywords').$type<string[]>().notNull().default([]),
  setupHours: numeric('setup_hours', { precision: 8, scale: 2 }).notNull().default('0'),
  runMinutes: numeric('run_minutes', { precision: 8, scale: 2 }).notNull().default('0'),
  ratePerHour: numeric('rate_per_hour', { precision: 10, scale: 2 }).notNull().default('0'),
  notes: text('notes'),
  ...timestamps,
});

// Job history the quoting engine learns from.
export const priorJobs = pgTable('prior_jobs', {
    organizationId: uuid('organization_id').notNull().default(sql`default_org_id()`),
    teamId: uuid('team_id').default(sql`default_team_id('sales')`),
  id: uuid('id').primaryKey().defaultRandom(),
  partNumber: text('part_number'),
  description: text('description').notNull(),
  customerName: text('customer_name'),
  material: text('material'),
  operations: jsonb('operations').$type<string[]>().notNull().default([]),
  qty: integer('qty').notNull().default(1),
  laborHoursPerPart: numeric('labor_hours_per_part', { precision: 10, scale: 4 }),
  materialCostPerPart: numeric('material_cost_per_part', { precision: 14, scale: 4 }),
  unitPrice: numeric('unit_price', { precision: 14, scale: 4 }),
  completedOn: date('completed_on'),
  ...timestamps,
});

export const rfqs = pgTable('rfqs', {
    organizationId: uuid('organization_id').notNull().default(sql`default_org_id()`),
    teamId: uuid('team_id').default(sql`default_team_id('sales')`),
  id: uuid('id').primaryKey().defaultRandom(),
  rfqNumber: text('rfq_number').notNull(),
  customerId: uuid('customer_id').references(() => customers.id),
  customerName: text('customer_name').notNull(),
  contactEmail: text('contact_email'),
  subject: text('subject'),
  source: text('source').notNull().default('manual'),
  status: rfqStatusEnum('status').notNull().default('estimator_review'),
  receivedAt: timestamp('received_at', { withTimezone: true }).notNull().defaultNow(),
  dueDate: date('due_date'),
  rawText: text('raw_text'),
  certifications: jsonb('certifications').$type<string[]>().notNull().default([]),
  // Blank means "use the shop's target margin".
  targetMarginPct: numeric('target_margin_pct', { precision: 6, scale: 2 }),
  costTotal: numeric('cost_total', { precision: 14, scale: 2 }).notNull().default('0'),
  priceTotal: numeric('price_total', { precision: 14, scale: 2 }).notNull().default('0'),
  flags: jsonb('flags').$type<unknown[]>().notNull().default([]),
  estimatorNotes: text('estimator_notes'),
  approvedAt: timestamp('approved_at', { withTimezone: true }),
  estimateId: uuid('estimate_id'),
  ...timestamps,
});

export const rfqFiles = pgTable('rfq_files', {
    organizationId: uuid('organization_id').notNull().default(sql`default_org_id()`),
    teamId: uuid('team_id').default(sql`default_team_id('sales')`),
  id: uuid('id').primaryKey().defaultRandom(),
  rfqId: uuid('rfq_id')
    .notNull()
    .references(() => rfqs.id, { onDelete: 'cascade' }),
  fileName: text('file_name').notNull(),
  contentType: text('content_type').notNull().default('application/octet-stream'),
  fileSize: integer('file_size').notNull(),
  kind: text('kind').notNull().default('other'),
  contentBase64: text('content_base64').notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});

export const rfqParts = pgTable('rfq_parts', {
    organizationId: uuid('organization_id').notNull().default(sql`default_org_id()`),
    teamId: uuid('team_id').default(sql`default_team_id('sales')`),
  id: uuid('id').primaryKey().defaultRandom(),
  rfqId: uuid('rfq_id')
    .notNull()
    .references(() => rfqs.id, { onDelete: 'cascade' }),
  lineNumber: integer('line_number').notNull(),
  partNumber: text('part_number'),
  description: text('description').notNull(),
  material: text('material'),
  qty: integer('qty').notNull().default(1),
  operations: jsonb('operations').$type<string[]>().notNull().default([]),
  // Finished weight per part in pounds. Raw stock is worked out from it plus scrap.
  weightLb: numeric('weight_lb', { precision: 12, scale: 4 }),
  finish: text('finish'),
  notes: text('notes'),
  // The computed breakdown the estimator reviews (see src/lib/quoting/costing.ts).
  costing: jsonb('costing').$type<Record<string, unknown>>().notNull().default({}),
  unitCost: numeric('unit_cost', { precision: 14, scale: 4 }).notNull().default('0'),
  unitPrice: numeric('unit_price', { precision: 14, scale: 4 }).notNull().default('0'),
});

// ---------------------------------------------------------------------------
// AI bookkeeping — statement lines the copilot reads, matches and categorizes.
// Nothing here changes the books until a person approves a line (or a rule the
// person chose to auto-post fires); posting creates an ordinary Expense.
// ---------------------------------------------------------------------------
export const bankTxnStatusEnum = pgEnum('bank_txn_status', ['new', 'matched', 'review', 'posting', 'posted', 'ignored']);

export const bankTransactions = pgTable(
  'bank_transactions',
  {
    organizationId: uuid('organization_id').notNull().default(sql`default_org_id()`),
    teamId: uuid('team_id'),
    id: uuid('id').primaryKey().defaultRandom(),
    accountId: uuid('account_id')
      .notNull()
      .references(() => accounts.id),
    txnDate: date('txn_date').notNull(),
    description: text('description').notNull(),
    // Signed like a bank statement: money out is negative.
    amount: numeric('amount', { precision: 14, scale: 2 }).notNull(),
    // Lets the same statement be uploaded twice without duplicating lines.
    fingerprint: text('fingerprint').notNull(),
    merchantKey: text('merchant_key').notNull(),
    status: bankTxnStatusEnum('status').notNull().default('new'),
    suggestedAccountId: uuid('suggested_account_id').references(() => accounts.id),
    suggestedVendorId: uuid('suggested_vendor_id').references(() => vendors.id),
    confidence: integer('confidence'),
    // rule | history | ai
    source: text('source'),
    reason: text('reason'),
    matchedRef: text('matched_ref'),
    postedAccountId: uuid('posted_account_id').references(() => accounts.id),
    postedExpenseId: uuid('posted_expense_id').references(() => expenses.id, { onDelete: 'set null' }),
    ...timestamps,
  },
  (t) => [
    uniqueIndex('bank_transactions_fingerprint_idx').on(t.accountId, t.fingerprint),
    index('bank_transactions_status_idx').on(t.status),
    index('bank_transactions_merchant_idx').on(t.merchantKey),
  ],
);

export const bookkeepingRules = pgTable('bookkeeping_rules', {
    organizationId: uuid('organization_id').notNull().default(sql`default_org_id()`),
    teamId: uuid('team_id'),
  id: uuid('id').primaryKey().defaultRandom(),
  // Matched against the cleaned-up description, case-insensitively.
  pattern: text('pattern').notNull(),
  accountId: uuid('account_id')
    .notNull()
    .references(() => accounts.id),
  vendorId: uuid('vendor_id').references(() => vendors.id),
  // Off by default: the line still waits for a person. On means "post it without asking".
  autoPost: boolean('auto_post').notNull().default(false),
  hits: integer('hits').notNull().default(0),
  ...timestamps,
});

// ---------------------------------------------------------------------------
// Tax preparation. One row per return being prepared. Only the answers to the interview are stored;
// the amounts are recalculated from them, so a change to the tax tables never leaves a stale figure.
// Social Security and Social Insurance numbers are deliberately never collected here.
// ---------------------------------------------------------------------------
export const taxCountryEnum = pgEnum('tax_country', ['US', 'CA']);
export const taxReturnStatusEnum = pgEnum('tax_return_status', ['draft', 'ready']);

export const taxReturns = pgTable(
  'tax_returns',
  {
    organizationId: uuid('organization_id').notNull().default(sql`default_org_id()`),
    teamId: uuid('team_id'),
    id: uuid('id').primaryKey().defaultRandom(),
    country: taxCountryEnum('country').notNull(),
    taxYear: integer('tax_year').notNull(),
    /** What the return is called in the list, e.g. "Jane Doe" or "Acme Ltd owner". */
    title: text('title').notNull(),
    status: taxReturnStatusEnum('status').notNull().default('draft'),
    inputs: jsonb('inputs').$type<Record<string, number | string | boolean>>().notNull().default({}),
    ...timestamps,
  },
  (t) => [index('ix_tax_returns_updated_at').on(t.updatedAt)],
);

// ---------------------------------------------------------------------------
// Files library. One row per uploaded file. The bytes live in object storage when it is set up (the browser sends
// and fetches them directly, so the app server never carries them and this table stays small). Without storage,
// small files are kept in `content_base64` so the tab still works. `status` is 'pending' from the moment an upload
// is started until the browser confirms it finished.
// ---------------------------------------------------------------------------
export const fileStatusEnum = pgEnum('file_status', ['pending', 'ready']);

export const files = pgTable(
  'files',
  {
    organizationId: uuid('organization_id').notNull().default(sql`default_org_id()`),
    teamId: uuid('team_id'),
    id: uuid('id').primaryKey().defaultRandom(),
    name: text('name').notNull(),
    contentType: text('content_type').notNull(),
    size: integer('size').notNull(),
    /** Where the bytes are: 'storage' (object storage) or 'database' (the fallback). */
    store: text('store').notNull().default('storage'),
    storageKey: text('storage_key'),
    contentBase64: text('content_base64'),
    /** A short free-text label to group files by, e.g. "Customs", "Receipts". */
    label: text('label'),
    status: fileStatusEnum('status').notNull().default('pending'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index('ix_files_created_at').on(t.createdAt), index('ix_files_status').on(t.status)],
);

// ---------------------------------------------------------------------------
// Time & attendance and scheduling. A time entry is one stretch of work (clock in, clock out, minutes of meal
// break). work_date is the facility's calendar date for the shift start, so an overnight shift stays on one day.
// Shifts are the plan; time entries are what happened. The Payroll Based Journal report is built from approved
// time entries only, never from the schedule.
// ---------------------------------------------------------------------------
export const timeEntries = pgTable(
  'time_entries',
  {
    organizationId: uuid('organization_id').notNull().default(sql`default_org_id()`),
    teamId: uuid('team_id').default(sql`default_team_id('people')`),
    id: uuid('id').primaryKey().defaultRandom(),
    employeeId: uuid('employee_id')
      .notNull()
      .references(() => payrollEmployees.id),
    workDate: date('work_date').notNull(),
    clockIn: timestamp('clock_in', { withTimezone: true }).notNull(),
    /** Null while the person is still clocked in. */
    clockOut: timestamp('clock_out', { withTimezone: true }),
    mealMinutes: integer('meal_minutes').notNull().default(0),
    /** PBJ job title code worked this shift, when it differs from the person's usual one. */
    jobTitleCode: integer('job_title_code'),
    /** 'clock' (staff clocked in themselves) or 'manual' (entered or corrected by a manager). */
    source: text('source').notNull().default('manual'),
    approved: boolean('approved').notNull().default(false),
    note: text('note'),
    ...timestamps,
  },
  (t) => [
    index('ix_time_entries_employee_date').on(t.employeeId, t.workDate),
    index('ix_time_entries_work_date').on(t.workDate),
    // A person can only be clocked in once: two taps at the same moment cannot open two shifts.
    uniqueIndex('ux_time_entries_one_open').on(t.employeeId).where(sql`${t.clockOut} is null`),
  ],
);

export const shifts = pgTable(
  'shifts',
  {
    organizationId: uuid('organization_id').notNull().default(sql`default_org_id()`),
    teamId: uuid('team_id').default(sql`default_team_id('people')`),
    id: uuid('id').primaryKey().defaultRandom(),
    /** Null is an open shift nobody has taken yet. */
    employeeId: uuid('employee_id').references(() => payrollEmployees.id),
    shiftDate: date('shift_date').notNull(),
    startTime: time('start_time').notNull(),
    /** At or before start_time means the shift ends the next day. */
    endTime: time('end_time').notNull(),
    jobTitleCode: integer('job_title_code'),
    location: text('location'),
    note: text('note'),
    ...timestamps,
  },
  (t) => [index('ix_shifts_date').on(t.shiftDate), index('ix_shifts_employee_date').on(t.employeeId, t.shiftDate)],
);

export const timeOffRequests = pgTable(
  'time_off_requests',
  {
    organizationId: uuid('organization_id').notNull().default(sql`default_org_id()`),
    teamId: uuid('team_id').default(sql`default_team_id('people')`),
    id: uuid('id').primaryKey().defaultRandom(),
    employeeId: uuid('employee_id')
      .notNull()
      .references(() => payrollEmployees.id),
    startDate: date('start_date').notNull(),
    endDate: date('end_date').notNull(),
    /** vacation, sick, personal or other. */
    kind: text('kind').notNull().default('vacation'),
    /** pending, approved or denied. */
    status: text('status').notNull().default('pending'),
    note: text('note'),
    ...timestamps,
  },
  (t) => [index('ix_time_off_dates').on(t.startDate, t.endDate)],
);

/** One row (id 1): the facility details the Payroll Based Journal file needs, and the meal break rule. */
export const workforceSettings = pgTable('workforce_settings', {
    organizationId: uuid('organization_id').notNull().default(sql`default_org_id()`),
    teamId: uuid('team_id').default(sql`default_team_id('people')`),
  id: integer('id').default(1).notNull(),
  /** CMS certification number (CCN), used as facilityId in the PBJ file. */
  facilityId: text('facility_id'),
  stateCode: text('state_code'),
  /** IANA time zone of the facility, used to turn clock times into the facility's calendar day. */
  timezone: text('timezone').notNull().default('America/New_York'),
  /** Minutes taken off every shift of at least meal_threshold_hours, or the real meal break if longer. */
  mealDeductMinutes: integer('meal_deduct_minutes').notNull().default(30),
  mealThresholdHours: numeric('meal_threshold_hours', { precision: 4, scale: 2 }).notNull().default('6'),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
}, (t) => [primaryKey({ columns: [t.organizationId, t.id] })]);

// ---------------------------------------------------------------------------
// Payroll runs. A run pays a set of employees for a pay period. Items hold every figure on the pay stub, stored as
// calculated when the run was finalized, so a stub never changes after the fact. A finalized run posts one journal
// entry (wages and employer taxes in; net pay, tax liabilities and deductions out).
// ---------------------------------------------------------------------------
export const payrollProfiles = pgTable('payroll_profiles', {
    organizationId: uuid('organization_id').notNull().default(sql`default_org_id()`),
    teamId: uuid('team_id').default(sql`default_team_id('people')`),
  employeeId: uuid('employee_id')
    .primaryKey()
    .references(() => payrollEmployees.id),
  /** single, married (filing jointly) or head (of household), from Form W-4 Step 1(c). */
  filingStatus: text('filing_status').notNull().default('single'),
  step2Checked: boolean('step2_checked').notNull().default(false),
  /** Form W-4 Step 3 (yearly), 4(a) and 4(b) (yearly), 4(c) (each pay period). */
  credits: numeric('credits', { precision: 14, scale: 2 }).notNull().default('0'),
  otherIncome: numeric('other_income', { precision: 14, scale: 2 }).notNull().default('0'),
  deductions: numeric('deductions', { precision: 14, scale: 2 }).notNull().default('0'),
  extraWithholding: numeric('extra_withholding', { precision: 14, scale: 2 }).notNull().default('0'),
  exempt: boolean('exempt').notNull().default(false),
  stateCode: text('state_code'),
  /** What the state form says to hold back: a percent of wages and/or a fixed amount each pay period. */
  statePercent: numeric('state_percent', { precision: 6, scale: 3 }).notNull().default('0'),
  stateFixed: numeric('state_fixed', { precision: 14, scale: 2 }).notNull().default('0'),
  /** Per pay period. */
  pretaxBenefits: numeric('pretax_benefits', { precision: 14, scale: 2 }).notNull().default('0'),
  pretaxRetirement: numeric('pretax_retirement', { precision: 14, scale: 2 }).notNull().default('0'),
  afterTax: numeric('after_tax', { precision: 14, scale: 2 }).notNull().default('0'),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
});

/** One row (id 1): which accounts payroll posts to, and the employer's state unemployment rate. */
export const payrollSettings = pgTable('payroll_settings', {
    organizationId: uuid('organization_id').notNull().default(sql`default_org_id()`),
    teamId: uuid('team_id').default(sql`default_team_id('people')`),
  id: integer('id').default(1).notNull(),
  frequency: text('frequency').notNull().default('biweekly'),
  wagesAccountId: uuid('wages_account_id').references(() => accounts.id),
  employerTaxAccountId: uuid('employer_tax_account_id').references(() => accounts.id),
  taxPayableAccountId: uuid('tax_payable_account_id').references(() => accounts.id),
  deductionsPayableAccountId: uuid('deductions_payable_account_id').references(() => accounts.id),
  payFromAccountId: uuid('pay_from_account_id').references(() => accounts.id),
  /** State unemployment: the employer's rate in percent and the state's wage base per employee per year. */
  sutaRate: numeric('suta_rate', { precision: 6, scale: 3 }).notNull().default('0'),
  sutaWageBase: numeric('suta_wage_base', { precision: 14, scale: 2 }).notNull().default('0'),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
}, (t) => [primaryKey({ columns: [t.organizationId, t.id] })]);

export const payRuns = pgTable(
  'pay_runs',
  {
    organizationId: uuid('organization_id').notNull().default(sql`default_org_id()`),
    teamId: uuid('team_id').default(sql`default_team_id('people')`),
    id: uuid('id').primaryKey().defaultRandom(),
    periodStart: date('period_start').notNull(),
    periodEnd: date('period_end').notNull(),
    payDate: date('pay_date').notNull(),
    frequency: text('frequency').notNull(),
    /** draft, final or void. */
    status: text('status').notNull().default('draft'),
    journalEntryId: uuid('journal_entry_id').references(() => journalEntries.id),
    reversalEntryId: uuid('reversal_entry_id').references(() => journalEntries.id),
    note: text('note'),
    finalizedAt: timestamp('finalized_at', { withTimezone: true }),
    ...timestamps,
  },
  (t) => [index('ix_pay_runs_pay_date').on(t.payDate)],
);

export const payRunItems = pgTable(
  'pay_run_items',
  {
    organizationId: uuid('organization_id').notNull().default(sql`default_org_id()`),
    teamId: uuid('team_id').default(sql`default_team_id('people')`),
    id: uuid('id').primaryKey().defaultRandom(),
    runId: uuid('run_id')
      .notNull()
      .references(() => payRuns.id, { onDelete: 'cascade' }),
    employeeId: uuid('employee_id')
      .notNull()
      .references(() => payrollEmployees.id),
    kind: text('kind').notNull(),
    rate: numeric('rate', { precision: 14, scale: 2 }).notNull(),
    regularHours: numeric('regular_hours', { precision: 8, scale: 2 }).notNull().default('0'),
    overtimeHours: numeric('overtime_hours', { precision: 8, scale: 2 }).notNull().default('0'),
    regularPay: numeric('regular_pay', { precision: 14, scale: 2 }).notNull().default('0'),
    overtimePay: numeric('overtime_pay', { precision: 14, scale: 2 }).notNull().default('0'),
    extraPay: numeric('extra_pay', { precision: 14, scale: 2 }).notNull().default('0'),
    gross: numeric('gross', { precision: 14, scale: 2 }).notNull().default('0'),
    pretaxBenefits: numeric('pretax_benefits', { precision: 14, scale: 2 }).notNull().default('0'),
    pretaxRetirement: numeric('pretax_retirement', { precision: 14, scale: 2 }).notNull().default('0'),
    afterTax: numeric('after_tax', { precision: 14, scale: 2 }).notNull().default('0'),
    federal: numeric('federal', { precision: 14, scale: 2 }).notNull().default('0'),
    socialSecurity: numeric('social_security', { precision: 14, scale: 2 }).notNull().default('0'),
    medicare: numeric('medicare', { precision: 14, scale: 2 }).notNull().default('0'),
    additionalMedicare: numeric('additional_medicare', { precision: 14, scale: 2 }).notNull().default('0'),
    state: numeric('state', { precision: 14, scale: 2 }).notNull().default('0'),
    net: numeric('net', { precision: 14, scale: 2 }).notNull().default('0'),
    employerSocialSecurity: numeric('employer_social_security', { precision: 14, scale: 2 }).notNull().default('0'),
    employerMedicare: numeric('employer_medicare', { precision: 14, scale: 2 }).notNull().default('0'),
    futa: numeric('futa', { precision: 14, scale: 2 }).notNull().default('0'),
    suta: numeric('suta', { precision: 14, scale: 2 }).notNull().default('0'),
    /** Wages that count for Social Security, Medicare, FUTA and state unemployment (after Section 125 benefits). */
    ficaWages: numeric('fica_wages', { precision: 14, scale: 2 }).notNull().default('0'),
    note: text('note'),
  },
  (t) => [uniqueIndex('ux_pay_run_items_run_employee').on(t.runId, t.employeeId), index('ix_pay_run_items_employee').on(t.employeeId)],
);

// ---------------------------------------------------------------------------
// CRM: contacts and leads, deals moving through pipeline stages, and an activity log (calls, emails, meetings, notes,
// tasks, and the changes the system records itself). People have no logins here, so owners and actors are plain names.
// ---------------------------------------------------------------------------
export const crmContacts = pgTable(
  'crm_contacts',
  {
    organizationId: uuid('organization_id').notNull().default(sql`default_org_id()`),
    teamId: uuid('team_id').default(sql`default_team_id('sales')`),
    id: uuid('id').primaryKey().defaultRandom(),
    name: text('name').notNull(),
    company: text('company'),
    jobTitle: text('job_title'),
    email: text('email'),
    phone: text('phone'),
    /** Where the lead came from: website, referral, event, cold outreach, other. */
    source: text('source').notNull().default('other'),
    /** lead, qualified, customer or archived. */
    status: text('status').notNull().default('lead'),
    owner: text('owner'),
    /** Which of the group's businesses this person belongs to (a key from the CRM model); null until tagged. */
    business: text('business'),
    /** Set once the contact is also a customer on the books. */
    customerId: uuid('customer_id').references(() => customers.id),
    notes: text('notes'),
    /** How often to follow up, in days (7 = weekly). Null means no regular follow-up. */
    followUpDays: integer('follow_up_days'),
    /** How often this customer reorders, in days (90 = every three months). The next reorder is due that long after their last won deal. Null means no schedule. */
    reorderDays: integer('reorder_days'),
    /** Set when the person asked to stop (for example replied "unsubscribe"): no email drafts are made for them. */
    doNotContact: boolean('do_not_contact').notNull().default(false),
    /** The last call, email, text, meeting or note with them, in either direction. */
    lastContactAt: timestamp('last_contact_at', { withTimezone: true }),
    ...timestamps,
  },
  (t) => [index('ix_crm_contacts_status').on(t.status), index('ix_crm_contacts_customer').on(t.customerId)],
);

export const crmDeals = pgTable(
  'crm_deals',
  {
    organizationId: uuid('organization_id').notNull().default(sql`default_org_id()`),
    teamId: uuid('team_id').default(sql`default_team_id('sales')`),
    id: uuid('id').primaryKey().defaultRandom(),
    title: text('title').notNull(),
    contactId: uuid('contact_id').references(() => crmContacts.id, { onDelete: 'set null' }),
    customerId: uuid('customer_id').references(() => customers.id),
    /** The draft invoice made when the deal was won, so winning it twice never bills twice. */
    invoiceId: uuid('invoice_id').references(() => invoices.id, { onDelete: 'set null' }),
    value: numeric('value', { precision: 14, scale: 2 }).notNull().default('0'),
    currency: text('currency').notNull().default('USD'),
    /** lead, qualified, proposal, negotiation, won or lost. */
    stage: text('stage').notNull().default('lead'),
    expectedClose: date('expected_close'),
    owner: text('owner'),
    /** Which of the group's businesses this deal is for; null until tagged. */
    business: text('business'),
    source: text('source').notNull().default('other'),
    lostReason: text('lost_reason'),
    /** When the deal was won or lost; null while it is open. */
    closedAt: timestamp('closed_at', { withTimezone: true }),
    notes: text('notes'),
    ...timestamps,
  },
  (t) => [index('ix_crm_deals_stage').on(t.stage), index('ix_crm_deals_contact').on(t.contactId), index('ix_crm_deals_updated').on(t.updatedAt)],
);

export const crmActivities = pgTable(
  'crm_activities',
  {
    organizationId: uuid('organization_id').notNull().default(sql`default_org_id()`),
    teamId: uuid('team_id').default(sql`default_team_id('sales')`),
    id: uuid('id').primaryKey().defaultRandom(),
    dealId: uuid('deal_id').references(() => crmDeals.id, { onDelete: 'cascade' }),
    contactId: uuid('contact_id').references(() => crmContacts.id, { onDelete: 'cascade' }),
    /** call, email, meeting, note, task, or a system entry: created, stage, won, lost, customer. */
    kind: text('kind').notNull(),
    summary: text('summary').notNull(),
    detail: text('detail'),
    /** For calls and meetings: how long it ran. */
    durationSeconds: integer('duration_seconds'),
    /** For tasks: when it is due, and when it was done. */
    dueAt: timestamp('due_at', { withTimezone: true }),
    doneAt: timestamp('done_at', { withTimezone: true }),
    actor: text('actor').notNull().default('Office team'),
    /** How it travelled: email, sms, call, whatsapp or web. Null for notes, tasks and system entries. */
    channel: text('channel'),
    /** 'in' (received) or 'out' (sent or made by us). */
    direction: text('direction'),
    /** The sender's own id for a received message or call, so the same one is never recorded twice. */
    externalId: text('external_id'),
    /** When an agent last read this received message and decided what to do about it. */
    triagedAt: timestamp('triaged_at', { withTimezone: true }),
    /** What reading the message found (intent, urgency, sentiment, summary and whether Claude or the plain rules read it). */
    triage: jsonb('triage'),
    /** 0 to 100: how soon this needs a person's attention. Set when the message is triaged. */
    priority: integer('priority'),
    ...timestamps,
  },
  (t) => [
    uniqueIndex('ux_crm_activities_external').on(t.organizationId, t.externalId).where(sql`external_id is not null`),
    index('ix_crm_activities_deal').on(t.dealId),
    index('ix_crm_activities_contact').on(t.contactId),
    index('ix_crm_activities_created').on(t.createdAt),
    index('ix_crm_activities_updated').on(t.updatedAt),
  ],
);

/** Messages the CRM agents have written for a person to read, edit and send. Nothing in here goes out by itself. */
export const crmDrafts = pgTable(
  'crm_drafts',
  {
    organizationId: uuid('organization_id').notNull().default(sql`default_org_id()`),
    teamId: uuid('team_id').default(sql`default_team_id('sales')`),
    id: uuid('id').primaryKey().defaultRandom(),
    contactId: uuid('contact_id')
      .notNull()
      .references(() => crmContacts.id, { onDelete: 'cascade' }),
    dealId: uuid('deal_id').references(() => crmDeals.id, { onDelete: 'set null' }),
    channel: text('channel').notNull().default('email'),
    subject: text('subject'),
    body: text('body').notNull(),
    /** Why the agent wrote it, shown above the draft. */
    reason: text('reason'),
    /** pending, sent, dismissed or failed. */
    status: text('status').notNull().default('pending'),
    createdBy: text('created_by').notNull().default('Follow-up agent'),
    sentAt: timestamp('sent_at', { withTimezone: true }),
    error: text('error'),
    ...timestamps,
  },
  (t) => [index('ix_crm_drafts_status').on(t.status), index('ix_crm_drafts_contact').on(t.contactId)],
);

/** The daily and weekly reports the digest agent writes, kept so they can be read again later. */
export const crmReports = pgTable(
  'crm_reports',
  {
    organizationId: uuid('organization_id').notNull().default(sql`default_org_id()`),
    teamId: uuid('team_id').default(sql`default_team_id('sales')`),
    id: uuid('id').primaryKey().defaultRandom(),
    /** daily or weekly. */
    kind: text('kind').notNull(),
    /** The calendar day (daily) or the Monday (weekly) it covers, so one is written per period. */
    period: date('period').notNull(),
    title: text('title').notNull(),
    body: text('body').notNull(),
    data: jsonb('data'),
    emailedAt: timestamp('emailed_at', { withTimezone: true }),
    ...timestamps,
  },
  (t) => [uniqueIndex('ux_crm_reports_period').on(t.organizationId, t.kind, t.period)],
);

/** A monthly sales target: for the whole team (owner is empty) or for one person, so progress can be shown against it. */
export const crmTargets = pgTable(
  'crm_targets',
  {
    organizationId: uuid('organization_id').notNull().default(sql`default_org_id()`),
    teamId: uuid('team_id').default(sql`default_team_id('sales')`),
    id: uuid('id').primaryKey().defaultRandom(),
    /** The month, as YYYY-MM. */
    period: text('period').notNull(),
    /** The deal owner's name as it appears on deals; empty for the whole team. */
    owner: text('owner').notNull().default(''),
    amount: numeric('amount', { precision: 14, scale: 2 }).notNull(),
    setBy: text('set_by'),
    ...timestamps,
  },
  (t) => [uniqueIndex('ux_crm_targets_period_owner').on(t.organizationId, t.period, t.owner)],
);

/**
 * Alerts waiting to go out (and the record of those that did): one row per thing worth interrupting someone for. The
 * dedupe key means the same event is never alerted twice, and each channel's result is kept so a failed one is retried.
 */
export const crmAlerts = pgTable(
  'crm_alerts',
  {
    organizationId: uuid('organization_id').notNull().default(sql`default_org_id()`),
    teamId: uuid('team_id').default(sql`default_team_id('sales')`),
    id: uuid('id').primaryKey().defaultRandom(),
    dedupeKey: text('dedupe_key').notNull(),
    /** complaint, hot_lead, meeting_request, stalled_deal, overdue_invoice or test. */
    kind: text('kind').notNull(),
    /** critical (email, text and Teams), important (email and Teams) or info. */
    severity: text('severity').notNull(),
    title: text('title').notNull(),
    body: text('body').notNull().default(''),
    business: text('business'),
    contactId: uuid('contact_id').references(() => crmContacts.id, { onDelete: 'set null' }),
    dealId: uuid('deal_id').references(() => crmDeals.id, { onDelete: 'set null' }),
    /** pending, sending, sent, failed (gave up after several tries) or no_channel (nothing is set up to deliver it). */
    status: text('status').notNull().default('pending'),
    attempts: integer('attempts').notNull().default(0),
    /** Per channel: "ok" or the reason it failed. */
    delivered: jsonb('delivered').notNull().default({}),
    lastError: text('last_error'),
    sentAt: timestamp('sent_at', { withTimezone: true }),
    ...timestamps,
  },
  (t) => [uniqueIndex('ux_crm_alerts_dedupe').on(t.organizationId, t.dedupeKey), index('ix_crm_alerts_status').on(t.status, t.createdAt)],
);

// ---------------------------------------------------------------------------
// People who sign in. Each has their own email and password, a role, and the departments they work in. Invite and
// password-reset links are stored as hashes only, so a database copy does not reveal a working link.
// ---------------------------------------------------------------------------
export const appUsers = pgTable(
  'app_users',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    email: text('email').notNull(),
    name: text('name').notNull(),
    /** Null until the person accepts their invitation and chooses a password. */
    passwordHash: text('password_hash'),
    /** owner, admin, manager, member or viewer. */
    role: text('role').notNull().default('member'),
    /** Department keys: finance, sales, operations, people, admin. */
    departments: text('departments').array().notNull().default(sql`'{}'::text[]`),
    /** invited, active or disabled. */
    status: text('status').notNull().default('invited'),
    /** Raised when a password is changed or the account is disabled, so older sign-ins stop working. */
    sessionVersion: integer('session_version').notNull().default(1),
    lastLoginAt: timestamp('last_login_at', { withTimezone: true }),
    invitedBy: text('invited_by'),
    ...timestamps,
  },
  (t) => [uniqueIndex('ux_app_users_email').on(sql`lower(${t.email})`)],
);

export const appUserTokens = pgTable(
  'app_user_tokens',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    userId: uuid('user_id')
      .notNull()
      .references(() => appUsers.id, { onDelete: 'cascade' }),
    tokenHash: text('token_hash').notNull(),
    /** invite or reset. */
    kind: text('kind').notNull(),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    usedAt: timestamp('used_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex('ux_app_user_tokens_hash').on(t.tokenHash), index('ix_app_user_tokens_user').on(t.userId)],
);


// ---------------------------------------------------------------------------
// Team hand-offs: work passed between departments or to a person ("Finance: review this draft invoice").
// ---------------------------------------------------------------------------
export const teamTasks = pgTable(
  'team_tasks',
  {
    organizationId: uuid('organization_id').notNull().default(sql`default_org_id()`),
    teamId: uuid('team_id'),
    id: uuid('id').primaryKey().defaultRandom(),
    title: text('title').notNull(),
    detail: text('detail'),
    fromUserId: uuid('from_user_id'),
    fromName: text('from_name').notNull(),
    /** The department it is for, and/or the one person. At least one is set. */
    toDepartment: text('to_department'),
    toUserId: uuid('to_user_id').references(() => appUsers.id, { onDelete: 'set null' }),
    /** open, done or dismissed. */
    status: text('status').notNull().default('open'),
    /** Where to go to do it. */
    href: text('href'),
    /** What created it automatically (for example "crm-won:<deal id>"), so the same event never makes two. */
    source: text('source'),
    dueDate: date('due_date'),
    doneAt: timestamp('done_at', { withTimezone: true }),
    doneByName: text('done_by_name'),
    ...timestamps,
  },
  (t) => [
    uniqueIndex('ux_team_tasks_source').on(t.organizationId, t.source).where(sql`${t.source} is not null`),
    index('ix_team_tasks_open').on(t.status, t.toDepartment),
    index('ix_team_tasks_user').on(t.toUserId, t.status),
  ],
);

// ---------------------------------------------------------------------------
// Team chat: channels everyone in an organization can use, one per department, one per deal, and direct messages.
// Who may read a channel is decided in the application (src/lib/chat/rules.ts); the database keeps organizations apart.
// ---------------------------------------------------------------------------
export const chatChannels = pgTable(
  'chat_channels',
  {
    organizationId: uuid('organization_id').notNull().default(sql`default_org_id()`),
    teamId: uuid('team_id'),
    id: uuid('id').primaryKey().defaultRandom(),
    /** One name per place: "everyone", "dept:sales", "deal:<id>" or "dm:<id>:<id>", so a channel is only ever made once. */
    key: text('key').notNull(),
    /** everyone, department, deal or direct. */
    kind: text('kind').notNull(),
    name: text('name').notNull(),
    /** For a department channel: the department key. */
    department: text('department'),
    /** For a deal channel: the deal it is about. */
    dealId: uuid('deal_id').references(() => crmDeals.id, { onDelete: 'cascade' }),
    /** For a direct message: the two people, in a fixed order. */
    userA: uuid('user_a').references(() => appUsers.id, { onDelete: 'cascade' }),
    userB: uuid('user_b').references(() => appUsers.id, { onDelete: 'cascade' }),
    ...timestamps,
  },
  (t) => [uniqueIndex('ux_chat_channels_key').on(t.organizationId, t.key), index('ix_chat_channels_deal').on(t.dealId)],
);

export const chatMessages = pgTable(
  'chat_messages',
  {
    organizationId: uuid('organization_id').notNull().default(sql`default_org_id()`),
    teamId: uuid('team_id'),
    id: uuid('id').primaryKey().defaultRandom(),
    channelId: uuid('channel_id').notNull().references(() => chatChannels.id, { onDelete: 'cascade' }),
    /** Null for a message the application posted. */
    authorId: uuid('author_id').references(() => appUsers.id, { onDelete: 'set null' }),
    /** Kept with the message so it still reads right if the person is later removed. */
    authorName: text('author_name').notNull(),
    body: text('body').notNull(),
    editedAt: timestamp('edited_at', { withTimezone: true }),
    /** A deleted message stays as a row (so the conversation keeps its order) but its text is cleared. */
    deletedAt: timestamp('deleted_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index('ix_chat_messages_channel').on(t.channelId, t.createdAt)],
);

/** When each person last read each channel, so the unread count is exact. */
export const chatReads = pgTable(
  'chat_reads',
  {
    organizationId: uuid('organization_id').notNull().default(sql`default_org_id()`),
    teamId: uuid('team_id'),
    channelId: uuid('channel_id').notNull().references(() => chatChannels.id, { onDelete: 'cascade' }),
    userId: uuid('user_id').notNull().references(() => appUsers.id, { onDelete: 'cascade' }),
    lastReadAt: timestamp('last_read_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex('ux_chat_reads').on(t.channelId, t.userId)],
);

// ---------------------------------------------------------------------------
// Tenancy: organizations, teams, memberships and the audit trail
// ---------------------------------------------------------------------------
// One database serves many companies. A company is an organization; the departments inside it are teams. A person is one
// row in app_users and joins any number of organizations and teams through the membership tables, so the role lives on the
// membership, not on the person. app_users.role and .departments stay for now so nothing changes until the app reads memberships.

export const organizations = pgTable(
  'organizations',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    name: text('name').notNull(),
    slug: text('slug').notNull(),
    /** The email domain this company signs in with, e.g. "globlexai.com". Used to steer single sign-on; never grants access by itself. */
    domain: text('domain'),
    /** When true, password sign-in is refused for this organization and people must use single sign-on. */
    ssoEnforced: boolean('sso_enforced').notNull().default(false),
    /** active or suspended. A suspended organization cannot be entered by anyone. */
    status: text('status').notNull().default('active'),
    ...timestamps,
  },
  (t) => [uniqueIndex('ux_organizations_slug').on(sql`lower(${t.slug})`)],
);

export const teams = pgTable(
  'teams',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    organizationId: uuid('organization_id')
      .notNull()
      .references(() => organizations.id, { onDelete: 'restrict' }),
    name: text('name').notNull(),
    description: text('description'),
    /** Set for the five teams made from the old departments (finance, sales, operations, people, admin); null for any team added later. */
    departmentKey: text('department_key'),
    ...timestamps,
  },
  (t) => [
    uniqueIndex('ux_teams_org_name').on(t.organizationId, sql`lower(${t.name})`),
    uniqueIndex('ux_teams_org_id').on(t.organizationId, t.id),
    index('ix_teams_org').on(t.organizationId),
  ],
);

export const organizationMemberships = pgTable(
  'organization_memberships',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    userId: uuid('user_id')
      .notNull()
      .references(() => appUsers.id, { onDelete: 'restrict' }),
    organizationId: uuid('organization_id')
      .notNull()
      .references(() => organizations.id, { onDelete: 'restrict' }),
    /** org_owner, it_admin, billing_admin or employee. */
    role: text('role').notNull().default('employee'),
    /** active, suspended or removed. Suspending keeps every record the person created. */
    status: text('status').notNull().default('active'),
    suspendedAt: timestamp('suspended_at', { withTimezone: true }),
    suspendedBy: uuid('suspended_by'),
    ...timestamps,
  },
  (t) => [
    uniqueIndex('ux_org_memberships_user_org').on(t.userId, t.organizationId),
    index('ix_org_memberships_org').on(t.organizationId, t.status),
  ],
);

export const teamMemberships = pgTable(
  'team_memberships',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    userId: uuid('user_id')
      .notNull()
      .references(() => appUsers.id, { onDelete: 'restrict' }),
    /** Repeated here so a membership can never point at a team of a different organization (see the composite key below). */
    organizationId: uuid('organization_id').notNull(),
    teamId: uuid('team_id').notNull(),
    /** team_lead, editor or viewer. */
    role: text('role').notNull().default('editor'),
    ...timestamps,
  },
  (t) => [
    uniqueIndex('ux_team_memberships_user_team').on(t.userId, t.teamId),
    index('ix_team_memberships_org_user').on(t.organizationId, t.userId),
    index('ix_team_memberships_team').on(t.teamId),
  ],
);

/** Append-only. The database refuses to change or remove a row (see migration 0027). */
export const auditLogs = pgTable(
  'audit_logs',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    organizationId: uuid('organization_id').notNull(),
    /** The person who did it; null for the system (a scheduled job). */
    actorId: uuid('actor_id'),
    /** A dotted verb such as member.role_changed, member.suspended, invite.sent, invoice.deleted. */
    action: text('action').notNull(),
    targetType: text('target_type').notNull(),
    targetId: text('target_id'),
    /** What changed, never a secret, password or token. */
    metadata: jsonb('metadata').notNull().default(sql`'{}'::jsonb`),
    ipAddress: text('ip_address'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index('ix_audit_logs_org_time').on(t.organizationId, t.createdAt), index('ix_audit_logs_target').on(t.organizationId, t.targetType, t.targetId)],
);

// ---------------------------------------------------------------------------
// API keys: lets another system (the ACE platform) use the books through /api/v1/billing
// ---------------------------------------------------------------------------

// Only a hash of the key is stored; the key itself is shown once, when it is made. This table is read before anyone's
// organization is known (the key says which one), so it is looked up as the system and carries no row-level policy.
export const apiKeys = pgTable(
  'api_keys',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    orgId: uuid('org_id').notNull().references(() => organizations.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    /** The first characters of the key, so a person can tell which one is which. */
    prefix: text('prefix').notNull(),
    keyHash: text('key_hash').notNull(),
    /** billing:read, billing:write */
    scopes: text('scopes').array().notNull().default(sql`ARRAY['billing:read']::text[]`),
    createdBy: uuid('created_by'),
    lastUsedAt: timestamp('last_used_at', { withTimezone: true }),
    revokedAt: timestamp('revoked_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex('ux_api_keys_hash').on(t.keyHash), index('ix_api_keys_org').on(t.orgId)],
);

// ---------------------------------------------------------------------------
// Records retention: how long the organization keeps its records, and the archives taken of them
// ---------------------------------------------------------------------------

/** One row per organization. Nothing in the app deletes records on a timer; this is the period the organization commits to keep them. */
export const retentionSettings = pgTable(
  'retention_settings',
  {
    organizationId: uuid('organization_id').notNull().default(sql`default_org_id()`),
    teamId: uuid('team_id'),
    id: uuid('id').primaryKey().defaultRandom(),
    /** 7 to 10 years. */
    years: integer('years').notNull().default(7),
    updatedBy: text('updated_by'),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex('ux_retention_settings_org').on(t.organizationId), check('retention_years_range', sql`${t.years} between 7 and 10`)],
);

/** A complete copy of the organization's records, taken now, with a checksum so a later copy can be proven unchanged. */
export const recordArchives = pgTable(
  'record_archives',
  {
    organizationId: uuid('organization_id').notNull().default(sql`default_org_id()`),
    teamId: uuid('team_id'),
    id: uuid('id').primaryKey().defaultRandom(),
    /** manual (someone pressed the button) or scheduled (the monthly job). */
    kind: text('kind').notNull().default('manual'),
    /** download (handed to the person to keep) or cloud (saved in the project's private storage). */
    location: text('location').notNull().default('download'),
    objectKey: text('object_key'),
    bytes: integer('bytes').notNull(),
    sha256: text('sha256').notNull(),
    /** How many rows of each kind of record are in it. */
    rowCounts: jsonb('row_counts').notNull(),
    createdBy: text('created_by'),
    /** The last day the organization has committed to keep this archive (taken date plus the retention period). */
    retainUntil: date('retain_until').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index('ix_record_archives_org_created').on(t.organizationId, t.createdAt)],
);

// ---------------------------------------------------------------------------
// Banking: connections to the company's own banks, and the accounts they expose
// ---------------------------------------------------------------------------

/** One sign-in to one bank through the bank-data provider. The provider's access token is stored encrypted and never leaves the server. */
export const bankConnections = pgTable(
  'bank_connections',
  {
    organizationId: uuid('organization_id').notNull().default(sql`default_org_id()`),
    teamId: uuid('team_id'),
    id: uuid('id').primaryKey().defaultRandom(),
    provider: text('provider').notNull().default('plaid'),
    institutionId: text('institution_id'),
    institutionName: text('institution_name').notNull(),
    /** The provider's id for this sign-in (Plaid: item_id). */
    externalId: text('external_id').notNull(),
    /** AES-256-GCM, see src/lib/banking/vault.ts. */
    accessTokenEnc: text('access_token_enc').notNull(),
    /** Where the next transaction sync starts. */
    syncCursor: text('sync_cursor'),
    /** active | login_required | error */
    status: text('status').notNull().default('active'),
    lastSyncedAt: timestamp('last_synced_at', { withTimezone: true }),
    lastError: text('last_error'),
    createdBy: text('created_by'),
    ...timestamps,
  },
  (t) => [uniqueIndex('ux_bank_connections_external').on(t.organizationId, t.provider, t.externalId), index('ix_bank_connections_org_team').on(t.organizationId, t.teamId)],
);

/** An account at a bank (connected, or typed in by hand). The ledger account is the chart-of-accounts Bank account its transactions post against. */
export const bankAccounts = pgTable(
  'bank_accounts',
  {
    organizationId: uuid('organization_id').notNull().default(sql`default_org_id()`),
    teamId: uuid('team_id'),
    id: uuid('id').primaryKey().defaultRandom(),
    /** Empty for an account added by hand. */
    connectionId: uuid('connection_id').references(() => bankConnections.id, { onDelete: 'cascade' }),
    externalId: text('external_id'),
    name: text('name').notNull(),
    officialName: text('official_name'),
    /** Last four digits only. */
    mask: text('mask'),
    /** checking | savings | credit | loan | other */
    kind: text('kind').notNull().default('checking'),
    currency: text('currency').notNull().default('USD'),
    balanceCurrent: numeric('balance_current', { precision: 14, scale: 2 }),
    balanceAvailable: numeric('balance_available', { precision: 14, scale: 2 }),
    balanceAt: timestamp('balance_at', { withTimezone: true }),
    ledgerAccountId: uuid('ledger_account_id').references(() => accounts.id, { onDelete: 'set null' }),
    active: boolean('active').notNull().default(true),
    ...timestamps,
  },
  (t) => [
    uniqueIndex('ux_bank_accounts_external').on(t.organizationId, t.connectionId, t.externalId),
    index('ix_bank_accounts_connection').on(t.connectionId),
    index('ix_bank_accounts_org_team').on(t.organizationId, t.teamId),
  ],
);

// ---------------------------------------------------------------------------
// Banking registers: insurance policies and loans the company keeps track of
// ---------------------------------------------------------------------------

/** A policy the company holds. A record to keep and be reminded of, not an insurance product. */
export const insurancePolicies = pgTable(
  'insurance_policies',
  {
    organizationId: uuid('organization_id').notNull().default(sql`default_org_id()`),
    teamId: uuid('team_id'),
    id: uuid('id').primaryKey().defaultRandom(),
    carrier: text('carrier').notNull(),
    policyNumber: text('policy_number'),
    /** general_liability | property | auto | workers_comp | cyber | professional | health | life | umbrella | other */
    kind: text('kind').notNull().default('general_liability'),
    coverageAmount: numeric('coverage_amount', { precision: 14, scale: 2 }),
    premium: numeric('premium', { precision: 14, scale: 2 }),
    /** monthly | quarterly | annual */
    premiumFrequency: text('premium_frequency').notNull().default('annual'),
    startDate: date('start_date'),
    renewalDate: date('renewal_date'),
    /** active | cancelled */
    status: text('status').notNull().default('active'),
    contact: text('contact'),
    notes: text('notes'),
    ...timestamps,
  },
  (t) => [index('ix_insurance_renewal').on(t.renewalDate), index('ix_insurance_policies_org_team').on(t.organizationId, t.teamId)],
);

/** A loan or credit line the company owes. The balance and next payment are kept by hand; the books are unchanged. */
export const loans = pgTable(
  'loans',
  {
    organizationId: uuid('organization_id').notNull().default(sql`default_org_id()`),
    teamId: uuid('team_id'),
    id: uuid('id').primaryKey().defaultRandom(),
    lender: text('lender').notNull(),
    name: text('name').notNull(),
    /** term | line_of_credit | equipment | mortgage | sba | other */
    kind: text('kind').notNull().default('term'),
    originalAmount: numeric('original_amount', { precision: 14, scale: 2 }),
    balance: numeric('balance', { precision: 14, scale: 2 }).notNull().default('0'),
    /** Annual percentage, for example 7.250. */
    interestRate: numeric('interest_rate', { precision: 6, scale: 3 }),
    paymentAmount: numeric('payment_amount', { precision: 14, scale: 2 }),
    /** monthly | quarterly | annual */
    paymentFrequency: text('payment_frequency').notNull().default('monthly'),
    nextPaymentDate: date('next_payment_date'),
    maturityDate: date('maturity_date'),
    /** active | paid_off */
    status: text('status').notNull().default('active'),
    notes: text('notes'),
    ...timestamps,
  },
  (t) => [index('ix_loans_next_payment').on(t.nextPaymentDate), index('ix_loans_org_team').on(t.organizationId, t.teamId)],
);
