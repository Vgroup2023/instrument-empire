import assert from 'node:assert/strict';
import { CHARGE_KINDS } from '../../src/lib/accounting/customs';

// Rules that need no database: every kind of charge is either pass-through (duties and advances) or the brokerage's own fee.
assert.deepEqual(Object.entries(CHARGE_KINDS).filter(([, k]) => k.passThrough).map(([n]) => n).sort(), ['advance', 'duty', 'government_fee', 'hmf', 'mpf']);
assert.deepEqual(Object.entries(CHARGE_KINDS).filter(([, k]) => !k.passThrough).map(([n]) => n).sort(), ['brokerage_fee', 'isf_fee', 'other_fee']);

async function withDb() {
  if (!process.env.DATABASE_URL) { console.log('customs: ok (rules only; set DATABASE_URL for the database checks)'); return; }
  const { getDb } = await import('../../src/db/client');
  const { customers, invoices } = await import('../../src/db/schema');
  const { like, or } = await import('drizzle-orm');
  const { upsertCustomsInvoice, aceInvoiceRows } = await import('../../src/lib/accounting/customs');
  const { getProfitAndLoss, getArAgingSummary } = await import('../../src/lib/accounting/reports');
  const { createCustomer, getCustomer, updateCustomer, addressText } = await import('../../src/lib/accounting/customers');
  const db = getDb();
  const clean = async () => {
    await db.delete(invoices).where(like(invoices.externalRef, 'QA-CUSTOMS-%'));
    await db.delete(customers).where(or(like(customers.displayName, 'QA Customs %'), like(customers.externalRef, 'QA-CUSTOMS-%')));
  };
  await clean();
  // Dated today, so it always falls inside "this year" (a fixed date stopped doing so when the year turned).
  const invoiceDate = new Date().toISOString().slice(0, 10);
  const dueDate = new Date(Date.parse(`${invoiceDate}T00:00:00Z`) + 15 * 86_400_000).toISOString().slice(0, 10);
  const before = await getProfitAndLoss('this-year');

  // A customer keeps its contact person, both addresses and its tax numbers, and a partial update leaves the rest alone.
  const c = await createCustomer({ displayName: 'QA Customs Direct', contactName: 'Dana Lee', contactTitle: 'Logistics', contactPhone: '+1 555 0100', billAddr: { Line1: '1 Main St', City: 'Newark', Region: 'NJ', Postal: '07101', Country: 'USA' }, taxId: '12-3456789', importerNumber: 'IOR-1' });
  assert.equal(c.ContactName, 'Dana Lee');
  assert.equal(c.BillAddr?.City, 'Newark');
  assert.equal(addressText(c.BillAddr), '1 Main St\nNewark, NJ 07101\nUSA');
  const u = await updateCustomer({ id: c.Id, shipAddr: { Line1: 'Dock 4', City: 'Elizabeth', Region: 'NJ' } });
  assert.equal(u.ShipAddr?.Line1, 'Dock 4');
  assert.equal(u.BillAddr?.Line1, '1 Main St', 'the billing address is untouched');
  assert.equal((await updateCustomer({ id: c.Id, contactTitle: '' })).ContactTitle, undefined, 'an empty value clears a field');
  await assert.rejects(() => updateCustomer({ id: c.Id, contactPhone: 'call me' }), /Phone/);

  // ACE's invoice: 35.95 of duties and fees plus 125 of brokerage.
  const input = {
    importer: { displayName: 'QA Customs Meridian Apparel Co.', externalRef: 'QA-CUSTOMS-IMP-1', email: 'ap@meridian.example', billAddr: { Line1: '9 Fashion Ave', City: 'New York', Region: 'NY', Postal: '10018' } },
    invoiceNumber: 'QA-CUSTOMS-INV-1042313', entryNumber: 'S4R-1042313-6', invoiceDate: invoiceDate, terms: 'Net 15', note: 'Entry summary',
    charges: [
      { description: 'Line 001 — 6109.10.0012 Men’s knit cotton T-shirts', kind: 'duty', amount: 1.36 },
      { description: 'Merchandise Processing Fee (MPF, class 499)', kind: 'mpf', amount: 34.58 },
      { description: 'Harbor Maintenance Fee (HMF, class 501)', kind: 'hmf', amount: 0.01 },
      { description: 'Customs brokerage fee — entry summary', kind: 'brokerage_fee', amount: 125 },
    ],
  };
  const first = await upsertCustomsInvoice(input);
  assert.equal(first.created, true);
  assert.equal(first.invoice.TotalAmt, 160.95);
  assert.equal(first.invoice.ExternalRef, 'QA-CUSTOMS-INV-1042313');
  assert.equal(first.invoice.EntryNumber, 'S4R-1042313-6');
  assert.equal(first.invoice.DueDate, dueDate, 'Net 15 from the invoice date');
  assert.equal(first.invoice.PaymentTerms, 'Net 15');
  assert.match(first.invoice.BillToAddress ?? '', /9 Fashion Ave\nNew York, NY 10018/);
  assert.match(first.invoice.DocNumber ?? '', /^INV-\d+$/, 'Globlexus numbers its own invoices; ACE’s number is the reference');

  // Duties are not income: only the brokerage fee reaches the profit and loss.
  const after = await getProfitAndLoss('this-year');
  assert.equal(Math.round((after.totalIncome - before.totalIncome) * 100) / 100, 125);
  const aging = (await getArAgingSummary()).find((r) => r.name === 'QA Customs Meridian Apparel Co.');
  assert.equal(aging?.total, 160.95, 'but the importer owes the whole 160.95');

  // The same invoice number again updates, never duplicates; the same importer is found, not remade.
  const again = await upsertCustomsInvoice({ ...input, charges: [...input.charges, { description: 'ISF filing fee', kind: 'isf_fee', amount: 40 }] });
  assert.equal(again.created, false);
  assert.equal(again.invoice.Id, first.invoice.Id);
  assert.equal(again.invoice.TotalAmt, 200.95);
  assert.equal((await db.select().from(customers).where(like(customers.displayName, 'QA Customs Meridian%'))).length, 1);
  assert.equal((await db.select().from(invoices).where(like(invoices.externalRef, 'QA-CUSTOMS-INV-%'))).length, 1);
  const found = await getCustomer(again.invoice.CustomerRef.value);
  assert.equal(found.ExternalRef, 'QA-CUSTOMS-IMP-1');

  // ACE's export columns.
  const row = (await aceInvoiceRows()).find((r) => r.invoice === 'QA-CUSTOMS-INV-1042313')!;
  assert.deepEqual({ importer: row.importer, entry: row.entry, duties: row.duties, brokerage: row.brokerage, total: row.total }, { importer: 'QA Customs Meridian Apparel Co.', entry: 'S4R-1042313-6', duties: 35.95, brokerage: 165, total: 200.95 });

  // Bad input is refused with a plain message.
  await assert.rejects(() => upsertCustomsInvoice({ ...input, invoiceNumber: 'QA-CUSTOMS-X', charges: [] }), /at least one charge/);
  await assert.rejects(() => upsertCustomsInvoice({ ...input, invoiceNumber: 'QA-CUSTOMS-X', charges: [{ kind: 'bribe', amount: 5 }] }), /unknown kind/);
  await assert.rejects(() => upsertCustomsInvoice({ ...input, invoiceNumber: 'QA-CUSTOMS-X', charges: [{ amount: 5 }] }), /needs a kind/);
  await assert.rejects(() => upsertCustomsInvoice({ ...input, invoiceNumber: 'QA-CUSTOMS-X', charges: [{ kind: 'duty', amount: -5 }] }), /greater than zero/);

  await clean();
  console.log('customs (database): ok');
}

withDb().then(() => { console.log('customs: ok'); process.exit(0); }).catch((e) => { console.error(e); process.exit(1); });
