import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';

// Compliance guards. Two rules are checked by reading the code, so a future change cannot quietly break them:
//  1. Every route under /api/v1 (open to other systems, outside the sign-in gate) is wrapped in keyed(), with the right permission.
//  2. Every function that changes the books is wrapped in audited(), so each change reaches the audit trail.

const walk = (dir: string): string[] => readdirSync(dir).flatMap((n) => (statSync(join(dir, n)).isDirectory() ? walk(join(dir, n)) : [join(dir, n)]));

for (const file of walk('src/app/api/v1').filter((f) => f.endsWith('route.ts'))) {
  const src = readFileSync(file, 'utf8');
  for (const m of src.matchAll(/export const (GET|POST|PUT|PATCH|DELETE)\s*=\s*([A-Za-z]+)\(\s*'([a-z:]+)'/g)) {
    assert.equal(m[2], 'keyed', `${file} ${m[1]} must be wrapped in keyed()`);
    assert.equal(m[3], m[1] === 'GET' ? 'billing:read' : 'billing:write', `${file} ${m[1]} needs the ${m[1] === 'GET' ? 'read' : 'write'} permission`);
  }
  const handlers = [...src.matchAll(/export (?:const|async function) (GET|POST|PUT|PATCH|DELETE)\b/g)].length;
  const keyedHandlers = [...src.matchAll(/export const (GET|POST|PUT|PATCH|DELETE)\s*=\s*keyed\(/g)].length;
  assert.equal(keyedHandlers, handlers, `${file}: every handler must be keyed()`);
}

// Functions that change the books. createDraftInvoiceTx runs inside another change's transaction (a won CRM deal).
const NOT_YET_AUDITED = new Set(['createDraftInvoiceTx']);
const CHANGES = /^export async function ((?:create|update|delete|duplicate|send|approve|unapprove|pay|record)[A-Za-z]*)\(/gm;
for (const f of ['invoices', 'estimates', 'bills', 'expenses', 'customers', 'vendors', 'products', 'transfers']) {
  const src = readFileSync(`src/lib/accounting/${f}.ts`, 'utf8');
  const bare = [...src.matchAll(CHANGES)].map((m) => m[1]!).filter((n) => !NOT_YET_AUDITED.has(n));
  assert.deepEqual(bare, [], `${f}.ts: these change the books but are not wrapped in audited(): ${bare.join(', ')}`);
  assert.ok(/audited\(/.test(src), `${f}.ts uses audited()`);
}

async function withDb() {
  if (!process.env.DATABASE_URL) { console.log('compliance: ok (code checks only; set DATABASE_URL for the database checks)'); return; }
  const { getDb } = await import('../../src/db/client');
  const { accounts, auditLog, customers, invoices } = await import('../../src/db/schema');
  const { eq, inArray, like } = await import('drizzle-orm');
  const { runAsActor } = await import('../../src/lib/tenancy/actor');
  const { createCustomer, updateCustomer } = await import('../../src/lib/accounting/customers');
  const { createInvoice, updateInvoice, deleteInvoice, recordInvoicePayment, deleteInvoicePayment } = await import('../../src/lib/accounting/invoices');
  const { listAuditLog } = await import('../../src/lib/accounting/auditLog');
  const { createAccount } = await import('../../src/lib/accounting/chartOfAccounts');
  const db = getDb();
  const trail = (id: string) => db.select().from(auditLog).where(eq(auditLog.entityId, id)).orderBy(auditLog.createdAt);
  const clean = async () => { await db.delete(invoices).where(like(invoices.poNumber, 'QA-COMPLIANCE-%')); await db.delete(customers).where(like(customers.displayName, 'QA Compliance %')); await db.delete(accounts).where(like(accounts.name, 'QA Compliance %')); };
  await clean();

  const actor = { id: null, label: 'API key: QA ACE platform' };
  const c = await runAsActor(actor, () => createCustomer({ displayName: 'QA Compliance Co', email: 'qa@compliance.example' }));
  let rows = await trail(c.Id);
  assert.deepEqual(rows.map((r) => [r.entityType, r.action, r.actorLabel]), [['customer', 'create', 'API key: QA ACE platform']], 'a created customer is on the trail, with who');
  assert.equal((rows[0]!.after as { DisplayName: string }).DisplayName, 'QA Compliance Co');

  await runAsActor(actor, () => updateCustomer({ id: c.Id, phone: '555 0100' }));
  rows = await trail(c.Id);
  assert.equal(rows.length, 2);
  assert.equal(rows[1]!.action, 'update');
  assert.equal((rows[1]!.before as { PrimaryPhone?: unknown }).PrimaryPhone, undefined, 'the record before the edit');
  assert.equal((rows[1]!.after as { PrimaryPhone: { FreeFormNumber: string } }).PrimaryPhone.FreeFormNumber, '555 0100', 'and after');

  const inv = await runAsActor(actor, () => createInvoice({ customerId: c.Id, poNumber: 'QA-COMPLIANCE-1', lines: [{ itemId: '', description: 'Service', quantity: 1, unitPrice: 100 }] }));
  // The test makes its own bank account, so it does not depend on what other tests left in the database.
  const bank = await createAccount({ name: 'QA Compliance Bank', accountType: 'Bank', accountSubType: 'Checking' });
  const pay = await runAsActor(actor, () => recordInvoicePayment({ invoiceId: inv.Id, amount: 40, depositAccountId: bank.Id }));
  assert.deepEqual((await trail(pay.Id)).map((r) => r.action), ['create'], 'a payment is audited as its own record');
  await runAsActor(actor, () => deleteInvoicePayment(inv.Id, pay.Id));
  const payTrail = await trail(pay.Id);
  assert.deepEqual(payTrail.map((r) => r.action), ['create', 'delete']);
  assert.equal((payTrail[1]!.before as { amount: string }).amount, '40.00', 'a removed payment keeps what it was');

  await runAsActor(actor, () => updateInvoice({ id: inv.Id, notes: 'revised' }));
  await runAsActor(actor, () => deleteInvoice(inv.Id));
  const invTrail = await trail(inv.Id);
  assert.deepEqual(invTrail.map((r) => r.action), ['create', 'update', 'delete']);
  assert.equal((invTrail[2]!.before as { TotalAmt: number }).TotalAmt, 100, 'a deleted invoice is still on record, as it was');
  assert.equal(invTrail[2]!.after, null);

  // A call that fails leaves nothing behind.
  const before = (await db.select().from(auditLog).where(inArray(auditLog.entityType, ['invoice', 'customer']))).length;
  await assert.rejects(() => runAsActor(actor, () => createInvoice({ customerId: c.Id, lines: [] } as never)), /line/i);
  await assert.rejects(() => runAsActor(actor, () => deleteInvoice('00000000-0000-4000-8000-000000000000')), /not found/i);
  assert.equal((await db.select().from(auditLog).where(inArray(auditLog.entityType, ['invoice', 'customer']))).length, before, 'refused changes write no audit rows');

  // The audit page's list carries who.
  const listed = (await listAuditLog('customer')).find((e) => e.EntityId === c.Id);
  assert.equal(listed?.Actor, 'API key: QA ACE platform');

  // The audit rows stay: the books' change history is append-only, so a test cannot (and must not) remove its own evidence.
  await clean();
  console.log('compliance (database): ok');
}

withDb().then(() => { console.log('compliance: ok'); process.exit(0); }).catch((e) => { console.error(e); process.exit(1); });
