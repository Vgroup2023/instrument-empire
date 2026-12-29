import { and, desc, eq, inArray, sql } from 'drizzle-orm';
import { getDb } from '@/db/client';
import { accounts, bankAccounts, bankConnections, bankTransactions, billPayments, bills, transfers, vendors } from '@/db/schema';
import { createAccount } from '@/lib/accounting/chartOfAccounts';
import { recordAuditLog } from '@/lib/accounting/auditLog';
import { runBookkeeping } from '@/lib/bookkeeping/service';
import { merchantKey } from '@/lib/bookkeeping/categorize';
import { ConflictError, NotFoundError, ValidationError, asRecord, oneOf, optMoney, optText, optUuid, round2, text, uuid } from '@/lib/validation';
import { BRAND } from '@/lib/brand';
import * as plaid from './plaid';
import { openToken, sealToken } from './vault';

export const ACCOUNT_KINDS = ['checking', 'savings', 'credit', 'loan', 'other'] as const;
export type AccountKind = (typeof ACCOUNT_KINDS)[number];

export interface BankAccountView {
  id: string;
  connectionId: string | null;
  name: string;
  officialName: string | null;
  mask: string | null;
  kind: AccountKind;
  currency: string;
  balanceCurrent: number | null;
  balanceAvailable: number | null;
  balanceAt: string | null;
  ledgerAccountId: string | null;
  ledgerAccountName: string | null;
  manual: boolean;
  active: boolean;
}

export interface BankConnectionView {
  id: string;
  institutionName: string;
  status: string;
  lastSyncedAt: string | null;
  lastError: string | null;
  accounts: BankAccountView[];
}

export interface BankingOverview {
  configured: boolean;
  environment: plaid.PlaidEnv;
  connections: BankConnectionView[];
  /** Accounts added by hand (not through a bank sign-in). */
  manual: BankAccountView[];
}

const num = (v: string | null) => (v === null ? null : Number(v));

function view(a: typeof bankAccounts.$inferSelect, ledgerName: string | null): BankAccountView {
  return {
    id: a.id,
    connectionId: a.connectionId,
    name: a.name,
    officialName: a.officialName,
    mask: a.mask,
    kind: (ACCOUNT_KINDS as readonly string[]).includes(a.kind) ? (a.kind as AccountKind) : 'other',
    currency: a.currency,
    balanceCurrent: num(a.balanceCurrent),
    balanceAvailable: num(a.balanceAvailable),
    balanceAt: a.balanceAt ? a.balanceAt.toISOString() : null,
    ledgerAccountId: a.ledgerAccountId,
    ledgerAccountName: ledgerName,
    manual: a.connectionId === null,
    active: a.active,
  };
}

export async function getBankingOverview(): Promise<BankingOverview> {
  const db = getDb();
  const [conns, accs, ledger] = await Promise.all([
    db.select().from(bankConnections).orderBy(bankConnections.institutionName),
    db.select().from(bankAccounts).where(eq(bankAccounts.active, true)).orderBy(bankAccounts.name),
    db.select({ id: accounts.id, name: accounts.name }).from(accounts),
  ]);
  const names = new Map(ledger.map((l) => [l.id, l.name]));
  const views = accs.map((a) => view(a, a.ledgerAccountId ? (names.get(a.ledgerAccountId) ?? null) : null));
  return {
    configured: plaid.plaidConfigured(),
    environment: plaid.plaidEnv(),
    connections: conns.map((c) => ({
      id: c.id,
      institutionName: c.institutionName,
      status: c.status,
      lastSyncedAt: c.lastSyncedAt ? c.lastSyncedAt.toISOString() : null,
      lastError: c.lastError,
      accounts: views.filter((v) => v.connectionId === c.id),
    })),
    manual: views.filter((v) => v.connectionId === null),
  };
}

function kindFromPlaid(type: string, subtype: string | null): AccountKind {
  if (type === 'credit') return 'credit';
  if (type === 'loan') return 'loan';
  if (type === 'depository') return subtype === 'savings' || subtype === 'cd' || subtype === 'money market' ? 'savings' : 'checking';
  return 'other';
}

/** The books' own account a bank account's transactions post against. Loans and other accounts have none. */
async function makeLedgerAccount(name: string, kind: AccountKind): Promise<string | null> {
  if (kind === 'loan' || kind === 'other') return null;
  const a = await createAccount({ name, accountType: kind === 'credit' ? 'Credit Card' : 'Bank', accountSubType: kind === 'credit' ? 'CreditCard' : kind === 'savings' ? 'Savings' : 'Checking', description: 'Created when this account was connected to the bank.' });
  return a.Id;
}

export async function createLinkToken(userId: string): Promise<{ linkToken: string }> {
  const r = await plaid.createLinkToken(userId, BRAND.name);
  return { linkToken: r.link_token };
}

/** The bank sign-in finished in the browser: swap the one-time public token for a lasting one, store it sealed, list the accounts, and pull the first transactions. */
export async function connectBank(raw: unknown, actor: string | null): Promise<{ connectionId: string; accounts: number; added: number }> {
  const b = asRecord(raw);
  const publicToken = text(b.publicToken, 'Public token', { max: 500 });
  const institutionName = optText(b.institutionName, 'Bank name', 120);
  const { access_token, item_id } = await plaid.exchangePublicToken(publicToken);
  const db = getDb();
  const [dup] = await db.select({ id: bankConnections.id }).from(bankConnections).where(and(eq(bankConnections.provider, 'plaid'), eq(bankConnections.externalId, item_id)));
  if (dup) throw new ConflictError('This bank sign-in is already connected.');
  const list = await plaid.getAccounts(access_token);
  const name = institutionName ?? (list.item.institution_id ? await plaid.getInstitutionName(list.item.institution_id) : null) ?? 'Bank';
  const [conn] = await db
    .insert(bankConnections)
    .values({ provider: 'plaid', institutionId: list.item.institution_id, institutionName: name, externalId: item_id, accessTokenEnc: sealToken(access_token), createdBy: actor })
    .returning();
  for (const a of list.accounts) {
    const kind = kindFromPlaid(a.type, a.subtype);
    const label = `${name} ${a.name}${a.mask ? ` ···${a.mask}` : ''}`.slice(0, 120);
    const ledgerAccountId = await makeLedgerAccount(label, kind);
    await db.insert(bankAccounts).values({
      connectionId: conn.id,
      externalId: a.account_id,
      name: a.name,
      officialName: a.official_name,
      mask: a.mask,
      kind,
      currency: a.balances.iso_currency_code ?? 'USD',
      balanceCurrent: a.balances.current === null ? null : round2(a.balances.current).toFixed(2),
      balanceAvailable: a.balances.available === null ? null : round2(a.balances.available).toFixed(2),
      balanceAt: new Date(),
      ledgerAccountId,
    });
  }
  await recordAuditLog({ entityType: 'bank_connection', entityId: conn.id, action: 'create', after: { institution: name, accounts: list.accounts.length } });
  let added = 0;
  try {
    added = (await syncConnection(conn.id)).added;
  } catch {
    // The connection itself is saved; the first sync can be retried with "Sync now".
  }
  return { connectionId: conn.id, accounts: list.accounts.length, added };
}

export interface SyncResult {
  added: number;
  removed: number;
  processed: { matched: number; toReview: number; autoPosted: number; needsAttention: number } | null;
}

/** Pull what is new at the bank: balances, then transactions since the last sync. Settled transactions only; pending ones appear once they settle. */
export async function syncConnection(connectionId: string): Promise<SyncResult> {
  const db = getDb();
  const [conn] = await db.select().from(bankConnections).where(eq(bankConnections.id, connectionId));
  if (!conn) throw new NotFoundError('Bank connection not found.');
  const token = openToken(conn.accessTokenEnc);
  const mine = await db.select().from(bankAccounts).where(eq(bankAccounts.connectionId, connectionId));
  const byExternal = new Map(mine.filter((a) => a.externalId).map((a) => [a.externalId as string, a]));
  let added = 0;
  let removed = 0;
  try {
    const fresh = await plaid.getAccounts(token);
    for (const a of fresh.accounts) {
      const row = byExternal.get(a.account_id);
      if (!row) continue;
      await db
        .update(bankAccounts)
        .set({
          balanceCurrent: a.balances.current === null ? null : round2(a.balances.current).toFixed(2),
          balanceAvailable: a.balances.available === null ? null : round2(a.balances.available).toFixed(2),
          balanceAt: new Date(),
          updatedAt: new Date(),
        })
        .where(eq(bankAccounts.id, row.id));
    }
    let cursor = conn.syncCursor;
    for (let page = 0; page < 40; page++) {
      const r = await plaid.syncTransactions(token, cursor);
      const rows = [...r.added, ...r.modified]
        .filter((t) => !t.pending)
        .flatMap((t) => {
          const acct = byExternal.get(t.account_id);
          if (!acct?.ledgerAccountId) return [];
          const description = (t.merchant_name ? `${t.merchant_name} — ${t.name}` : t.name).slice(0, 300);
          // The bank says positive = money out; the books use a statement's sign: money out is negative.
          return [{ accountId: acct.ledgerAccountId, txnDate: t.date, description, amount: round2(-t.amount).toFixed(2), fingerprint: `plaid:${t.transaction_id}`, merchantKey: merchantKey(description) }];
        });
      if (rows.length) added += (await db.insert(bankTransactions).values(rows).onConflictDoNothing().returning({ id: bankTransactions.id })).length;
      const gone = r.removed.map((x) => `plaid:${x.transaction_id}`);
      if (gone.length) {
        // Only lines nobody has acted on are withdrawn; anything already posted to the books stays and is for a person to reverse.
        removed += (await db.delete(bankTransactions).where(and(inArray(bankTransactions.fingerprint, gone), inArray(bankTransactions.status, ['new', 'review']))).returning({ id: bankTransactions.id })).length;
      }
      cursor = r.next_cursor;
      await db.update(bankConnections).set({ syncCursor: cursor, updatedAt: new Date() }).where(eq(bankConnections.id, connectionId));
      if (!r.has_more) break;
    }
    await db.update(bankConnections).set({ status: 'active', lastError: null, lastSyncedAt: new Date(), updatedAt: new Date() }).where(eq(bankConnections.id, connectionId));
  } catch (err) {
    const code = err instanceof plaid.ProviderError ? err.code : undefined;
    const message = err instanceof Error ? err.message : 'Sync failed.';
    await db
      .update(bankConnections)
      .set({ status: code === 'ITEM_LOGIN_REQUIRED' ? 'login_required' : 'error', lastError: message.slice(0, 300), updatedAt: new Date() })
      .where(eq(bankConnections.id, connectionId));
    throw err;
  }
  const processed = added > 0 ? await runBookkeeping() : null;
  return { added, removed, processed };
}

export async function disconnectBank(idRaw: unknown): Promise<void> {
  const id = uuid(idRaw, 'Connection');
  const db = getDb();
  const [conn] = await db.select().from(bankConnections).where(eq(bankConnections.id, id));
  if (!conn) throw new NotFoundError('Bank connection not found.');
  // Tell the provider first so the bank stops sharing; if that fails the connection stays so it can be tried again.
  try {
    await plaid.removeItem(openToken(conn.accessTokenEnc));
  } catch (err) {
    if (!(err instanceof plaid.ProviderError) || err.code !== 'ITEM_NOT_FOUND') throw err;
  }
  // The accounts and the transactions already brought into the books stay: they are records. Only the live link is cut.
  await db.update(bankAccounts).set({ connectionId: null, externalId: null, updatedAt: new Date() }).where(eq(bankAccounts.connectionId, id));
  await db.delete(bankConnections).where(eq(bankConnections.id, id));
  await recordAuditLog({ entityType: 'bank_connection', entityId: id, action: 'delete', before: { institution: conn.institutionName } });
}

export async function addManualAccount(raw: unknown): Promise<BankAccountView> {
  const b = asRecord(raw);
  const name = text(b.name, 'Account name', { max: 120 });
  const kind = oneOf(b.kind ?? 'checking', 'Account kind', ACCOUNT_KINDS);
  const mask = optText(b.mask, 'Last four digits', 4);
  if (mask && !/^\d{1,4}$/.test(mask)) throw new ValidationError('Last four digits must be numbers.');
  const balance = optMoney(b.balance, 'Balance', { min: -999_999_999_999.99, allowZero: true });
  const existing = optUuid(b.ledgerAccountId, 'Ledger account');
  const ledgerAccountId = existing ?? (await makeLedgerAccount(name, kind));
  const [row] = await getDb()
    .insert(bankAccounts)
    .values({ name, kind, mask: mask ?? null, balanceCurrent: balance === undefined ? null : round2(balance).toFixed(2), balanceAt: balance === undefined ? null : new Date(), ledgerAccountId })
    .returning();
  await recordAuditLog({ entityType: 'bank_account', entityId: row.id, action: 'create', after: { name, kind, manual: true } });
  return view(row, null);
}

export async function updateBankAccount(idRaw: unknown, raw: unknown): Promise<void> {
  const id = uuid(idRaw, 'Account');
  const b = asRecord(raw);
  const db = getDb();
  const [row] = await db.select().from(bankAccounts).where(eq(bankAccounts.id, id));
  if (!row) throw new NotFoundError('Bank account not found.');
  const set: Partial<typeof bankAccounts.$inferInsert> = { updatedAt: new Date() };
  if (b.name !== undefined) set.name = text(b.name, 'Account name', { max: 120 });
  if (b.ledgerAccountId !== undefined) {
    if (b.ledgerAccountId === null || b.ledgerAccountId === '') set.ledgerAccountId = null;
    else {
      const ledgerId = uuid(b.ledgerAccountId, 'Ledger account');
      const [l] = await db.select({ type: accounts.accountType }).from(accounts).where(eq(accounts.id, ledgerId));
      if (!l) throw new NotFoundError('Ledger account not found.');
      if (l.type !== 'Bank' && l.type !== 'Credit Card') throw new ValidationError('Choose a bank or credit card account from the chart of accounts.');
      set.ledgerAccountId = ledgerId;
    }
  }
  if (b.active !== undefined) set.active = Boolean(b.active);
  if (row.connectionId === null && b.balance !== undefined) {
    const v = optMoney(b.balance, 'Balance', { min: -999_999_999_999.99, allowZero: true });
    set.balanceCurrent = v === undefined ? null : round2(v).toFixed(2);
    set.balanceAt = new Date();
  }
  await db.update(bankAccounts).set(set).where(eq(bankAccounts.id, id));
  await recordAuditLog({ entityType: 'bank_account', entityId: id, action: 'update', before: { name: row.name, ledgerAccountId: row.ledgerAccountId, active: row.active }, after: { name: set.name ?? row.name, ledgerAccountId: set.ledgerAccountId ?? row.ledgerAccountId, active: set.active ?? row.active } });
}

// ---------------------------------------------------------------------------
// Business checking: a closer look at one account
// ---------------------------------------------------------------------------

export interface TxnView {
  id: string;
  date: string;
  description: string;
  amount: number;
  status: string;
}

export async function listAccountTransactions(ledgerAccountId: string, limit = 100): Promise<TxnView[]> {
  const rows = await getDb()
    .select({ id: bankTransactions.id, date: bankTransactions.txnDate, description: bankTransactions.description, amount: bankTransactions.amount, status: bankTransactions.status })
    .from(bankTransactions)
    .where(eq(bankTransactions.accountId, ledgerAccountId))
    .orderBy(desc(bankTransactions.txnDate), desc(bankTransactions.createdAt))
    .limit(limit);
  return rows.map((r) => ({ ...r, amount: Number(r.amount) }));
}

export async function monthTotals(ledgerAccountId: string): Promise<{ moneyIn: number; moneyOut: number }> {
  const [r] = await getDb()
    .select({
      moneyIn: sql<string>`coalesce(sum(${bankTransactions.amount}) filter (where ${bankTransactions.amount} > 0), 0)`,
      moneyOut: sql<string>`coalesce(sum(${bankTransactions.amount}) filter (where ${bankTransactions.amount} < 0), 0)`,
    })
    .from(bankTransactions)
    .where(and(eq(bankTransactions.accountId, ledgerAccountId), sql`${bankTransactions.txnDate} >= date_trunc('month', current_date)`));
  return { moneyIn: Number(r?.moneyIn ?? 0), moneyOut: Math.abs(Number(r?.moneyOut ?? 0)) };
}

// ---------------------------------------------------------------------------
// Payouts: money that has gone out of the company's accounts
// ---------------------------------------------------------------------------

export interface PayoutRow {
  id: string;
  date: string;
  kind: 'Bill payment' | 'Transfer';
  to: string;
  from: string;
  amount: number;
  reference: string | null;
  href: string;
}

export async function listPayouts(limit = 100): Promise<PayoutRow[]> {
  const db = getDb();
  const [pays, moves, accs] = await Promise.all([
    db
      .select({ id: billPayments.id, date: billPayments.paymentDate, amount: billPayments.amount, bank: billPayments.bankAccountId, vendor: vendors.displayName, doc: bills.docNumber })
      .from(billPayments)
      .innerJoin(vendors, eq(vendors.id, billPayments.vendorId))
      .innerJoin(bills, eq(bills.id, billPayments.billId))
      .orderBy(desc(billPayments.paymentDate))
      .limit(limit),
    db.select().from(transfers).orderBy(desc(transfers.txnDate)).limit(limit),
    db.select({ id: accounts.id, name: accounts.name }).from(accounts),
  ]);
  const name = new Map(accs.map((a) => [a.id, a.name]));
  const rows: PayoutRow[] = [
    ...pays.map((p) => ({ id: p.id, date: p.date, kind: 'Bill payment' as const, to: p.vendor, from: name.get(p.bank) ?? '', amount: Number(p.amount), reference: p.doc, href: '/dashboard/bills' })),
    ...moves.map((t) => ({ id: t.id, date: t.txnDate, kind: 'Transfer' as const, to: name.get(t.toAccountId) ?? '', from: name.get(t.fromAccountId) ?? '', amount: Number(t.amount), reference: t.memo, href: '/dashboard/transfers' })),
  ];
  return rows.sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0)).slice(0, limit);
}
