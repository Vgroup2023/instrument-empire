'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const { toCustomsInvoice, pushInvoice, syncPending, fetchAceExport, GloblexusError } = require('./globlexus-client.cjs');

// The invoice from the ACE screen: 35.95 of duties and fees and a 125 brokerage fee.
const ace = () => ({
  number: 'INV-1042313', date: '2026-12-19', terms: 'Net 15', dueDate: '2027-01-03',
  importer: { id: 77, name: 'Meridian Apparel Co.', email: 'ap@meridian.example', contactName: 'Dana Lee', billing: { line1: '9 Fashion Ave', city: 'New York', state: 'NY', postal: '10018' }, shipTo: { line1: '', city: '' } },
  entry: { number: 'S4R-1042313-6', lines: [{ lineNo: '001', hts: '6109.10.0012', description: "Men's knit cotton T-shirts", duty: 1.36 }], mpf: 34.58, hmf: 0.01 },
  advances: 0,
  fees: [{ description: 'Customs brokerage fee — entry summary', type: 'Our fee', amount: '125' }],
});

test('maps the ACE invoice to Globlexus charges', () => {
  const b = toCustomsInvoice(ace());
  assert.equal(b.invoiceNumber, 'INV-1042313');
  assert.equal(b.entryNumber, 'S4R-1042313-6');
  assert.deepEqual(b.charges.map((c) => [c.kind, c.amount]), [['duty', 1.36], ['mpf', 34.58], ['hmf', 0.01], ['brokerage_fee', 125]]);
  assert.equal(b.charges.reduce((s, c) => s + c.amount, 0).toFixed(2), '160.95');
  assert.equal(b.importer.externalRef, '77');
  assert.equal(b.importer.billAddr.Region, 'NY');
  assert.match(b.charges[0].description, /^Line 001 — 6109\.10\.0012 Men's knit/);
});

test('advances and ISF fees get the right kind', () => {
  const a = ace(); a.advances = 50; a.fees.push({ description: 'ISF filing fee', type: 'Our fee', amount: 40 }, { description: 'Bond premium', type: 'Advance', amount: 10 });
  const kinds = toCustomsInvoice(a).charges.map((c) => c.kind);
  assert.deepEqual(kinds, ['duty', 'mpf', 'hmf', 'advance', 'brokerage_fee', 'isf_fee', 'advance']);
});

test('refuses an invoice it cannot send', () => {
  assert.throws(() => toCustomsInvoice({ ...ace(), number: '' }), /no number/);
  assert.throws(() => toCustomsInvoice({ ...ace(), importer: {} }), /importer name/);
  const a = ace(); a.fees[0].amount = 'abc';
  assert.throws(() => toCustomsInvoice(a), /not a number/);
  const b = ace(); b.fees[0].kind = 'bribe';
  assert.throws(() => toCustomsInvoice(b), /Unknown charge kind/);
});

function server(handler) {
  return new Promise((resolve) => {
    const calls = [];
    const s = http.createServer(async (req, res) => {
      let body = ''; for await (const c of req) body += c;
      calls.push({ method: req.method, url: req.url, auth: req.headers.authorization, body: body ? JSON.parse(body) : undefined });
      handler(calls.length, req, res);
    }).listen(0, () => resolve({ s, calls, url: `http://127.0.0.1:${s.address().port}` }));
  });
}
const json = (res, status, obj) => { res.writeHead(status, { 'content-type': 'application/json' }); res.end(JSON.stringify(obj)); };

test('sends the invoice with the key, and reports what Globlexus made', async () => {
  const { s, calls, url } = await server((n, req, res) => json(res, 201, { created: true, invoice: { Id: 'abc', TotalAmt: 160.95, DocNumber: 'INV-0007' } }));
  const r = await pushInvoice(ace(), { baseUrl: url, apiKey: 'gx_live_test' });
  s.close();
  assert.deepEqual(r, { id: 'abc', created: true, total: 160.95, docNumber: 'INV-0007' });
  assert.equal(calls[0].url, '/api/v1/billing/customs-invoices');
  assert.equal(calls[0].auth, 'Bearer gx_live_test');
  assert.equal(calls[0].body.charges.length, 4);
});

test('retries a server error then succeeds', async () => {
  const { s, calls, url } = await server((n, req, res) => (n < 3 ? json(res, 503, { error: 'busy' }) : json(res, 200, { created: false, invoice: { Id: 'abc', TotalAmt: 1 } })));
  const r = await pushInvoice(ace(), { baseUrl: url, apiKey: 'k', retries: 3 });
  s.close();
  assert.equal(calls.length, 3);
  assert.equal(r.created, false);
});

test('does not retry a refusal, and passes on the reason', async () => {
  const { s, calls, url } = await server((n, req, res) => json(res, 400, { error: 'Charge 1 has an unknown kind.' }));
  await assert.rejects(() => pushInvoice(ace(), { baseUrl: url, apiKey: 'k' }), (e) => e instanceof GloblexusError && e.status === 400 && /unknown kind/.test(e.message));
  s.close();
  assert.equal(calls.length, 1);
  await assert.rejects(() => pushInvoice(ace(), { baseUrl: '', apiKey: '' }), /GLOBLEXUS_URL/);
});

test('a bad key is reported at once', async () => {
  const { s, calls, url } = await server((n, req, res) => json(res, 401, { error: 'A valid API key is required.' }));
  await assert.rejects(() => pushInvoice(ace(), { baseUrl: url, apiKey: 'nope' }), /valid API key/);
  s.close();
  assert.equal(calls.length, 1);
});

test('syncPending carries on past a failure', async () => {
  const { s, url } = await server((n, req, res) => json(res, 201, { created: true, invoice: { Id: `id${n}`, TotalAmt: 5 } }));
  const good = ace(); const bad = { ...ace(), number: '' }; const good2 = { ...ace(), number: 'INV-2' };
  const synced = [], failed = [];
  const summary = await syncPending({ listUnsynced: async () => [good, bad, good2], markSynced: async (i, r) => synced.push([i.number, r.id]), markFailed: async (i, e) => failed.push(e.message) }, { baseUrl: url, apiKey: 'k' });
  s.close();
  assert.deepEqual(summary, { sent: 2, failed: 1 });
  assert.equal(synced.length, 2);
  assert.match(failed[0], /no number/);
});

test('fetches the ACE spreadsheet', async () => {
  const { s, calls, url } = await server((n, req, res) => { res.writeHead(200, { 'content-type': 'text/csv' }); res.end('"Invoice","Date"\r\n'); });
  const csv = await fetchAceExport({ baseUrl: url, apiKey: 'k' });
  s.close();
  assert.equal(calls[0].url, '/api/v1/billing/export/ace-invoices');
  assert.match(csv, /^"Invoice"/);
});
