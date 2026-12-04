import assert from 'node:assert/strict';
import { filterThreads, folderCounts, groupThreads, normSubject, type MailRow } from '../../src/lib/mail/threads';

assert.equal(normSubject('Re: RE: Fwd: Parts quote '), 'Parts quote');
assert.equal(normSubject('  '), '(no subject)');

const row = (id: string, over: Partial<MailRow>): MailRow => ({ id, contactId: 'c1', contactName: 'Dana Lee', contactEmail: 'dana@acme.com', company: 'Acme', dealId: null, summary: 'Parts quote', detail: 'Hello', direction: 'in', actor: 'Inbox', createdAt: '2026-12-01T10:00:00Z', doneAt: null, priority: null, ...over });
const rows: MailRow[] = [
  row('1', { createdAt: '2026-12-01T10:00:00Z', detail: 'Can you quote 200 brackets?' }),
  row('2', { direction: 'out', actor: 'Sam', summary: 'Re: Parts quote', createdAt: '2026-12-01T11:00:00Z', detail: 'Yes, attached.' }),
  row('3', { summary: 'RE: parts quote', createdAt: '2026-12-02T09:00:00Z', detail: 'Great, how long?' }),
  row('4', { contactId: 'c2', contactName: 'Pat Wu', contactEmail: 'pat@x.com', company: null, summary: 'Invoice question', createdAt: '2026-12-03T09:00:00Z', detail: 'Where is my invoice?', doneAt: '2026-12-03T10:00:00Z' }),
  row('5', { contactId: 'c1', summary: 'Different topic', direction: 'out', createdAt: '2026-12-04T09:00:00Z', detail: 'Hi again' }),
];
const threads = groupThreads(rows);
// Re:/Fwd: and case do not split a conversation; different contacts and subjects do.
assert.equal(threads.length, 3);
const t = threads.find((x) => x.subject === 'Parts quote')!;
assert.equal(t.messages.length, 3);
assert.deepEqual(t.messages.map((m) => m.id), ['1', '2', '3'], 'oldest first');
assert.equal(t.needsReply, true, 'the last message came in and is not handled');
assert.equal(t.unhandled, 2);
assert.equal(threads.find((x) => x.contactName === 'Pat Wu')!.needsReply, false, 'a handled message needs no reply');
assert.equal(threads.find((x) => x.subject === 'Different topic')!.needsReply, false, 'we sent the last message');
assert.deepEqual(threads.map((x) => x.subject), ['Different topic', 'Invoice question', 'Parts quote'], 'newest conversation first');
assert.deepEqual(folderCounts(threads), { 'needs-reply': 1, all: 3, sent: 2 });
assert.deepEqual(filterThreads(threads, 'needs-reply').map((x) => x.subject), ['Parts quote']);
assert.deepEqual(filterThreads(threads, 'all', 'invoice').map((x) => x.subject), ['Invoice question'], 'search reads bodies too');
assert.deepEqual(filterThreads(threads, 'all', 'PAT@X.com').map((x) => x.contactName), ['Pat Wu']);
// An email with no known contact still shows, grouped by its address.
assert.equal(groupThreads([row('9', { contactId: null, contactName: null, contactEmail: 'stranger@x.com' })])[0]!.contactName, 'stranger@x.com');

async function withDb() {
  if (!process.env.DATABASE_URL) return;
  const { getDb } = await import('../../src/db/client');
  const { crmContacts, crmActivities, crmDrafts } = await import('../../src/db/schema');
  const { eq, like } = await import('drizzle-orm');
  const { loadDrafts, loadRecipients, loadThreads } = await import('../../src/lib/mail/load');
  const db = getDb();
  await db.delete(crmContacts).where(like(crmContacts.name, 'QA Mail%'));
  const [c] = await db.insert(crmContacts).values({ name: 'QA Mail Person', email: 'qa-mail@example.com', company: 'QA Co' }).returning();
  const [dnc] = await db.insert(crmContacts).values({ name: 'QA Mail Quiet', email: 'quiet@example.com', doNotContact: true }).returning();
  await db.insert(crmActivities).values([
    { contactId: c!.id, kind: 'email', summary: 'QA mail hello', detail: 'First', channel: 'email', direction: 'in', actor: 'Inbox' },
    { contactId: c!.id, kind: 'email', summary: 'Re: QA mail hello', detail: 'Reply', channel: 'email', direction: 'out', actor: 'Sam' },
    { contactId: c!.id, kind: 'note', summary: 'QA mail note should not appear', actor: 'Sam' },
  ]);
  await db.insert(crmDrafts).values({ contactId: c!.id, subject: 'QA mail draft', body: 'Hi', channel: 'email', status: 'pending' });
  await db.insert(crmDrafts).values({ contactId: c!.id, subject: 'QA mail sms draft', body: 'Hi', channel: 'sms', status: 'pending' });
  const mine = (await loadThreads()).filter((x) => x.contactId === c!.id);
  assert.equal(mine.length, 1, 'notes are not mail, and Re: joins the conversation');
  assert.equal(mine[0]!.messages.length, 2);
  assert.equal(mine[0]!.needsReply, false);
  assert.equal(mine[0]!.company, 'QA Co');
  const d = (await loadDrafts()).filter((x) => x.contactId === c!.id);
  assert.deepEqual(d.map((x) => x.subject), ['QA mail draft'], 'only email drafts, not text drafts');
  const r = await loadRecipients();
  assert.ok(r.some((x) => x.id === c!.id) && !r.some((x) => x.id === dnc!.id), 'people who asked not to be contacted are not offered');
  await db.delete(crmContacts).where(like(crmContacts.name, 'QA Mail%'));
  void eq;
  console.log('mail (database): ok');
  process.exit(0);
}
withDb().then(() => console.log('mail: ok')).catch((e) => { console.error(e); process.exit(1); });
