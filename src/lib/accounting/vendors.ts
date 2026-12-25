import { getDb } from '@/db/client';
import { audited } from '@/lib/accounting/auditLog';
import { vendors } from '@/db/schema';
import { and, eq, sql } from 'drizzle-orm';
import { OPTION_LIMIT, containsMatch } from '@/lib/optionSearch';
import type { Page } from '@/lib/paging';
import { NotFoundError, ValidationError, optCurrency, optEmail, optText, text, uuid } from '@/lib/validation';

// This is the standalone, database-backed Vendors list — the app's own
// source of truth, not QuickBooks. See src/lib/quickbooks/vendors.ts for
// the (optional, separate) QuickBooks-backed equivalent.

export interface Vendor {
  Id: string;
  /** Kept for UI compatibility with the QuickBooks-backed pages — not a real optimistic-concurrency token here. */
  SyncToken: string;
  DisplayName: string;
  CompanyName?: string;
  PrimaryEmailAddr?: { Address: string };
  PrimaryPhone?: { FreeFormNumber: string };
  /** Always 0 until Bills/Bill Payments are migrated onto this database (Phase 4+) and can compute a real A/P balance. */
  Balance?: number;
  Active: boolean;
  CurrencyRef?: { value: string };
}

type VendorRow = typeof vendors.$inferSelect;

function toVendor(row: VendorRow): Vendor {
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
  };
}

/** Lists every vendor — active and inactive — same as QuickBooks' own Vendors list. */
export async function listVendors(): Promise<Vendor[]> {
  const db = getDb();
  const rows = await db.select().from(vendors).orderBy(vendors.displayName);
  return rows.map(toVendor);
}

export async function listVendorsPage(limit: number, offset: number): Promise<Page<Vendor>> {
  const db = getDb();
  const [rows, [{ n }]] = await Promise.all([
    db.select().from(vendors).orderBy(vendors.displayName, vendors.id).limit(limit).offset(offset),
    db.select({ n: sql<number>`count(*)::int` }).from(vendors),
  ]);
  return { items: rows.map(toVendor), total: n };
}

/** Just what a vendor drop-down needs (see listCustomerOptions). */
export async function listVendorOptions(opts: { q?: string; limit?: number; id?: string } = {}): Promise<Vendor[]> {
  const db = getDb();
  const where = opts.id
    ? eq(vendors.id, uuid(opts.id, 'Vendor'))
    : and(eq(vendors.active, true), containsMatch(vendors.displayName, opts.q));
  const rows = await db
    .select({ id: vendors.id, displayName: vendors.displayName, email: vendors.email, currencyCode: vendors.currencyCode, active: vendors.active })
    .from(vendors)
    .where(where)
    .orderBy(vendors.displayName, vendors.id)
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

export async function getVendor(id: string): Promise<Vendor> {
  uuid(id, 'Vendor');
  const db = getDb();
  const [row] = await db.select().from(vendors).where(eq(vendors.id, id));
  if (!row) throw new NotFoundError('Vendor not found.');
  return toVendor(row);
}

/** A phone number: digits with the usual spaces, dashes, brackets, dots, plus and extension marks. */
function phone(value: unknown): string | undefined {
  const t = optText(value, 'Phone', 40);
  if (t && !/^[0-9 ()+.\-xX#,;]{3,40}$/.test(t)) throw new ValidationError('Phone numbers can only contain digits, spaces and + - ( ) . x.');
  return t;
}

export interface CreateVendorInput {
  displayName: string;
  companyName?: string;
  email?: string;
  phone?: string;
  /** Omit for the default currency (USD). */
  currencyCode?: string;
}

async function createVendorImpl(input: CreateVendorInput): Promise<Vendor> {
  const db = getDb();
  const [row] = await db
    .insert(vendors)
    .values({
      displayName: text(input.displayName, 'Vendor name', { max: 120 }),
      companyName: optText(input.companyName, 'Company name', 120) ?? null,
      email: optEmail(input.email) ?? null,
      phone: phone(input.phone) ?? null,
      currencyCode: optCurrency(input.currencyCode) ?? 'USD',
    })
    .returning();
  return toVendor(row);
}

export interface UpdateVendorInput {
  id: string;
  /** Accepted for call-site compatibility with the QuickBooks-backed version; unused here. */
  syncToken?: string;
  displayName?: string;
  companyName?: string;
  email?: string;
  phone?: string;
  /** Deactivate/reactivate — QuickBooks has no hard-delete for vendors, and neither does this app. */
  active?: boolean;
}

async function updateVendorImpl(input: UpdateVendorInput): Promise<Vendor> {
  const db = getDb();
  const patch: Partial<VendorRow> = { updatedAt: new Date() };
  uuid(input.id, 'Vendor');
  if (input.displayName !== undefined) patch.displayName = text(input.displayName, 'Vendor name', { max: 120 });
  if (input.companyName !== undefined) patch.companyName = optText(input.companyName, 'Company name', 120) ?? null;
  if (input.email !== undefined) patch.email = optEmail(input.email) ?? null;
  if (input.phone !== undefined) patch.phone = phone(input.phone) ?? null;
  if (input.active !== undefined) patch.active = input.active;

  const [row] = await db.update(vendors).set(patch).where(eq(vendors.id, input.id)).returning();
  if (!row) throw new NotFoundError('Vendor not found.');
  return toVendor(row);
}

// Every change to the books below is recorded in the audit trail (who, what, before and after).
export const createVendor = audited({ entityType: 'vendor', action: 'create' }, createVendorImpl);
export const updateVendor = audited({ entityType: 'vendor', action: 'update', before: (a) => getVendor(a[0].id) }, updateVendorImpl);
