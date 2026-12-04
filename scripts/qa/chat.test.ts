import assert from 'node:assert/strict';
import { canDelete, canEdit, canPost, canSeeChannel, cleanBody, dealKey, deptKey, dmKey, orderChannels, type ChatUser, type ChannelListItem } from '../../src/lib/chat/rules';

const user = (over: Partial<ChatUser>): ChatUser => ({ id: 'u1', name: 'Sam', role: 'member', departments: ['sales'], ...over });
const sales = user({}), finance = user({ id: 'u2', name: 'Fay', departments: ['finance'] }), admin = user({ id: 'u3', name: 'Ada', role: 'admin', departments: [] }), viewer = user({ id: 'u4', role: 'viewer' }), legacy = user({ id: null, role: 'owner', departments: [] });

// Keys: the same two people always give the same direct-message key.
assert.equal(dmKey('b', 'a'), dmKey('a', 'b'));
assert.equal(deptKey('sales'), 'dept:sales');
assert.equal(dealKey('x'), 'deal:x');

// Who may see which channel.
const ch = (kind: 'everyone' | 'department' | 'deal' | 'direct', over = {}) => ({ kind, department: null, userA: null, userB: null, ...over });
assert.ok(canSeeChannel(finance, ch('everyone')));
assert.ok(canSeeChannel(sales, ch('department', { department: 'sales' })) && !canSeeChannel(finance, ch('department', { department: 'sales' })));
assert.ok(canSeeChannel(admin, ch('department', { department: 'sales' })), 'an admin is in every department');
assert.ok(canSeeChannel(sales, ch('deal')) && !canSeeChannel(finance, ch('deal')), 'deals are for people who can open the CRM');
assert.ok(canSeeChannel(sales, ch('direct', { userA: 'u1', userB: 'u2' })) && canSeeChannel(finance, ch('direct', { userA: 'u1', userB: 'u2' })));
assert.ok(!canSeeChannel(admin, ch('direct', { userA: 'u1', userB: 'u2' })), 'not even an admin reads someone else’s direct messages');
assert.ok(!canSeeChannel(legacy, ch('direct', { userA: 'u1', userB: 'u2' })));

// Who may write, edit and delete.
assert.ok(canPost(sales) && !canPost(viewer) && !canPost(legacy));
assert.ok(canEdit(sales, 'u1') && !canEdit(sales, 'u2') && !canEdit(viewer, 'u4'));
assert.ok(canDelete(sales, 'u1') && !canDelete(sales, 'u2') && canDelete(admin, 'u2'), 'an admin may delete anyone’s message');

assert.equal(cleanBody('  hello\r\n\n\n\nthere  '), 'hello\n\nthere');
assert.throws(() => cleanBody('   '));
assert.throws(() => cleanBody(5));
assert.throws(() => cleanBody('x'.repeat(4001)), /4000/);

const item = (over: Partial<ChannelListItem>): ChannelListItem => ({ id: 'i', key: 'k', kind: 'direct', name: 'n', department: null, dealId: null, lastAt: null, preview: null, unread: 0, ...over });
assert.deepEqual(orderChannels([item({ id: 'dm-old', lastAt: '2026-12-01T00:00:00Z' }), item({ id: 'dept', kind: 'department', name: 'Sales' }), item({ id: 'all', kind: 'everyone', name: 'Everyone' }), item({ id: 'dm-new', lastAt: '2026-12-03T00:00:00Z' })]).map((c) => c.id), ['all', 'dept', 'dm-new', 'dm-old']);

async function withDb() {
  if (!process.env.DATABASE_URL) return;
  const { getDb } = await import('../../src/db/client');
  const { appUsers, chatChannels, crmDeals } = await import('../../src/db/schema');
  const { eq, like } = await import('drizzle-orm');
  const svc = await import('../../src/lib/chat/service');
  const db = getDb();
  await db.delete(chatChannels).where(like(chatChannels.key, 'dm:%'));
  await db.delete(appUsers).where(like(appUsers.email, 'qa-chat-%'));
  const mk = async (name: string, role: string, departments: string[]) => (await db.insert(appUsers).values({ email: `qa-chat-${name}@example.com`, name: `QA Chat ${name}`, role, departments, status: 'active' }).returning())[0]!;
  const s = await mk('sales', 'member', ['sales']), f = await mk('fin', 'member', ['finance']), a = await mk('admin', 'admin', []), v = await mk('view', 'viewer', ['sales']);
  const U = (u: typeof s): ChatUser => ({ id: u.id, name: u.name, role: u.role as ChatUser['role'], departments: u.departments as ChatUser['departments'] });
  const [deal] = await db.insert(crmDeals).values({ title: 'QA chat deal' }).returning();

  // Channels: everyone for all, a department only for its members, every department for an admin.
  const names = async (u: typeof s) => (await svc.listChannels(U(u))).map((c) => c.name);
  assert.deepEqual((await names(s)).filter((n) => n !== 'Everyone'), ['Sales & CRM']);
  assert.deepEqual((await names(f)).filter((n) => n !== 'Everyone'), ['Finance & accounting']);
  assert.equal((await names(a)).length, 6, 'everyone plus five departments');
  await assert.rejects(() => svc.listChannels(null), /Sign in/);
  await assert.rejects(() => svc.listChannels({ ...U(s), id: null }), /own account/);

  // Writing, reading, unread.
  const everyone = (await svc.listChannels(U(s))).find((c) => c.kind === 'everyone')!;
  const m1 = await svc.postMessage(U(s), everyone.id, '  hello team  ');
  assert.equal(m1.body, 'hello team');
  assert.equal((await svc.listChannels(U(f))).find((c) => c.id === everyone.id)!.unread, 1, 'a colleague sees it as unread');
  assert.equal((await svc.listChannels(U(s))).find((c) => c.id === everyone.id)!.unread, 0, 'your own message is never unread');
  await svc.markRead(U(f), everyone.id);
  assert.equal((await svc.listChannels(U(f))).find((c) => c.id === everyone.id)!.unread, 0);
  assert.equal(await svc.unreadTotal(U(f)), 0);
  await assert.rejects(() => svc.postMessage(U(v), everyone.id, 'hi'), /view-only/);
  assert.equal((await svc.listMessages(U(v), everyone.id)).length >= 1, true, 'a view-only person can read');
  await assert.rejects(() => svc.postMessage(U(s), everyone.id, '   '), /message first/);

  // Only the department's members can read its channel; for anyone else it does not exist.
  const salesCh = (await svc.listChannels(U(s))).find((c) => c.kind === 'department')!;
  await svc.postMessage(U(s), salesCh.id, 'sales only');
  await assert.rejects(() => svc.listMessages(U(f), salesCh.id), /not found/);
  await assert.rejects(() => svc.postMessage(U(f), salesCh.id, 'sneaky'), /not found/);
  assert.equal((await svc.listMessages(U(a), salesCh.id)).length, 1, 'an admin can read every department');

  // Direct messages: one channel whoever starts it, private to the two.
  const dm = await svc.openDirect(U(s), f.id);
  const dm2 = await svc.openDirect(U(f), s.id);
  assert.equal(dm.id, dm2.id);
  assert.equal(dm.name, f.name);
  await svc.postMessage(U(s), dm.id, 'between us');
  await assert.rejects(() => svc.listMessages(U(a), dm.id), /not found/, 'not even an admin');
  assert.equal((await svc.listChannels(U(f))).find((c) => c.id === dm.id)!.name, s.name, 'each side sees the other’s name');
  await assert.rejects(() => svc.openDirect(U(s), s.id), /colleague/);

  // Deal channels need the CRM, and appear in the list once they have messages.
  await assert.rejects(() => svc.openDeal(U(f), deal!.id), /access to deals/);
  const dc = await svc.openDeal(U(s), deal!.id);
  assert.ok(!(await svc.listChannels(U(s))).some((c) => c.id === dc.id), 'an empty deal channel is not listed');
  await svc.postMessage(U(s), dc.id, 'about the deal');
  assert.ok((await svc.listChannels(U(s))).some((c) => c.id === dc.id));
  assert.equal((await svc.openDeal(U(s), deal!.id)).id, dc.id, 'opened once');

  // Edit and delete: your own only; deleted text is cleared and the order is kept.
  const e = await svc.editMessage(U(s), m1.id, 'hello everyone');
  assert.ok(e.editedAt && e.body === 'hello everyone');
  await assert.rejects(() => svc.editMessage(U(f), m1.id, 'mine now'), /only edit your own/);
  await assert.rejects(() => svc.deleteMessage(U(f), m1.id), /only delete your own/);
  const since = new Date(Date.now() - 60_000).toISOString();
  const d = await svc.deleteMessage(U(a), m1.id);
  assert.ok(d.deleted && d.body === '', 'an admin may delete');
  const changed = await svc.listMessages(U(f), everyone.id, { after: since });
  assert.ok(changed.some((x) => x.id === m1.id && x.deleted), 'what changed since a moment is sent again');
  assert.equal((await svc.listMessages(U(f), everyone.id, { after: new Date(Date.now() + 60_000).toISOString() })).length, 0, 'nothing new, nothing sent');

  await db.delete(chatChannels).where(like(chatChannels.key, 'dm:%'));
  await db.delete(crmDeals).where(eq(crmDeals.id, deal!.id));
  await db.delete(appUsers).where(like(appUsers.email, 'qa-chat-%'));
  console.log('chat (database): ok');
}
withDb().then(() => { console.log('chat: ok'); process.exit(0); }).catch((e) => { console.error(e); process.exit(1); });
