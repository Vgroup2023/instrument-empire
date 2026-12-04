import assert from 'node:assert/strict';
import { DOC_TEMPLATES, docTemplate, initialValues, templatesForTab } from '../../src/lib/docs/templates';
import { toHtml, toText, toWordFile, totalsOf } from '../../src/lib/docs/render';
import type { Company } from '../../src/lib/docs/types';

const co: Company = { name: 'Globlex AI', slogan: '', addressLines: ['1 Main St', 'Houston, TX'], phone: '555-0100', email: 'sales@example.com', website: 'globlexai.com' };
const items = [{ description: 'Bracket <A>', qty: 3, unitPrice: 10.1 }, { description: 'Plate', qty: 1, unitPrice: 0.2 }, { description: '', qty: 5, unitPrice: 9 }];

// Money is worked out in cents, blank lines are dropped, discount and tax apply in order.
const t = totalsOf(items, 8.25, 5, 'USD');
assert.equal(t.rows.length, 2);
assert.equal(t.subtotal, 30.5);
assert.equal(t.discount, 5);
assert.equal(t.tax, 2.1); // (30.5 - 5) * 8.25% = 2.10375
assert.equal(t.total, 27.6);
assert.equal(totalsOf(items, 0, 999, 'USD').total, 0, 'a discount cannot take the total below zero');

assert.deepEqual(DOC_TEMPLATES.map((x) => x.id), ['quote', 'proposal', 'supply', 'services', 'nda']);
assert.ok(templatesForTab('counsel').every((x) => x.kind === 'contract'));
assert.ok(templatesForTab('rfqs').some((x) => x.id === 'quote'));

for (const tpl of DOC_TEMPLATES) {
  const vals = initialValues(tpl, { customerName: 'Acme <Corp>', sellerName: 'Seller Inc', buyerName: 'Buyer LLC', state: 'Texas', number: 'N-1', date: '2026-12-05' });
  const m = tpl.build(vals, tpl.hasItems ? items : [], co);
  const html = toHtml(m, co);
  assert.ok(html.includes('Globlex AI') && html.includes('1 Main St'), `${tpl.id}: letterhead`);
  assert.ok(!html.includes('<A>') && !html.includes('<Corp>'), `${tpl.id}: customer text is escaped`);
  assert.ok(html.includes('December 5, 2026'), `${tpl.id}: date is written out`);
  assert.ok(m.signatures.length === 2 && html.includes('Signature'), `${tpl.id}: two signature blocks`);
  const text = toText(m, co);
  assert.ok(text.length > 400 && text.includes('N-1'), `${tpl.id}: plain text`);
  assert.ok(toWordFile(m, co).startsWith('<html xmlns:o='), `${tpl.id}: Word file`);
  if (tpl.hasItems) assert.ok(html.includes('$27.60') || html.includes('$30.50'), `${tpl.id}: the table total is drawn`);
  if (tpl.kind === 'contract') {
    assert.ok(html.includes('not legal advice'), `${tpl.id}: review note`);
    assert.ok(m.sections.length >= 8, `${tpl.id}: has its clauses`);
    assert.match(html, /<h2>1\. /, `${tpl.id}: clauses are numbered`);
    // An unfilled party shows a visible blank, never a made-up name.
    const empty = tpl.build(initialValues(tpl), [], co);
    assert.ok(toHtml(empty, co).includes('['), `${tpl.id}: blanks are bracketed`);
  }
}

// The proposal puts its price table after the investment text; a quote puts it first.
const prop = docTemplate('proposal')!.build(initialValues(docTemplate('proposal')!, { summary: 'We build parts.' }), items, co);
assert.equal(prop.sections[prop.itemsAt - 1]!.heading, 'Investment');
assert.equal(docTemplate('quote')!.build(initialValues(docTemplate('quote')!), items, co).itemsAt, 0);
// Empty optional content is left out instead of printing empty headings.
assert.ok(!prop.sections.some((s) => s.heading === 'Goals'));
assert.equal(docTemplate('nope'), null);
console.log('docs: ok');
