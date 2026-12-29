import assert from 'node:assert/strict';
import { sealToken, openToken } from '../../src/lib/banking/vault';

process.env.SESSION_SECRET ??= 'qa-secret-0123456789abcdef';

// Tokens are sealed: readable only with the key, different every time, and any change to them is detected.
const t1 = sealToken('access-sandbox-abc');
assert.notEqual(t1, sealToken('access-sandbox-abc'), 'a fresh random value each time');
assert.doesNotMatch(t1, /access-sandbox-abc/);
assert.equal(openToken(t1), 'access-sandbox-abc');
const parts = t1.split('.');
assert.throws(() => openToken([parts[0], parts[1], parts[2], Buffer.from('tampered').toString('base64url')].join('.')), 'a changed token is refused');
assert.throws(() => openToken('not-a-token'), /not readable/);
const prevKey = process.env.SESSION_SECRET;
process.env.BANK_TOKEN_KEY = 'a-different-key';
assert.throws(() => openToken(t1), 'the wrong key cannot open it');
delete process.env.BANK_TOKEN_KEY;
assert.equal(openToken(t1), 'access-sandbox-abc');
assert.equal(process.env.SESSION_SECRET, prevKey);

// A pretend Plaid, so the whole flow runs without the internet.
interface Call { path: string; body: Record<string, unknown> }
const calls: Call[] = [];
let syncPage = 0;
let removedAfterFirst = false;
const realFetch = globalThis.fetch;
globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
  const url = String(input);
  if (!url.includes('.plaid.com')) return realFetch(input, init);
  const path = new URL(url).pathname;
  const body = JSON.parse(String(init?.body ?? '{}')) as Record<string, unknown>;
  calls.push({ path, body });
  const ok = (j: unknown) => new Response(JSON.stringify(j), { status: 200 });
  switch (path) {
    case '/link/token/create': return ok({ link_token: 'link-sandbox-1' });
    case '/item/public_token/exchange': return ok({ access_token: 'access-sandbox-secret', item_id: 'item-qa-1' });
    case '/accounts/get':
      return ok({
        item: { institution_id: 'ins_1' },
        accounts: [
          { account_id: 'a-chk', name: 'Plus Checking', official_name: 'Plus Business Checking', mask: '0000', type: 'depository', subtype: 'checking', balances: { current: 1200.5, available: 1100.25, iso_currency_code: 'USD' } },
          { account_id: 'a-cc', name: 'Credit Card', official_name: null, mask: '3333', type: 'credit', subtype: 'credit card', balances: { current: 410, available: null, iso_currency_code: 'USD' } },
          { account_id: 'a-loan', name: 'Term Loan', official_name: null, mask: '5555', type: 'loan', subtype: 'commercial', balances: { current: 9000, available: null, iso_currency_code: 'USD' } },
        ],
      });
    case '/institutions/get_by_id': return ok({ institution: { name: 'QA First Bank' } });
    case '/transactions/sync':
      syncPage += 1;
      if (syncPage === 1) {
        return ok({
          added: [
            { transaction_id: 'qa-t1', account_id: 'a-chk', date: '2026-12-01', name: 'ACME SUPPLIES 123', merchant_name: 'Acme Supplies', amount: 250.0, pending: false },
            { transaction_id: 'qa-t2', account_id: 'a-chk', date: '2026-12-02', name: 'CUSTOMER PAYMENT', amount: -900.0, pending: false },
            { transaction_id: 'qa-t3', account_id: 'a-chk', date: '2026-12-03', name: 'COFFEE (pending)', amount: 4.5, pending: true },
            { transaction_id: 'qa-t4', account_id: 'a-cc', date: '2026-12-04', name: 'SOFTWARE SUBSCRIPTION', amount: 49.0, pending: false },
            { transaction_id: 'qa-t5', account_id: 'a-loan', date: '2026-12-05', name: 'LOAN PAYMENT', amount: 300.0, pending: false },
          ],
          modified: [], removed: [], next_cursor: 'c1', has_more: true,
        });
      }
      if (syncPage === 2) return ok({ added: [{ transaction_id: 'qa-t6', account_id: 'a-chk', date: '2026-12-06', name: 'OFFICE RENT', amount: 1000.0, pending: false }], modified: [], removed: [], next_cursor: 'c2', has_more: false });
      // Later syncs: the same lines come again (must not duplicate), one is withdrawn by the bank, and the pending one settles.
      return ok({
        added: [{ transaction_id: 'qa-t1', account_id: 'a-chk', date: '2026-12-01', name: 'ACME SUPPLIES 123', merchant_name: 'Acme Supplies', amount: 250.0, pending: false }, { transaction_id: 'qa-t3', account_id: 'a-chk', date: '2026-12-03', name: 'COFFEE', amount: 4.5, pending: false }],
        modified: [], removed: removedAfterFirst ? [] : [{ transaction_id: 'qa-t6' }], next_cursor: 'c3', has_more: false,
      });
    case '/item/remove': return ok({});
    default: return new Response(JSON.stringify({ error_code: 'NOT_FOUND', error_message: `unexpected ${path}` }), { status: 404 });
  }
}) as typeof fetch;

async function main() {
  const plaid = await import('../../src/lib/banking/plaid');

  // Not set up: refused with a plain message, nothing is called.
  delete process.env.PLAID_CLIENT_ID;
  delete process.env.PLAID_SECRET;
  assert.equal(plaid.plaidConfigured(), false);
  await assert.rejects(() => plaid.createLinkToken('u1', 'App'), (e: unknown) => e instanceof plaid.ProviderError && e.code === 'NOT_CONFIGURED');
  assert.equal(calls.length, 0);
  process.env.PLAID_CLIENT_ID = 'qa-client';
  process.env.PLAID_SECRET = 'qa-secret';
  assert.equal(plaid.plaidEnv(), 'sandbox');
  assert.equal((await plaid.createLinkToken('u1', 'App')).link_token, 'link-sandbox-1');
  assert.equal(calls[0]!.body.client_id, 'qa-client');

  if (!process.env.DATABASE_URL) { console.log('banking: ok (provider and vault only; set DATABASE_URL for the database checks)'); return; }

  const { eq, like, inArray } = await import('drizzle-orm');
  const { getDb } = await import('../../src/db/client');
  const { accounts, auditLog, bankAccounts, bankConnections, bankTransactions } = await import('../../src/db/schema');
  const svc = await import('../../src/lib/banking/service');
  const db = getDb();

  // Start clean so the test can be run again.
  await db.delete(bankTransactions).where(like(bankTransactions.fingerprint, 'plaid:qa-%'));
  await db.delete(bankConnections).where(like(bankConnections.institutionName, 'QA %'));
  await db.delete(bankAccounts).where(like(bankAccounts.name, 'QA %'));

  const r = await svc.connectBank({ publicToken: 'public-sandbox-1', institutionName: 'QA First Bank' }, 'QA');
  assert.equal(r.accounts, 3);
  assert.equal(r.added, 4, 'settled lines on accounts that have books accounts: 2 checking + 1 card + page 2 rent; pending and the loan are left out');

  // The token is stored sealed, never in the clear.
  const [conn] = await db.select().from(bankConnections).where(eq(bankConnections.id, r.connectionId));
  assert.ok(conn);
  assert.doesNotMatch(conn.accessTokenEnc, /access-sandbox-secret/);
  assert.equal(openToken(conn.accessTokenEnc), 'access-sandbox-secret');
  assert.equal(conn.status, 'active');
  assert.ok(conn.lastSyncedAt);

  // Each account got a books account of the right type; the loan has none.
  const accs = await db.select().from(bankAccounts).where(eq(bankAccounts.connectionId, conn.id));
  const byName = Object.fromEntries(accs.map((a) => [a.name, a]));
  assert.equal(byName['Plus Checking']!.kind, 'checking');
  assert.equal(byName['Credit Card']!.kind, 'credit');
  assert.equal(byName['Term Loan']!.ledgerAccountId, null);
  assert.equal(byName['Plus Checking']!.balanceCurrent, '1200.50');
  const [chkLedger] = await db.select().from(accounts).where(eq(accounts.id, byName['Plus Checking']!.ledgerAccountId!));
  assert.equal(chkLedger!.accountType, 'Bank');
  const [ccLedger] = await db.select().from(accounts).where(eq(accounts.id, byName['Credit Card']!.ledgerAccountId!));
  assert.equal(ccLedger!.accountType, 'Credit Card');

  // Signs follow a statement: money out is negative. The pending line waits.
  const lines = await db.select().from(bankTransactions).where(like(bankTransactions.fingerprint, 'plaid:qa-%'));
  const amt = (id: string) => lines.find((l) => l.fingerprint === `plaid:${id}`)?.amount;
  assert.equal(amt('qa-t1'), '-250.00');
  assert.equal(amt('qa-t2'), '900.00');
  assert.equal(amt('qa-t4'), '-49.00');
  assert.equal(amt('qa-t6'), '-1000.00');
  assert.equal(amt('qa-t3'), undefined, 'pending lines are not brought in until they settle');
  assert.equal(amt('qa-t5'), undefined, 'loans have no books account');
  assert.match(lines.find((l) => l.fingerprint === 'plaid:qa-t1')!.description, /Acme Supplies/);

  // Connecting the same bank sign-in twice is refused.
  await assert.rejects(() => svc.connectBank({ publicToken: 'public-sandbox-1', institutionName: 'QA First Bank' }, 'QA'), /already connected/);

  // A later sync: nothing is duplicated, the settled coffee arrives, the withdrawn rent line goes (nobody had acted on it).
  const s = await svc.syncConnection(conn.id);
  assert.equal(s.added, 1, 'only the coffee is new');
  assert.equal(s.removed, 1, 'the withdrawn line is removed');
  const after = await db.select().from(bankTransactions).where(like(bankTransactions.fingerprint, 'plaid:qa-%'));
  assert.equal(after.length, 4, 't1, t2, t4, t3 remain');
  assert.equal(after.filter((l) => l.fingerprint === 'plaid:qa-t1').length, 1);

  // Linking an account to the books is checked: only bank or card accounts.
  const [expense] = await db.insert(accounts).values({ name: 'QA Rent Expense', accountType: 'Expense' }).returning();
  await assert.rejects(() => svc.updateBankAccount(byName['Plus Checking']!.id, { ledgerAccountId: expense!.id }), /bank or credit card/);
  await svc.updateBankAccount(byName['Term Loan']!.id, { ledgerAccountId: byName['Plus Checking']!.ledgerAccountId });
  await svc.updateBankAccount(byName['Term Loan']!.id, { ledgerAccountId: null });
  await db.delete(accounts).where(eq(accounts.id, expense!.id));

  // Added by hand: gets its own books account; bad digits are refused.
  const manual = await svc.addManualAccount({ name: 'QA Petty Cash Bank', kind: 'savings', mask: '4242', balance: 75.5 });
  assert.equal(manual.manual, true);
  assert.equal(manual.balanceCurrent, 75.5);
  await assert.rejects(() => svc.addManualAccount({ name: 'QA Bad', mask: '12ab' }), /numbers/);
  await assert.rejects(() => svc.addManualAccount({ name: '' }), /required|name/i);

  const overview = await svc.getBankingOverview();
  assert.equal(overview.configured, true);
  const mine = overview.connections.find((c) => c.id === conn.id)!;
  assert.equal(mine.accounts.length, 3);
  assert.ok(overview.manual.some((m) => m.name === 'QA Petty Cash Bank'));
  const checkingTxns = await svc.listAccountTransactions(byName['Plus Checking']!.ledgerAccountId!);
  assert.ok(checkingTxns.length >= 2 && typeof checkingTxns[0]!.amount === 'number');
  const totals = await svc.monthTotals(byName['Plus Checking']!.ledgerAccountId!);
  assert.ok(totals.moneyIn >= 0 && totals.moneyOut >= 0);
  assert.ok(Array.isArray(await svc.listPayouts()));

  // A failing sync is recorded on the connection and does not lose anything; a sign-in-again error is its own status.
  const realFetchInner = globalThis.fetch;
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    if (String(input).includes('/transactions/sync') || String(input).includes('/accounts/get')) return new Response(JSON.stringify({ error_code: 'ITEM_LOGIN_REQUIRED', error_message: 'the login details of this item have changed' }), { status: 400 });
    return realFetchInner(input, init);
  }) as typeof fetch;
  await assert.rejects(() => svc.syncConnection(conn.id), /login details/);
  globalThis.fetch = realFetchInner;
  const [broken] = await db.select().from(bankConnections).where(eq(bankConnections.id, conn.id));
  assert.equal(broken!.status, 'login_required');
  assert.match(broken!.lastError ?? '', /login details/);

  // Disconnecting tells the provider, drops the live link and token, and keeps the accounts and the lines already in the books.
  removedAfterFirst = true;
  await svc.disconnectBank(conn.id);
  assert.ok(calls.some((c) => c.path === '/item/remove' && c.body.access_token === 'access-sandbox-secret'));
  assert.equal((await db.select().from(bankConnections).where(eq(bankConnections.id, conn.id))).length, 0);
  const kept = await db.select().from(bankAccounts).where(inArray(bankAccounts.id, accs.map((a) => a.id)));
  assert.equal(kept.length, 3, 'the accounts stay');
  assert.ok(kept.every((a) => a.connectionId === null), 'but they are no longer connected');
  assert.equal((await db.select().from(bankTransactions).where(like(bankTransactions.fingerprint, 'plaid:qa-%'))).length, 4, 'transactions already brought in stay');
  await assert.rejects(() => svc.disconnectBank(conn.id), /not found/i);

  // Who did what is on the audit trail.
  const trail = await db.select().from(auditLog).where(inArray(auditLog.entityType, ['bank_connection', 'bank_account']));
  assert.ok(trail.some((t) => t.entityType === 'bank_connection' && t.action === 'create'));
  assert.ok(trail.some((t) => t.entityType === 'bank_connection' && t.action === 'delete'));
  assert.ok(trail.some((t) => t.entityType === 'bank_account' && t.action === 'update'));
  assert.doesNotMatch(JSON.stringify(trail), /access-sandbox-secret/, 'no secret ever reaches the trail');

  // Leave nothing behind: other checks count the lines waiting for review across the whole database.
  await db.delete(bankTransactions).where(like(bankTransactions.fingerprint, 'plaid:qa-%'));
  await db.delete(bankAccounts).where(inArray(bankAccounts.id, [...accs.map((a) => a.id), manual.id]));
  await db.delete(accounts).where(inArray(accounts.id, [byName['Plus Checking']!.ledgerAccountId!, byName['Credit Card']!.ledgerAccountId!]));
  const [pettyLedger] = await db.select({ id: accounts.id }).from(accounts).where(like(accounts.name, 'QA Petty Cash Bank'));
  if (pettyLedger) await db.delete(accounts).where(eq(accounts.id, pettyLedger.id));

  console.log('banking: ok');
}

main().then(() => process.exit(0), (e) => { console.error(e); process.exit(1); });
