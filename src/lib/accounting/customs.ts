import { and, eq, ilike, sql } from 'drizzle-orm';
import { getDb } from '@/db/client';
import { accounts, customers, invoices, products } from '@/db/schema';
import { asRecord, money, optIsoDate, optText, text, ValidationError } from '@/lib/validation';
import type { Tx } from '@/lib/accounting/entryRules';
import { addressText, createCustomer, getCustomer, updateCustomer, type CustomerExtrasInput } from '@/lib/accounting/customers';
import { createInvoice, getInvoice, updateInvoice, type Invoice } from '@/lib/accounting/invoices';

// Customs brokerage billing for the ACE platform.
//
// A brokerage invoice mixes two kinds of money. Duties, taxes, government fees and advances are paid on to Customs (or
// someone else) on the importer's behalf, so they are NOT the brokerage's income: they are posted to a liability account,
// "Customs duties & fees clearing", and drop out of the profit and loss. Only the brokerage's own fees are income. Each
// kind of charge is a catalog item whose account decides where it posts, so the books come out right with no extra step.

export const CLEARING_ACCOUNT = 'Customs duties & fees clearing';
export const FEES_ACCOUNT = 'Customs brokerage fees';

interface Kind { item: string; passThrough: boolean }
export const CHARGE_KINDS: Record<string, Kind> = {
  duty: { item: 'Customs duty', passThrough: true },
  mpf: { item: 'Merchandise Processing Fee (MPF)', passThrough: true },
  hmf: { item: 'Harbor Maintenance Fee (HMF)', passThrough: true },
  government_fee: { item: 'Other government fees', passThrough: true },
  advance: { item: 'Customs advance (pass-through)', passThrough: true },
  brokerage_fee: { item: 'Customs brokerage fee', passThrough: false },
  isf_fee: { item: 'ISF filing fee', passThrough: false },
  other_fee: { item: 'Other brokerage fee', passThrough: false },
};

interface Catalog { clearingId: string; itemIds: Record<string, string> }

/** Finds or makes the two accounts and the items the charges use, inside one transaction that holds a lock so two calls cannot both make them. */
async function ensureCatalog(tx: Tx): Promise<Catalog> {
  await tx.execute(sql`select pg_advisory_xact_lock(7100, 9)`);
  const account = async (name: string, accountType: string, accountSubType: string): Promise<string> => {
    const [found] = await tx.select({ id: accounts.id }).from(accounts).where(and(eq(accounts.name, name), eq(accounts.accountType, accountType)));
    if (found) return found.id;
    const [made] = await tx.insert(accounts).values({ name, accountType, accountSubType }).returning({ id: accounts.id });
    return made!.id;
  };
  const clearingId = await account(CLEARING_ACCOUNT, 'Other Current Liability', 'OtherCurrentLiabilities');
  const feesId = await account(FEES_ACCOUNT, 'Income', 'ServiceFeeIncome');
  const itemIds: Record<string, string> = {};
  for (const [kind, k] of Object.entries(CHARGE_KINDS)) {
    const accountId = k.passThrough ? clearingId : feesId;
    const [found] = await tx.select({ id: products.id, accountId: products.incomeAccountId }).from(products).where(eq(products.name, k.item));
    if (found) {
      // If someone repointed the item at another account, put it back: a duty must never land in income.
      if (found.accountId !== accountId) await tx.update(products).set({ incomeAccountId: accountId }).where(eq(products.id, found.id));
      itemIds[kind] = found.id;
    } else {
      const [made] = await tx.insert(products).values({ name: k.item, type: 'Service', incomeAccountId: accountId }).returning({ id: products.id });
      itemIds[kind] = made!.id;
    }
  }
  return { clearingId, itemIds };
}

export interface CustomsChargeInput { description?: string; kind?: string; passThrough?: boolean; amount: number }
export interface CustomsInvoiceInput {
  importer: CustomerExtrasInput & { displayName: string; companyName?: string; email?: string; phone?: string };
  /** The invoice's number in ACE. Sending the same number again updates that invoice instead of making a second one. */
  invoiceNumber: string;
  entryNumber?: string;
  invoiceDate?: string;
  dueDate?: string;
  /** e.g. "Net 15". Used to work out the due date when none is sent. */
  terms?: string;
  note?: string;
  poNumber?: string;
  charges: CustomsChargeInput[];
}

const addDays = (iso: string, days: number) => {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
};

function parseCharges(raw: unknown) {
  if (!Array.isArray(raw) || raw.length === 0) throw new ValidationError('Add at least one charge.');
  if (raw.length > 200) throw new ValidationError('An invoice can have at most 200 charges.');
  return raw.map((entry, i) => {
    const c = asRecord(entry, `Charge ${i + 1}`);
    let kind = typeof c.kind === 'string' ? c.kind.trim().toLowerCase() : undefined;
    if (!kind) {
      if (typeof c.passThrough !== 'boolean') throw new ValidationError(`Charge ${i + 1} needs a kind (such as duty, mpf, hmf, advance or brokerage_fee) or passThrough true/false.`);
      kind = c.passThrough ? 'government_fee' : 'other_fee';
    }
    if (!(kind in CHARGE_KINDS)) throw new ValidationError(`Charge ${i + 1} has an unknown kind "${kind}". Use one of: ${Object.keys(CHARGE_KINDS).join(', ')}.`);
    const description = optText(c.description, `Charge ${i + 1} description`, 300) ?? CHARGE_KINDS[kind]!.item;
    return { kind, description, amount: money(c.amount, `Charge ${i + 1} amount`) };
  });
}

/** Finds the importer by its ACE id, then by exact name; makes it if new; brings the fields that were sent up to date. */
async function resolveImporter(input: CustomsInvoiceInput['importer']): Promise<string> {
  const raw = asRecord(input, 'The importer');
  const name = text(raw.displayName, 'Importer name', { max: 120 });
  const db = getDb();
  let id: string | undefined;
  if (raw.externalRef) {
    const ref = text(raw.externalRef, 'Importer reference', { max: 100 });
    [{ id } = { id: undefined }] = await db.select({ id: customers.id }).from(customers).where(eq(customers.externalRef, ref)).limit(1);
  }
  if (!id) {
    const escaped = name.replace(/[\\%_]/g, '\\$&');
    [{ id } = { id: undefined }] = await db.select({ id: customers.id }).from(customers).where(ilike(customers.displayName, escaped)).limit(1);
  }
  if (id) {
    await updateCustomer({ id, ...(raw as CustomerExtrasInput), displayName: undefined } as never);
    return id;
  }
  return (await createCustomer(raw as unknown as Parameters<typeof createCustomer>[0])).Id;
}

/** Creates the brokerage invoice, or updates it if ACE sent this invoice number before. */
export async function upsertCustomsInvoice(input: CustomsInvoiceInput): Promise<{ invoice: Invoice; created: boolean }> {
  const raw = asRecord(input, 'The invoice');
  const ref = text(raw.invoiceNumber, 'Invoice number', { max: 100 });
  const charges = parseCharges(raw.charges);
  const invoiceDate = optIsoDate(raw.invoiceDate, 'Invoice date');
  const terms = optText(raw.terms, 'Terms', 120);
  let dueDate = optIsoDate(raw.dueDate, 'Due date');
  if (!dueDate && terms) {
    const m = /net\s*(\d{1,3})/i.exec(terms);
    if (m) dueDate = addDays(invoiceDate ?? new Date().toISOString().slice(0, 10), Number(m[1]));
  }

  const db = getDb();
  const catalog = await db.transaction((tx) => ensureCatalog(tx as unknown as Tx));
  const customerId = await resolveImporter(raw.importer as CustomsInvoiceInput['importer']);
  const customer = await getCustomer(customerId);
  const lines = charges.map((c) => ({ itemId: catalog.itemIds[c.kind]!, description: c.description, quantity: 1, unitPrice: c.amount }));
  const fields = {
    entryNumber: optText(raw.entryNumber, 'Entry number', 60) ?? '',
    poNumber: optText(raw.poNumber, 'PO number', 60),
    paymentTerms: terms,
    notes: optText(raw.note, 'Note', 2000),
    billToAddress: addressText(customer.BillAddr),
    shipTo: addressText(customer.ShipAddr),
    email: customer.PrimaryEmailAddr?.Address,
  };

  const [existing] = await db.select({ id: invoices.id }).from(invoices).where(eq(invoices.externalRef, ref)).limit(1);
  if (existing) {
    const invoice = await updateInvoice({ id: existing.id, customerId, lines, dueDate: dueDate ?? undefined, ...fields, externalRef: ref });
    return { invoice, created: false };
  }
  const invoice = await createInvoice({ customerId, lines, txnDate: invoiceDate, dueDate: dueDate ?? undefined, ...fields, externalRef: ref });
  return { invoice: await getInvoice(invoice.Id), created: true };
}

export interface AceInvoiceRow { invoice: string; date: string; importer: string; entry: string; duties: number; brokerage: number; total: number }

/** One row per invoice in ACE's spreadsheet layout: government money and the brokerage's own fees, side by side. */
export async function aceInvoiceRows(): Promise<AceInvoiceRow[]> {
  const db = getDb();
  const [clearing] = await db.select({ id: accounts.id }).from(accounts).where(and(eq(accounts.name, CLEARING_ACCOUNT), eq(accounts.accountType, 'Other Current Liability'))).limit(1);
  const clearingId = clearing?.id ?? null;
  const rows = await db.execute<{ invoice: string; date: string; importer: string; entry: string | null; duties: string; brokerage: string; total: string }>(sql`
    select coalesce(i.external_ref, i.doc_number) as invoice, i.txn_date::text as date, c.display_name as importer, i.entry_number as entry,
           coalesce(sum(case when p.income_account_id = ${clearingId}::uuid then il.amount else 0 end), 0)::text as duties,
           coalesce(sum(case when p.income_account_id is distinct from ${clearingId}::uuid then il.amount else 0 end), 0)::text as brokerage,
           coalesce(sum(il.amount), 0)::text as total
    from invoices i
    join customers c on c.id = i.customer_id
    left join invoice_lines il on il.invoice_id = i.id
    left join products p on p.id = il.product_id
    group by i.id, c.display_name
    order by i.txn_date desc, i.created_at desc`);
  return rows.map((r) => ({ invoice: r.invoice, date: r.date, importer: r.importer, entry: r.entry ?? '', duties: Number(r.duties), brokerage: Number(r.brokerage), total: Number(r.total) }));
}
