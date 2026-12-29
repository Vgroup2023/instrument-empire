import assert from 'node:assert/strict';
import { daysUntil, perYear } from '../../src/lib/banking/registerShared';

// Counting days to a renewal or payment: whole days from today, negative once it has passed.
const now = new Date('2026-12-29T23:30:00Z');
assert.equal(daysUntil('2026-12-29', now), 0);
assert.equal(daysUntil('2026-12-30', now), 1);
assert.equal(daysUntil('2026-12-28', now), -1);
assert.equal(daysUntil('2027-01-28', now), 30);
assert.equal(daysUntil(null, now), null);
// What a payment adds up to over a year.
assert.equal(perYear(100, 'monthly'), 1200);
assert.equal(perYear(250, 'quarterly'), 1000);
assert.equal(perYear(900, 'annual'), 900);
assert.equal(perYear(null, 'monthly'), 0);

async function main() {
  if (!process.env.DATABASE_URL) { console.log('registers: ok (rules only; set DATABASE_URL for the database checks)'); return; }
  const { inArray, like } = await import('drizzle-orm');
  const { getDb } = await import('../../src/db/client');
  const { auditLog, insurancePolicies, loans } = await import('../../src/db/schema');
  const r = await import('../../src/lib/banking/registers');
  const db = getDb();
  await db.delete(insurancePolicies).where(like(insurancePolicies.carrier, 'QA %'));
  await db.delete(loans).where(like(loans.lender, 'QA %'));

  // Insurance: add, read back, edit, delete.
  const p = await r.createPolicy({ carrier: 'QA Mutual', kind: 'cyber', coverageAmount: 1_000_000, premium: 1200.5, premiumFrequency: 'annual', startDate: '2026-01-01', renewalDate: '2026-12-31', contact: 'Pat' });
  assert.equal(p.kind, 'cyber');
  assert.equal(p.premium, 1200.5);
  assert.ok(p.daysToRenewal !== null);
  assert.ok((await r.listPolicies()).some((x) => x.id === p.id));
  const p2 = await r.updatePolicy(p.id, { premium: 150, premiumFrequency: 'monthly', status: 'cancelled' });
  assert.equal(p2.carrier, 'QA Mutual', 'fields not sent stay as they were');
  assert.equal(p2.premium, 150);
  assert.equal(p2.status, 'cancelled');
  assert.equal(p2.daysToRenewal, null, 'a cancelled policy has no renewal to chase');
  await assert.rejects(() => r.createPolicy({ carrier: 'QA Bad', startDate: '2026-06-01', renewalDate: '2026-01-01' }), /before the start/);
  await assert.rejects(() => r.createPolicy({ carrier: 'QA Bad', kind: 'pirate' }), /Type of cover/);
  await assert.rejects(() => r.createPolicy({ carrier: 'QA Bad', premium: -5 }), /negative|greater/i);
  await assert.rejects(() => r.createPolicy({ carrier: '' }), /required|Insurance company/i);
  await assert.rejects(() => r.updatePolicy('00000000-0000-4000-8000-000000000000', { carrier: 'QA X' }), /not found/i);

  // Lending: add, read back, edit.
  const l = await r.createLoan({ lender: 'QA Bank', name: 'Equipment loan', kind: 'equipment', originalAmount: 50_000, balance: 41_250.75, interestRate: 7.25, paymentAmount: 980, paymentFrequency: 'monthly', nextPaymentDate: '2027-01-15', maturityDate: '2030-01-15' });
  assert.equal(l.balance, 41250.75);
  assert.equal(l.interestRate, 7.25);
  const l2 = await r.updateLoan(l.id, { balance: 40_000 });
  assert.equal(l2.balance, 40000);
  assert.equal(l2.nextPaymentDate, '2027-01-15', 'untouched fields stay');
  // Paid off: nothing left to owe and nothing due.
  const l3 = await r.updateLoan(l.id, { status: 'paid_off' });
  assert.equal(l3.balance, 0);
  assert.equal(l3.nextPaymentDate, null);
  assert.equal(l3.daysToPayment, null);
  await assert.rejects(() => r.createLoan({ lender: 'QA Bank', name: 'X', interestRate: 150 }), /too large|Interest rate/i);
  await assert.rejects(() => r.createLoan({ lender: 'QA Bank', name: 'X', balance: -1 }), /negative|greater/i);
  await assert.rejects(() => r.createLoan({ lender: 'QA Bank', name: 'X', nextPaymentDate: '2031-01-01', maturityDate: '2030-01-01' }), /after the loan matures/);
  await assert.rejects(() => r.createLoan({ lender: 'QA Bank', name: '' }), /required|Loan name/i);

  // The change history records who did what.
  const trail = await db.select().from(auditLog).where(inArray(auditLog.entityType, ['insurance_policy', 'loan']));
  assert.ok(trail.some((t) => t.entityType === 'insurance_policy' && t.entityId === p.id && t.action === 'create'));
  assert.ok(trail.some((t) => t.entityType === 'insurance_policy' && t.entityId === p.id && t.action === 'update'));
  assert.ok(trail.some((t) => t.entityType === 'loan' && t.entityId === l.id && t.action === 'update'));

  await r.deletePolicy(p.id);
  await r.deleteLoan(l.id);
  assert.ok(!(await r.listPolicies()).some((x) => x.id === p.id));
  assert.ok(!(await r.listLoans()).some((x) => x.id === l.id));
  await assert.rejects(() => r.deleteLoan(l.id), /not found/i);
  assert.ok((await db.select().from(auditLog).where(inArray(auditLog.entityType, ['insurance_policy', 'loan']))).some((t) => t.action === 'delete'), 'deletions are on the trail too');

  console.log('registers: ok');
}

main().then(() => process.exit(0), (e) => { console.error(e); process.exit(1); });
