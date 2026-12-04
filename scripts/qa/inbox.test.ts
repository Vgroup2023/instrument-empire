import assert from 'node:assert/strict';
import { rankInbox } from '../../src/lib/inbox/unified';
import { KIND_LABEL, type InboxItem } from '../../src/lib/inbox/types';

const item = (key: string, over: Partial<InboxItem>): InboxItem => ({ key, kind: 'task', id: key, title: key, detail: null, from: 'x', href: '/', at: '2026-12-01T00:00:00Z', due: null, urgent: false, overdue: false, canComplete: true, ...over });
const now = new Date('2026-12-05T12:00:00Z').getTime();

// Urgent first, then overdue by how late, then soonest due, then newest.
const ranked = rankInbox([
  item('new', { at: '2026-12-04T00:00:00Z' }),
  item('old', { at: '2026-11-01T00:00:00Z' }),
  item('due-soon', { due: '2026-12-06T00:00:00Z' }),
  item('overdue-recent', { due: '2026-12-04T00:00:00Z' }),
  item('overdue-old', { due: '2026-12-01T00:00:00Z' }),
  item('urgent-finding', { kind: 'finding', urgent: true }),
], now).map((i) => i.key);
assert.deepEqual(ranked, ['urgent-finding', 'overdue-old', 'overdue-recent', 'due-soon', 'new', 'old']);
assert.equal(KIND_LABEL.message, 'Message to answer');

async function withDb() {
  if (!process.env.DATABASE_URL) return;
  const { getDb } = await import('../../src/db/client');
  const { crmContacts, crmActivities, crmDrafts, teamTasks } = await import('../../src/db/schema');
  const { like, eq } = await import('drizzle-orm');
  const { unifiedInbox } = await import('../../src/lib/inbox/unified');
  const db = getDb();
  await db.delete(crmContacts).where(like(crmContacts.name, 'QA Inbox%'));
  await db.delete(teamTasks).where(like(teamTasks.title, 'QA inbox%'));
  const [c] = await db.insert(crmContacts).values({ name: 'QA Inbox Person', email: 'qa-inbox@example.com' }).returning();
  const [task] = await db.insert(crmActivities).values({ contactId: c!.id, kind: 'task', summary: 'QA inbox call back', actor: 'QA' }).returning();
  const [msg] = await db.insert(crmActivities).values({ contactId: c!.id, kind: 'email', summary: 'QA inbox question', channel: 'email', direction: 'in', actor: 'QA', priority: 90 }).returning();
  await db.insert(crmDrafts).values({ contactId: c!.id, subject: 'QA inbox follow up', body: 'Hello', status: 'pending' });
  await db.insert(teamTasks).values({ title: 'QA inbox team task', fromName: 'QA', toDepartment: 'sales' });

  const sales = { id: null, name: 'Sam', role: 'member' as const, departments: ['sales' as const] };
  const people = { id: null, name: 'Pat', role: 'member' as const, departments: ['people' as const] };
  const mine = await unifiedInbox(sales);
  const kinds = (xs: { kind: string; title: string }[], t: string) => xs.filter((x) => x.title.includes(t)).map((x) => x.kind);
  assert.deepEqual(kinds(mine, 'QA inbox call back'), ['crm-task']);
  assert.deepEqual(kinds(mine, 'QA inbox question'), ['message']);
  assert.deepEqual(kinds(mine, 'QA inbox follow up'), ['draft']);
  assert.deepEqual(kinds(mine, 'QA inbox team task'), ['task']);
  assert.ok(mine.find((i) => i.title.includes('QA inbox question'))!.urgent, 'a high-priority message is urgent');
  assert.ok(mine.findIndex((i) => i.title.includes('QA inbox question')) < mine.findIndex((i) => i.title.includes('QA inbox call back')), 'urgent ranks first');

  // A person without access to the CRM sees none of its items, and nothing from sales-only tasks.
  const theirs = await unifiedInbox(people);
  assert.equal(theirs.filter((i) => i.title.includes('QA inbox')).length, 0);

  // Ticking a CRM task or message off removes it from the list.
  const { setTaskDone } = await import('../../src/lib/crm/service');
  await setTaskDone(task!.id, true);
  await setTaskDone(msg!.id, true);
  const after = await unifiedInbox(sales);
  assert.equal(after.filter((i) => i.title.includes('QA inbox call back') || i.title.includes('QA inbox question')).length, 0);

  await db.delete(teamTasks).where(like(teamTasks.title, 'QA inbox%'));
  await db.delete(crmContacts).where(eq(crmContacts.id, c!.id));
  console.log('inbox (database): ok');
  process.exit(0);
}
withDb().then(() => console.log('inbox: ok')).catch((e) => { console.error(e); process.exit(1); });
