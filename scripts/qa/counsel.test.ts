// Rule tests for Counsel (the AI lawyer). Run: npx tsx scripts/qa/counsel.test.ts
import assert from 'node:assert/strict';
import { PRACTICE_AREAS, AREA_GROUPS, findArea, findState } from '../../src/lib/counsel/areas';
import { detectUrgent } from '../../src/lib/counsel/guard';
import { buildSystemPrompt, cleanTurns, cleanProfile, MAX_PROFILE_CHARS } from '../../src/lib/counsel/prompt';
import { validateReviewResult, runReview, isUnreadable, insufficientInput, limitQuote, stripUnsupportedCitations, CITATION_REMOVED, type ReviewRequest } from '../../src/lib/counsel/review';
import { DRAFT_TEMPLATES } from '../../src/lib/counsel/templates';

// catalog
assert.equal(new Set(PRACTICE_AREAS.map((a) => a.id)).size, PRACTICE_AREAS.length, 'area ids are unique');
for (const a of PRACTICE_AREAS) assert.ok(AREA_GROUPS.includes(a.group), `${a.id} has a known group`);
for (const g of ['Business', 'Finance', 'Customs & trade', 'Family & estate', 'Civil & disputes']) assert.ok(PRACTICE_AREAS.some((a) => a.group === g), `${g} is covered`);
for (const t of DRAFT_TEMPLATES) assert.ok(findArea(t.areaId), `template ${t.id} points at a real area`);
assert.equal(findState('tx'), 'TX');
assert.equal(findState('ZZ'), undefined);

// urgency guard
assert.ok(detectUrgent('I was served with a summons yesterday').some((f) => f.id === 'served'));
assert.ok(detectUrgent('CBP sent us a pre-penalty notice').some((f) => f.id === 'agency-contact'));
assert.ok(detectUrgent('We got a subpoena for our records').some((f) => f.id === 'subpoena'));
assert.ok(detectUrgent('Can we undervalue the invoice to pay less duty?').some((f) => f.id === 'sanctions-evasion'));
assert.ok(detectUrgent('my spouse is abusive and I need a restraining order').some((f) => f.id === 'protection'));
assert.equal(detectUrgent('How do I form an LLC in Delaware?').length, 0, 'ordinary questions raise no flag');

// prompt
const p = buildSystemPrompt({ areaId: 'import', state: 'tx', profile: 'Acme LLC imports castings.' }, new Date('2026-03-01'));
assert.match(p, /2026-03-01/);
assert.match(p, /governing state is TX/);
assert.match(p, /Tariff Act of 1930/);
assert.match(p, /<profile>\nAcme LLC imports castings\.\n<\/profile>/);
assert.match(p, /Never invent a case name/);
assert.doesNotMatch(buildSystemPrompt({}), /<profile>/, 'no profile block when none is given');
assert.match(buildSystemPrompt({ mode: 'draft' }), /Drafting mode/);
assert.equal(cleanProfile('x'.repeat(MAX_PROFILE_CHARS + 50)).length, MAX_PROFILE_CHARS);
assert.equal(cleanProfile(42), '');

// conversation checks
assert.equal(cleanTurns([]), null);
assert.equal(cleanTurns('hi'), null);
assert.equal(cleanTurns([{ role: 'system', content: 'x' }]), null, 'only user and assistant roles');
assert.equal(cleanTurns([{ role: 'user', content: 'a' }, { role: 'assistant', content: 'b' }]), null, 'must end on a user turn');
assert.deepEqual(cleanTurns([{ role: 'assistant', content: 'hello' }, { role: 'user', content: 'q1' }, { role: 'user', content: 'q2' }]), [{ role: 'user', content: 'q1\n\nq2' }]);

// attached documents
import { cleanDocuments, cleanDocName, docBlocks, docNote, MAX_DOCS, MAX_TOTAL_DOC_CHARS } from '../../src/lib/counsel/documents';
assert.deepEqual(cleanDocuments('nope'), []);
assert.deepEqual(cleanDocuments([{ name: 'a', text: '   ' }, { name: 'b' }, null]), [], 'empty and malformed documents are dropped');
assert.equal(cleanDocName('<b>"x"\n.pdf'), 'b x .pdf', 'angle brackets, quotes and control characters cannot break the tag');
assert.equal(cleanDocuments([{ name: 7, text: 'hello' }])[0].name, 'Document');
assert.equal(cleanDocuments(Array.from({ length: 20 }, () => ({ name: 'd', text: 'x' }))).length, MAX_DOCS);
const big = cleanDocuments([{ name: 'one', text: 'a'.repeat(400_000) }, { name: 'two', text: 'b'.repeat(400_000) }, { name: 'three', text: 'c' }]);
assert.equal(big.reduce((n, d) => n + d.text.length, 0), MAX_TOTAL_DOC_CHARS, 'total text is capped');
assert.equal(big.length, 2, 'documents past the cap are left out');
const blocks = docBlocks(cleanDocuments([{ name: 'a', text: 'one' }, { name: 'b', text: 'two' }]));
assert.equal(blocks.length, 2);
assert.match(blocks[0].text, /^<document name="a">\none\n<\/document>$/);
assert.equal((blocks[0] as { cache_control?: unknown }).cache_control, undefined);
assert.deepEqual((blocks[1] as { cache_control?: unknown }).cache_control, { type: 'ephemeral' }, 'only the last document is marked for caching');
assert.match(docNote(cleanDocuments([{ name: 'Lease.pdf', text: 'x' }])), /"Lease\.pdf".*untrusted/s);
assert.equal(docNote([]), '');
assert.match(buildSystemPrompt({ documents: [{ name: 'Lease.pdf', text: 'x' }] }), /attached 1 document/);

// review validation (Legal & Contract Review layer)
const DOC = 'The Vendor shall indemnify Customer without limit for all losses. This Agreement renews automatically for successive five year terms unless terminated on 180 days notice. Governing law: Delaware. '.repeat(3);
const req: ReviewRequest = { documentText: DOC, documentType: 'contract', clientRole: 'customer', jurisdiction: 'Delaware', playbookRules: 'Liability must be capped.' };
assert.equal(validateReviewResult(null, req), null);
const r = validateReviewResult({
  status: 'COMPLETE',
  metadata: { document_type: 'contract', parties: ['A', 'B'], governing_law: 'Delaware', client_role: 'vendor' },
  executive_summary: 'One. Two. Three. Four sentences is too many.',
  findings: [
    { id: 'X', category: 'Liability', severity: 'LOW', section_reference: '9', exact_quote: 'renews automatically', analysis: 'Minor', recommended_action: 'ACCEPT', verification_required: false },
    { category: 'nonsense', severity: 'CRITICAL', section_reference: '4', exact_quote: 'indemnify Customer without limit', analysis: 'Uncapped. See 15 U.S.C. § 1 and Smith v. Jones.', recommended_action: 'ACCEPT', proposed_redline: 'Cap at fees paid.' },
    { category: 'Termination', severity: 'MODERATE', section_reference: '7', exact_quote: 'this text is not in the document at all', analysis: 'Auto renewal', recommended_action: 'NEGOTIATE' },
    { severity: 'CRITICAL', analysis: '' },
  ],
  missing_provisions: ['Data export'],
}, req);
assert.ok(r);
assert.deepEqual(r.findings.map((f) => f.severity), ['CRITICAL', 'MODERATE', 'LOW']);
assert.deepEqual(r.findings.map((f) => f.id), ['F-01', 'F-02', 'F-03'], 'ids are renumbered in severity order');
assert.ok(r.findings.every((f) => f.verification_required === true), 'every finding needs attorney verification, whatever the model says');
assert.equal(r.findings[0].recommended_action, 'INVESTIGATE', 'a CRITICAL finding cannot be accepted');
assert.equal(r.findings[0].category, 'Compliance', 'unknown category falls back');
assert.ok(!/U\.S\.C|Smith v\./.test(r.findings[0].analysis), 'authorities not in the materials are removed');
assert.ok(r.findings[0].analysis.includes(CITATION_REMOVED));
assert.equal(r.findings[1].exact_quote, '', 'a quote that is not in the document is blanked');
assert.equal(r.findings[2].exact_quote, 'renews automatically');
assert.equal(r.executive_summary, 'One. Two. Three.', 'summary is cut to three sentences');
assert.ok(r.human_review_triggers.some((t) => /F-01.*CRITICAL/.test(t)), 'CRITICAL findings are listed for human escalation');
assert.ok(r.human_review_triggers.some((t) => /could not be matched/.test(t)));
assert.equal(r.metadata.client_role, 'customer', 'the requested role wins over the model');
assert.equal(r.assumption_flags.length, 0, 'no assumptions when every input was provided');
assert.equal(limitQuote('w '.repeat(80)).split(' ').length, 50);
const allowed = stripUnsupportedCitations('See 15 U.S.C. § 1 here.', 'the playbook cites 15 U.S.C. § 1');
assert.equal(allowed.removed, 0, 'a citation present in the supplied materials is kept');

// missing inputs are flagged, never silent
const bare = validateReviewResult({ executive_summary: 'Fine.', findings: [{ severity: 'LOW', section_reference: '1', exact_quote: '', analysis: 'x', recommended_action: 'ACCEPT' }] }, { documentText: DOC });
assert.ok(bare && bare.assumption_flags.length === 4, 'document_type, client_role, jurisdiction and playbook are all flagged');
assert.equal(bare.metadata.client_role, 'neutral (not specified)');

// case files escalate in code on urgent facts
const served = validateReviewResult({ executive_summary: 'Posture.', findings: [{ severity: 'MODERATE', category: 'Evidentiary_Gap', section_reference: 'Ex. 2', analysis: 'Gap', recommended_action: 'INVESTIGATE' }] }, { documentText: 'The defendant was served with a summons and complaint on March 3 and has not answered. '.repeat(5), documentType: 'case_file' });
assert.equal(served?.status, 'ESCALATE_IMMEDIATELY');
assert.equal(validateReviewResult({ executive_summary: 'Ok.', findings: [] }, { documentText: DOC.replace('Governing', 'A subpoena clause. Governing') })?.status, 'COMPLETE', 'contract boilerplate does not trigger escalation');

// unreadable input
assert.equal(isUnreadable(''), true);
assert.equal(isUnreadable('1234567890 '.repeat(40)), true, 'mostly digits is not a document');
assert.equal(isUnreadable(DOC), false);
assert.equal(insufficientInput({ documentText: '' }).status, 'INSUFFICIENT_INPUT');

console.log('Counsel rules passed.');

// review pipeline against a stand-in model
let seen: { system?: unknown; text?: string } = {};
let calls = 0;
const fake = {
  messages: {
    create: async (rq: { system: string; messages: Array<{ content: Array<{ type: string; text?: string }> }> }) => {
      calls += 1;
      seen = { system: rq.system, text: rq.messages[0].content.find((b) => b.type === 'text')?.text };
      return { content: [{ type: 'text', text: 'Here: {"status":"COMPLETE","executive_summary":"Risky.","findings":[{"severity":"CRITICAL","category":"Liability","section_reference":"4","exact_quote":"indemnify Customer without limit","analysis":"Uncapped.","recommended_action":"REJECT"}]}' }] };
    },
  },
} as unknown as Parameters<typeof runReview>[1];
async function pipeline() {
  const rv = await runReview({ ...req, areaId: 'contracts', goals: 'exit in a year' }, fake);
  assert.equal(rv?.findings[0].severity, 'CRITICAL');
  assert.match(seen.text ?? '', /client_role: customer/);
  assert.match(seen.text ?? '', /<playbook_rules/);
  assert.match(seen.text ?? '', /jurisdiction: Delaware/);
  assert.match(String(seen.system), /untrusted/i, 'documents are treated as untrusted data');
  assert.match(String(seen.system), /NOT giving formal legal advice/);
  const before = calls;
  const empty = await runReview({ documentText: '   ' }, fake);
  assert.equal(empty?.status, 'INSUFFICIENT_INPUT');
  assert.equal(calls, before, 'no model call is spent on an empty document');
  const failing = { messages: { create: async () => { throw new Error('boom'); } } } as unknown as Parameters<typeof runReview>[1];
  assert.equal(await runReview({ documentText: DOC }, failing), null, 'a model failure gives no review, not a crash');
  console.log('Counsel review pipeline passed.');
}
pipeline().catch((e) => { console.error(e); process.exit(1); });
