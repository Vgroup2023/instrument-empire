'use strict';
// Sends ACE's brokerage invoices to Globlexus. Drop this one file into ACE's Node backend (Node 18 or newer, no packages).
//
// The API key lives on ACE's SERVER only (an environment variable). Never put it in the plain-JavaScript front end: anyone
// could read it there. The front end calls ACE's own server, and ACE's server calls Globlexus with this file.
//
//   GLOBLEXUS_URL=https://globlexus.globlexai.com
//   GLOBLEXUS_API_KEY=gx_live_...        (Settings > API keys in Globlexus; needs "Can create and edit")

/** The kinds of charge Globlexus understands. Duties, taxes, government fees and advances are paid on to Customs, so they are not income. */
const KINDS = new Set(['duty', 'mpf', 'hmf', 'government_fee', 'advance', 'brokerage_fee', 'isf_fee', 'other_fee']);

const num = (v, what) => {
  const n = typeof v === 'string' ? Number(v.replace(/[$,\s]/g, '')) : v;
  if (typeof n !== 'number' || !Number.isFinite(n)) throw new Error(`${what} is not a number: ${JSON.stringify(v)}`);
  return Math.round(n * 100) / 100;
};

// The ACE screen's own words for a charge's type and name, mapped to a Globlexus kind. Anything else is a plain brokerage fee
// (type "Our fee") or a plain advance (type "Advance" / "Pass-through"), so a new charge name never needs a code change.
function feeKind(fee) {
  const type = String(fee.type || '').toLowerCase();
  const name = String(fee.description || fee.charge || '').toLowerCase();
  if (fee.kind) return String(fee.kind).toLowerCase();
  if (/advance|pass.?through|disburse/.test(type)) return 'advance';
  if (/isf/.test(name)) return 'isf_fee';
  if (/brokerage/.test(name)) return 'brokerage_fee';
  return 'other_fee';
}

/**
 * Turns an invoice as ACE holds it into the body Globlexus expects.
 *
 * aceInvoice = {
 *   number: 'INV-1042313', date: '2026-12-19', terms: 'Net 15', dueDate: '2027-01-03', note: '',
 *   importer: { id, name, email, phone, contactName, contactTitle, contactPhone, taxId, importerNumber,
 *               billing: { line1, line2, city, state, postal, country }, shipTo: { ...same } },
 *   entry: { number: 'S4R-1042313-6',
 *            lines: [{ lineNo: '001', hts: '6109.10.0012', description: "Men's knit cotton T-shirts", duty: 1.36 }],
 *            mpf: 34.58, hmf: 0.01 },
 *   advances: 0,                                   // "Additional advances (pass-through)"
 *   fees: [{ description: 'Customs brokerage fee — entry summary', type: 'Our fee', amount: 125 }],
 * }
 */
function toCustomsInvoice(a) {
  if (!a || typeof a !== 'object') throw new Error('The ACE invoice is missing.');
  if (!a.number) throw new Error('The ACE invoice has no number.');
  if (!a.importer || !a.importer.name) throw new Error('The ACE invoice has no importer name.');
  const charges = [];
  const entry = a.entry || {};
  for (const l of entry.lines || []) {
    const duty = num(l.duty || 0, `Duty on line ${l.lineNo}`);
    if (duty > 0) charges.push({ kind: 'duty', amount: duty, description: `Line ${l.lineNo} — ${[l.hts, l.description].filter(Boolean).join(' ')}`.trim() });
  }
  if (entry.mpf) charges.push({ kind: 'mpf', amount: num(entry.mpf, 'MPF'), description: 'Merchandise Processing Fee (MPF, class 499)' });
  if (entry.hmf) charges.push({ kind: 'hmf', amount: num(entry.hmf, 'HMF'), description: 'Harbor Maintenance Fee (HMF, class 501)' });
  if (a.advances) charges.push({ kind: 'advance', amount: num(a.advances, 'Additional advances'), description: 'Additional advances (pass-through)' });
  for (const f of a.fees || []) {
    const kind = feeKind(f);
    if (!KINDS.has(kind)) throw new Error(`Unknown charge kind "${kind}" on "${f.description || f.charge}".`);
    charges.push({ kind, amount: num(f.amount, `Amount of "${f.description || f.charge}"`), description: f.description || f.charge });
  }
  const im = a.importer;
  const addr = (x) => (x ? { Line1: x.line1, Line2: x.line2, City: x.city, Region: x.state, Postal: x.postal, Country: x.country } : undefined);
  const importer = {
    displayName: im.name, externalRef: im.id != null ? String(im.id) : undefined, email: im.email, phone: im.phone,
    contactName: im.contactName, contactTitle: im.contactTitle, contactPhone: im.contactPhone,
    taxId: im.taxId, importerNumber: im.importerNumber, billAddr: addr(im.billing), shipAddr: addr(im.shipTo),
  };
  for (const k of Object.keys(importer)) if (importer[k] === undefined || importer[k] === '') delete importer[k];
  return {
    importer, invoiceNumber: String(a.number), entryNumber: entry.number, invoiceDate: a.date, dueDate: a.dueDate, terms: a.terms,
    note: a.note || undefined, poNumber: a.poNumber, charges,
  };
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

class GloblexusError extends Error {
  constructor(message, status) { super(message); this.name = 'GloblexusError'; this.status = status; }
}

/** Calls Globlexus. Retries a timeout, a 429 or a 5xx a few times (safe: sending the same invoice number again just updates it). */
async function call(path, { method = 'GET', body, baseUrl, apiKey, retries = 3, timeoutMs = 15000, fetchImpl = fetch } = {}) {
  baseUrl = (baseUrl || process.env.GLOBLEXUS_URL || '').replace(/\/+$/, '');
  apiKey = apiKey || process.env.GLOBLEXUS_API_KEY;
  if (!baseUrl) throw new GloblexusError('GLOBLEXUS_URL is not set.', 0);
  if (!apiKey) throw new GloblexusError('GLOBLEXUS_API_KEY is not set.', 0);
  let last;
  for (let attempt = 0; attempt <= retries; attempt += 1) {
    try {
      const res = await fetchImpl(`${baseUrl}/api/v1/billing${path}`, {
        method,
        headers: { Authorization: `Bearer ${apiKey}`, ...(body ? { 'Content-Type': 'application/json' } : {}) },
        body: body ? JSON.stringify(body) : undefined,
        signal: AbortSignal.timeout(timeoutMs),
      });
      if (res.ok) return res;
      const detail = await res.json().catch(() => ({}));
      const err = new GloblexusError(detail.error || `Globlexus answered ${res.status}.`, res.status);
      if (res.status !== 429 && res.status < 500) throw err; // a mistake in what we sent, or a bad key: retrying cannot help
      last = err;
    } catch (e) {
      if (e instanceof GloblexusError && e.status && e.status < 500 && e.status !== 429) throw e;
      last = e instanceof GloblexusError ? e : new GloblexusError(`Could not reach Globlexus: ${e.message}`, 0);
    }
    if (attempt < retries) await sleep(500 * 2 ** attempt);
  }
  throw last;
}

/** Sends one finished ACE invoice. Resolves to { id, created, total, docNumber }; throws GloblexusError if it could not. */
async function pushInvoice(aceInvoice, options = {}) {
  const res = await call('/customs-invoices', { ...options, method: 'POST', body: toCustomsInvoice(aceInvoice) });
  const { invoice, created } = await res.json();
  return { id: invoice.Id, created, total: invoice.TotalAmt, docNumber: invoice.DocNumber };
}

/**
 * Sends every invoice ACE has not yet synced, one at a time, and carries on past a failure so one bad invoice never blocks the rest.
 *   listUnsynced: async () => [aceInvoice, ...]      markSynced: async (aceInvoice, result) => {}      markFailed: async (aceInvoice, error) => {}
 * Run it on a timer (say every 5 minutes) as well as right after an invoice is generated, so a Globlexus outage only delays the sync.
 */
async function syncPending({ listUnsynced, markSynced, markFailed = async () => {} }, options = {}) {
  const summary = { sent: 0, failed: 0 };
  for (const inv of await listUnsynced()) {
    try { await markSynced(inv, await pushInvoice(inv, options)); summary.sent += 1; }
    catch (e) { summary.failed += 1; await markFailed(inv, e); }
  }
  return summary;
}

/** The ACE spreadsheet (Invoice, Date, Importer, Entry, Duties & fees, Brokerage, Total) as CSV text, straight from the books. */
async function fetchAceExport(options = {}) {
  return (await call('/export/ace-invoices', options)).text();
}

module.exports = { toCustomsInvoice, pushInvoice, syncPending, fetchAceExport, GloblexusError, KINDS };
