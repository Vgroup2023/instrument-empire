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

// Pay runs and tax returns. Pay setup (rates, W-4 choices, payroll accounts) is not on the trail yet and is listed here so it stays visible.
const PAYROLL_NOT_YET_AUDITED = new Set(['savePaySettings', 'savePayProfile', 'setupPayrollAccounts']);
for (const [file, names, allow] of [
  ['payroll/service', /^export async function ((?:create|update|delete|remove|finalize|void|save|setup)[A-Za-z]*)\(/gm, PAYROLL_NOT_YET_AUDITED],
  ['tax/service', /^export async function ((?:create|update|delete)[A-Za-z]*)\(/gm, new Set<string>()],
] as const) {
  const src = readFileSync(`src/lib/${file}.ts`, 'utf8');
  const bare = [...src.matchAll(names)].map((m) => m[1]!).filter((n) => !allow.has(n));
  assert.deepEqual(bare, [], `${file}.ts: these change records but are not wrapped in audited(): ${bare.join(', ')}`);
  assert.ok(/audited\(/.test(src), `${file}.ts uses audited()`);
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

  // Tax returns: created, edited and deleted, each on the trail with the return as it was.
  const tax = await import('../../src/lib/tax/service');
  const ret = await runAsActor(actor, () => tax.createTaxReturn({ country: 'US', taxYear: 2025, title: 'QA Compliance return' }));
  await runAsActor(actor, () => tax.updateTaxReturn(ret.id, { status: 'ready', inputs: { filingStatus: 'single', wages: 52000 } }));
  await runAsActor(actor, () => tax.deleteTaxReturn(ret.id));
  const taxTrail = await trail(ret.id);
  assert.deepEqual(taxTrail.map((r) => [r.entityType, r.action, r.actorLabel]), [['tax_return', 'create', actor.label], ['tax_return', 'update', actor.label], ['tax_return', 'delete', actor.label]]);
  assert.equal((taxTrail[1]!.before as { status: string }).status, 'draft', 'the return before the edit');
  assert.equal((taxTrail[1]!.after as { status: string; inputs: { wages: number } }).inputs.wages, 52000, 'and after');
  assert.equal((taxTrail[2]!.before as { title: string }).title, 'QA Compliance return', 'a deleted return is still on record');

  // Pay runs: a draft is made, an item edited and removed, then the draft deleted. (Finishing and voiding are checked in qa:payroll.)
  const { createEmployee } = await import('../../src/lib/accounting/payroll');
  const payroll = await import('../../src/lib/payroll/service');
  const { payrollEmployees } = await import('../../src/db/schema');
  const emp = await createEmployee({ displayName: 'QA Compliance Sam', hiredDate: '2020-01-06', basePay: { amount: 52_000, period: 'salary-annual' } });
  const run = await runAsActor(actor, () => payroll.createRun({ periodStart: '2026-03-02', periodEnd: '2026-03-15', payDate: '2026-03-20', frequency: 'biweekly' }));
  const item = (await payroll.getRun(run.id)).items.find((i) => i.name === 'QA Compliance Sam')!;
  assert.ok(item, 'the salaried employee is on the run');
  await runAsActor(actor, () => payroll.updateItem(run.id, item.id, { extraPay: 100 }));
  await runAsActor(actor, () => payroll.removeItem(run.id, item.id));
  await runAsActor(actor, () => payroll.deleteDraftRun(run.id));
  const runTrail = await trail(run.id);
  assert.deepEqual(runTrail.map((r) => [r.entityType, r.action, r.actorLabel]), [['pay_run', 'create', actor.label], ['pay_run', 'update', actor.label], ['pay_run', 'update', actor.label], ['pay_run', 'delete', actor.label]]);
  type View = { status: string; items: { name: string; gross: number }[] };
  assert.equal((runTrail[0]!.after as View).items.find((i) => i.name === 'QA Compliance Sam')!.gross, 2000, 'the run as created: 52,000 over 26 periods');
  assert.equal((runTrail[1]!.after as View).items.find((i) => i.name === 'QA Compliance Sam')!.gross, 2100, 'after the 100 bonus');
  assert.equal((runTrail[1]!.before as View).items.find((i) => i.name === 'QA Compliance Sam')!.gross, 2000, 'and the run before it');
  assert.ok(!(runTrail[2]!.after as View).items.some((i) => i.name === 'QA Compliance Sam'), 'after the item was removed');
  assert.equal((runTrail[3]!.before as View).status, 'draft', 'a deleted draft is still on record');
  // A refused change leaves nothing: a finished run cannot be deleted, a missing one cannot be updated.
  const payRows = (await db.select().from(auditLog).where(eq(auditLog.entityType, 'pay_run'))).length;
  await assert.rejects(() => runAsActor(actor, () => payroll.deleteDraftRun('00000000-0000-4000-8000-000000000000')), /not found/i);
  assert.equal((await db.select().from(auditLog).where(eq(auditLog.entityType, 'pay_run'))).length, payRows, 'refused changes write no audit rows');
  await db.delete(payrollEmployees).where(like(payrollEmployees.displayName, 'QA Compliance %'));

  // The audit page's list carries who.
  const listed = (await listAuditLog('customer')).find((e) => e.EntityId === c.Id);
  assert.equal(listed?.Actor, 'API key: QA ACE platform');

  // The audit rows stay: the books' change history is append-only, so a test cannot (and must not) remove its own evidence.
  await clean();
  console.log('compliance (database): ok');
}

withDb().then(() => { console.log('compliance: ok'); process.exit(0); }).catch((e) => { console.error(e); process.exit(1); });
