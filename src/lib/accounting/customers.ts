import { getDb } from '@/db/client';
import { audited } from '@/lib/accounting/auditLog';
import { customers } from '@/db/schema';
import { and, eq, sql } from 'drizzle-orm';
import { OPTION_LIMIT, containsMatch } from '@/lib/optionSearch';
import type { Page } from '@/lib/paging';
import { NotFoundError, ValidationError, optCurrency, optEmail, optText, text, uuid } from '@/lib/validation';

// This is the standalone, database-backed Customers list — the app's own
// source of truth, not QuickBooks. See src/lib/quickbooks/customers.ts for
// the (optional, separate) QuickBooks-backed equivalent.

export interface Customer {
  Id: string;
  /** Kept for UI compatibility with the QuickBooks-backed pages — not a real optimistic-concurrency token here. */
  SyncToken: string;
  DisplayName: string;
  CompanyName?: string;
  PrimaryEmailAddr?: { Address: string };
  PrimaryPhone?: { FreeFormNumber: string };
  /** Always 0 until Invoices/Payments are migrated onto this database (Phase 3+) and can compute a real A/R balance. */
  Balance?: number;
  Active: boolean;
  CurrencyRef?: { value: string };
  ContactName?: string;
  ContactTitle?: string;
  ContactPhone?: string;
  BillAddr?: Address;
  ShipAddr?: Address;
  /** Tax / EIN number. */
  TaxId?: string;
  /** Customs importer-of-record number. */
  ImporterNumber?: string;
  Notes?: string;
  /** This customer's id in another system (the ACE platform). */
  ExternalRef?: string;
}

export interface Address {
  Line1?: string;
  Line2?: string;
  City?: string;
  Region?: string;
  Postal?: string;
  Country?: string;
}

type CustomerRow = typeof customers.$inferSelect;

function toCustomer(row: CustomerRow): Customer {
  return {
    Id: row.id,
    SyncToken: row.updatedAt.getTime().toString(),
    DisplayName: row.displayName,
    CompanyName: row.companyName ?? undefined,
    PrimaryEmailAddr: row.email ? { Address: row.email } : undefined,
    PrimaryPhone: row.phone ? { FreeFormNumber: row.phone } : undefined,
    Balance: 0,
    Active: row.active,
    CurrencyRef: { value: row.currencyCode },
    ContactName: row.contactName ?? undefined,
    ContactTitle: row.contactTitle ?? undefined,
    ContactPhone: row.contactPhone ?? undefined,
    BillAddr: addressOf(row, 'bill'),
    ShipAddr: addressOf(row, 'ship'),
    TaxId: row.taxId ?? undefined,
    ImporterNumber: row.importerNumber ?? undefined,
    Notes: row.notes ?? undefined,
    ExternalRef: row.externalRef ?? undefined,
  };
}

function addressOf(row: CustomerRow, p: 'bill' | 'ship'): Address | undefined {
  const a: Address = {
    Line1: row[`${p}Line1`] ?? undefined,
    Line2: row[`${p}Line2`] ?? undefined,
    City: row[`${p}City`] ?? undefined,
    Region: row[`${p}Region`] ?? undefined,
    Postal: row[`${p}Postal`] ?? undefined,
    Country: row[`${p}Country`] ?? undefined,
  };
  return Object.values(a).some(Boolean) ? a : undefined;
}

/** An address as the lines printed on an invoice, or undefined when there is none. */
export function addressText(a: Address | undefined): string | undefined {
  if (!a) return undefined;
  const cityLine = [a.City, [a.Region, a.Postal].filter(Boolean).join(' ')].filter(Boolean).join(', ');
  const out = [a.Line1, a.Line2, cityLine, a.Country].filter(Boolean).join('\n');
  return out || undefined;
}

// The extra customer fields, validated the same way on create and update. An omitted key is left alone (undefined);
// an empty value clears the field (null).
type Extras = Partial<Pick<CustomerRow, 'contactName' | 'contactTitle' | 'contactPhone' | 'taxId' | 'importerNumber' | 'notes' | 'externalRef'
  | 'billLine1' | 'billLine2' | 'billCity' | 'billRegion' | 'billPostal' | 'billCountry' | 'shipLine1' | 'shipLine2' | 'shipCity' | 'shipRegion' | 'shipPostal' | 'shipCountry'>>;

export interface CustomerExtrasInput {
  contactName?: string;
  contactTitle?: string;
  contactPhone?: string;
  billAddr?: Address;
  shipAddr?: Address;
  taxId?: string;
  importerNumber?: string;
  notes?: string;
  externalRef?: string;
}

export function parseExtras(input: CustomerExtrasInput): Extras {
  const out: Extras = {};
  const set = <K extends keyof Extras>(key: K, value: unknown, label: string, max: number, check?: (t: string) => void) => {
    if (value === undefined) return;
    const t = optText(value, label, max);
    if (t && check) check(t);
    (out as Record<string, unknown>)[key] = t ?? null;
  };
  set('contactName', input.contactName, 'Contact name', 120);
  set('contactTitle', input.contactTitle, 'Contact title', 120);
  if (input.contactPhone !== undefined) out.contactPhone = phone(input.contactPhone) ?? null;
  set('taxId', input.taxId, 'Tax ID', 40);
  set('importerNumber', input.importerNumber, 'Importer number', 40);
  set('notes', input.notes, 'Notes', 2000);
  set('externalRef', input.externalRef, 'External reference', 100);
  for (const [p, a] of [['bill', input.billAddr], ['ship', input.shipAddr]] as const) {
    if (a === undefined) continue;
    if (a === null || typeof a !== 'object') throw new ValidationError('An address must be an object with its lines.');
    set(`${p}Line1` as keyof Extras, a.Line1, 'Address line 1', 120);
    set(`${p}Line2` as keyof Extras, a.Line2, 'Address line 2', 120);
    set(`${p}City` as keyof Extras, a.City, 'City', 80);
    set(`${p}Region` as keyof Extras, a.Region, 'State or province', 80);
    set(`${p}Postal` as keyof Extras, a.Postal, 'Postal code', 20);
    set(`${p}Country` as keyof Extras, a.Country, 'Country', 80);
  }
  return out;
}

/** Lists every customer — active and inactive — same as QuickBooks' own Customers list. */
export async function listCustomers(): Promise<Customer[]> {
  const db = getDb();
  const rows = await db.select().from(customers).orderBy(customers.displayName);
  return rows.map(toCustomer);
}

/** The newest-named page of customers plus the overall count, so the tab opens fast on a big list. */
export async function listCustomersPage(limit: number, offset: number): Promise<Page<Customer>> {
  const db = getDb();
  const [rows, [{ n }]] = await Promise.all([
    db.select().from(customers).orderBy(customers.displayName, customers.id).limit(limit).offset(offset),
    db.select({ n: sql<number>`count(*)::int` }).from(customers),
  ]);
  return { items: rows.map(toCustomer), total: n };
}

/**
 * Just what a customer drop-down needs: name, email (to pre-fill the send-to address), currency and active
 * state. Dropping the phone, company, balance and timestamps keeps every document form's page a fraction of
 * the size when there are thousands of customers.
 */
export async function listCustomerOptions(opts: { q?: string; limit?: number; id?: string } = {}): Promise<Customer[]> {
  const db = getDb();
  const where = opts.id
    ? eq(customers.id, uuid(opts.id, 'Customer'))
    : and(eq(customers.active, true), containsMatch(customers.displayName, opts.q));
  const rows = await db
    .select({ id: customers.id, displayName: customers.displayName, email: customers.email, currencyCode: customers.currencyCode, active: customers.active })
    .from(customers)
    .where(where)
    .orderBy(customers.displayName, customers.id)
    .limit(opts.limit ?? OPTION_LIMIT);
  return rows.map((r) => ({
    Id: r.id,
    SyncToken: '',
    DisplayName: r.displayName,
    PrimaryEmailAddr: r.email ? { Address: r.email } : undefined,
    Active: r.active,
    CurrencyRef: { value: r.currencyCode },
  }));
}

export async function getCustomer(id: string): Promise<Customer> {
  uuid(id, 'Customer');
  const db = getDb();
  const [row] = await db.select().from(customers).where(eq(customers.id, id));
  if (!row) throw new NotFoundError('Customer not found.');
  return toCustomer(row);
}

/** A phone number: digits with the usual spaces, dashes, brackets, dots, plus and extension marks. */
function phone(value: unknown): string | undefined {
  const t = optText(value, 'Phone', 40);
  if (t && !/^[0-9 ()+.\-xX#,;]{3,40}$/.test(t)) throw new ValidationError('Phone numbers can only contain digits, spaces and + - ( ) . x.');
  return t;
}

export interface CreateCustomerInput extends CustomerExtrasInput {
  displayName: string;
  companyName?: string;
  email?: string;
  phone?: string;
  /** Omit for the default currency (USD). */
  currencyCode?: string;
}

async function createCustomerImpl(input: CreateCustomerInput): Promise<Customer> {
  const db = getDb();
  const [row] = await db
    .insert(customers)
    .values({
      displayName: text(input.displayName, 'Customer name', { max: 120 }),
      companyName: optText(input.companyName, 'Company name', 120) ?? null,
      email: optEmail(input.email) ?? null,
      phone: phone(input.phone) ?? null,
      currencyCode: optCurrency(input.currencyCode) ?? 'USD',
      ...parseExtras(input),
    })
    .returning();
  return toCustomer(row);
}

export interface UpdateCustomerInput extends CustomerExtrasInput {
  id: string;
  /** Accepted for call-site compatibility with the QuickBooks-backed version; unused here. */
  syncToken?: string;
  displayName?: string;
  companyName?: string;
  email?: string;
  phone?: string;
  /** Deactivate/reactivate — QuickBooks has no hard-delete for customers, and neither does this app. */
  active?: boolean;
}

async function updateCustomerImpl(input: UpdateCustomerInput): Promise<Customer> {
  const db = getDb();
  const patch: Partial<CustomerRow> = { updatedAt: new Date() };
  uuid(input.id, 'Customer');
  if (input.displayName !== undefined) patch.displayName = text(input.displayName, 'Customer name', { max: 120 });
  if (input.companyName !== undefined) patch.companyName = optText(input.companyName, 'Company name', 120) ?? null;
  if (input.email !== undefined) patch.email = optEmail(input.email) ?? null;
  if (input.phone !== undefined) patch.phone = phone(input.phone) ?? null;
  if (input.active !== undefined) patch.active = input.active;
  Object.assign(patch, parseExtras(input));

  const [row] = await db.update(customers).set(patch).where(eq(customers.id, input.id)).returning();
  if (!row) throw new NotFoundError('Customer not found.');
  return toCustomer(row);
}

// Every change to the books below is recorded in the audit trail (who, what, before and after).
export const createCustomer = audited({ entityType: 'customer', action: 'create' }, createCustomerImpl);
export const updateCustomer = audited({ entityType: 'customer', action: 'update', before: (a) => getCustomer(a[0].id) }, updateCustomerImpl);
