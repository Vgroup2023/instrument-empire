import { and, asc, desc, eq, gt, inArray, isNull, ne, or, sql } from 'drizzle-orm';
import { getDb } from '@/db/client';
import { appUsers, chatChannels, chatMessages, chatReads, crmDeals } from '@/db/schema';
import { ConflictError, ForbiddenError, NotFoundError, ValidationError, uuid } from '@/lib/validation';
import {
  canDelete, canEdit, canPost, canSeeChannel, chatDepartments, cleanBody, dealKey, deptKey, deptName, dmKey, everyoneKey, orderChannels,
  type ChannelKind, type ChannelListItem, type ChatUser,
} from './rules';

export interface ChatMessage {
  id: string;
  channelId: string;
  authorId: string | null;
  authorName: string;
  body: string;
  createdAt: string;
  editedAt: string | null;
  deleted: boolean;
}

type ChannelRow = typeof chatChannels.$inferSelect;
const toMessage = (m: typeof chatMessages.$inferSelect): ChatMessage => ({
  id: m.id, channelId: m.channelId, authorId: m.authorId, authorName: m.authorName, body: m.deletedAt ? '' : m.body, createdAt: m.createdAt.toISOString(),
  editedAt: m.editedAt ? m.editedAt.toISOString() : null, deleted: m.deletedAt !== null,
});
const ref = (c: ChannelRow) => ({ kind: c.kind as ChannelKind, department: c.department, userA: c.userA, userB: c.userB });

/** Chat needs a personal account: messages carry who wrote them. */
export function requireAccount(u: ChatUser | null): ChatUser & { id: string } {
  if (!u) throw new ForbiddenError('Sign in to use chat.');
  if (!u.id) throw new ConflictError('Sign in with your own account to use chat.');
  return u as ChatUser & { id: string };
}

/** The shared channels every person has: everyone, and one per department they belong to. Made once, whoever asks first. */
async function ensureBaseChannels(u: ChatUser) {
  const db = getDb();
  const wanted = [{ key: everyoneKey(), kind: 'everyone', name: 'Everyone', department: null as string | null }, ...chatDepartments(u).map((d) => ({ key: deptKey(d), kind: 'department', name: deptName(d), department: d as string | null }))];
  await db.insert(chatChannels).values(wanted).onConflictDoNothing();
}

export async function listChannels(user: ChatUser | null): Promise<ChannelListItem[]> {
  const u = requireAccount(user);
  await ensureBaseChannels(u);
  const db = getDb();
  const rows = await db.select().from(chatChannels)
    .where(or(ne(chatChannels.kind, 'direct'), eq(chatChannels.userA, u.id), eq(chatChannels.userB, u.id)));
  const visible = rows.filter((c) => canSeeChannel(u, ref(c)));
  if (!visible.length) return [];
  const ids = visible.map((c) => c.id);
  const stats = (await db.execute(sql`
    select c.id,
      (select max(created_at) from chat_messages m where m.channel_id = c.id) as last_at,
      (select left(case when m.deleted_at is null then m.body else 'Message deleted' end, 90) from chat_messages m where m.channel_id = c.id order by m.created_at desc limit 1) as preview,
      (select count(*)::int from chat_messages m where m.channel_id = c.id and m.deleted_at is null and m.author_id is distinct from ${u.id}::uuid
         and m.created_at > coalesce((select r.last_read_at from chat_reads r where r.channel_id = c.id and r.user_id = ${u.id}::uuid), '-infinity'::timestamptz)) as unread
    from chat_channels c where c.id in ${ids}`)) as unknown as { id: string; last_at: Date | null; preview: string | null; unread: number }[];
  const by = new Map(stats.map((s) => [s.id, s]));
  // A deal's channel is listed once it has messages; it is opened from the deal itself the first time.
  const names = new Map<string, string>();
  const dmIds = visible.filter((c) => c.kind === 'direct').flatMap((c) => [c.userA, c.userB]).filter((x): x is string => !!x && x !== u.id);
  if (dmIds.length) for (const p of await db.select({ id: appUsers.id, name: appUsers.name }).from(appUsers).where(inArray(appUsers.id, dmIds))) names.set(p.id, p.name);
  const items: ChannelListItem[] = [];
  for (const c of visible) {
    const s = by.get(c.id);
    if (c.kind === 'deal' && !s?.last_at) continue;
    const other = c.kind === 'direct' ? (c.userA === u.id ? c.userB : c.userA) : null;
    items.push({ id: c.id, key: c.key, kind: c.kind as ChannelKind, name: other ? (names.get(other) ?? 'Colleague') : c.name, department: c.department, dealId: c.dealId, lastAt: s?.last_at ? new Date(s.last_at).toISOString() : null, preview: s?.preview ?? null, unread: s?.unread ?? 0 });
  }
  return orderChannels(items);
}

async function channelFor(u: ChatUser, id: string): Promise<ChannelRow> {
  const [c] = await getDb().select().from(chatChannels).where(eq(chatChannels.id, uuid(id, 'Channel')));
  // A channel the person may not see is reported as missing, so its existence is not revealed.
  if (!c || !canSeeChannel(u, ref(c))) throw new NotFoundError('That conversation was not found.');
  return c;
}

export async function openDirect(user: ChatUser | null, otherId: string): Promise<ChannelListItem> {
  const u = requireAccount(user);
  const other = uuid(otherId, 'Person');
  if (other === u.id) throw new ValidationError('Choose a colleague to write to.');
  const db = getDb();
  const [p] = await db.select({ id: appUsers.id, name: appUsers.name, status: appUsers.status }).from(appUsers).where(eq(appUsers.id, other));
  if (!p || p.status !== 'active') throw new NotFoundError('That person was not found.');
  const [a, b] = [u.id, other].sort();
  await db.insert(chatChannels).values({ key: dmKey(u.id, other), kind: 'direct', name: 'Direct message', userA: a, userB: b }).onConflictDoNothing();
  const [c] = await db.select().from(chatChannels).where(eq(chatChannels.key, dmKey(u.id, other)));
  return { id: c!.id, key: c!.key, kind: 'direct', name: p.name, department: null, dealId: null, lastAt: null, preview: null, unread: 0 };
}

export async function openDeal(user: ChatUser | null, dealId: string): Promise<ChannelListItem> {
  const u = requireAccount(user);
  const id = uuid(dealId, 'Deal');
  if (!canSeeChannel(u, { kind: 'deal', department: null, userA: null, userB: null })) throw new ForbiddenError('Your account does not have access to deals.');
  const db = getDb();
  const [deal] = await db.select({ id: crmDeals.id, title: crmDeals.title }).from(crmDeals).where(eq(crmDeals.id, id));
  if (!deal) throw new NotFoundError('That deal was not found.');
  await db.insert(chatChannels).values({ key: dealKey(id), kind: 'deal', name: deal.title, dealId: id }).onConflictDoNothing();
  const [c] = await db.select().from(chatChannels).where(eq(chatChannels.key, dealKey(id)));
  return { id: c!.id, key: c!.key, kind: 'deal', name: c!.name, department: null, dealId: id, lastAt: null, preview: null, unread: 0 };
}

/** Messages in a channel, oldest first: the latest 100, or only those after a moment (the page asks for new ones every few seconds). */
export async function listMessages(user: ChatUser | null, channelId: string, opts: { after?: string | null } = {}): Promise<ChatMessage[]> {
  const u = requireAccount(user);
  await channelFor(u, channelId);
  const db = getDb();
  if (opts.after) {
    const t = new Date(opts.after);
    if (Number.isNaN(t.getTime())) throw new ValidationError('That time is not valid.');
    // Edits and deletions also change what a message shows, so they are sent again; the page replaces by id.
    const rows = await db.select().from(chatMessages)
      .where(and(eq(chatMessages.channelId, channelId), or(gt(chatMessages.createdAt, t), gt(chatMessages.editedAt, t), gt(chatMessages.deletedAt, t))))
      .orderBy(asc(chatMessages.createdAt)).limit(200);
    return rows.map(toMessage);
  }
  const rows = await db.select().from(chatMessages).where(eq(chatMessages.channelId, channelId)).orderBy(desc(chatMessages.createdAt)).limit(100);
  return rows.reverse().map(toMessage);
}

export async function postMessage(user: ChatUser | null, channelId: string, body: unknown): Promise<ChatMessage> {
  const u = requireAccount(user);
  if (!canPost(u)) throw new ForbiddenError('A view-only account can read chat but not write in it.');
  await channelFor(u, channelId);
  let text: string;
  try { text = cleanBody(body); } catch (err) { throw new ValidationError((err as Error).message); }
  const db = getDb();
  const [m] = await db.insert(chatMessages).values({ channelId, authorId: u.id, authorName: u.name, body: text }).returning();
  await db.update(chatChannels).set({ updatedAt: new Date() }).where(eq(chatChannels.id, channelId));
  // Writing in a conversation means you have read it.
  await markRead(u, channelId);
  return toMessage(m!);
}

export async function editMessage(user: ChatUser | null, id: string, body: unknown): Promise<ChatMessage> {
  const u = requireAccount(user);
  const db = getDb();
  const [m] = await db.select().from(chatMessages).where(eq(chatMessages.id, uuid(id, 'Message')));
  if (!m || m.deletedAt) throw new NotFoundError('That message was not found.');
  await channelFor(u, m.channelId);
  if (!canEdit(u, m.authorId)) throw new ForbiddenError('You can only edit your own messages.');
  let text: string;
  try { text = cleanBody(body); } catch (err) { throw new ValidationError((err as Error).message); }
  const [row] = await db.update(chatMessages).set({ body: text, editedAt: new Date() }).where(eq(chatMessages.id, m.id)).returning();
  return toMessage(row!);
}

export async function deleteMessage(user: ChatUser | null, id: string): Promise<ChatMessage> {
  const u = requireAccount(user);
  const db = getDb();
  const [m] = await db.select().from(chatMessages).where(eq(chatMessages.id, uuid(id, 'Message')));
  if (!m) throw new NotFoundError('That message was not found.');
  await channelFor(u, m.channelId);
  if (!canDelete(u, m.authorId)) throw new ForbiddenError('You can only delete your own messages.');
  const [row] = await db.update(chatMessages).set({ deletedAt: new Date(), body: '' }).where(and(eq(chatMessages.id, m.id), isNull(chatMessages.deletedAt))).returning();
  return toMessage(row ?? m);
}

export async function markRead(user: ChatUser | null, channelId: string): Promise<void> {
  const u = requireAccount(user);
  await channelFor(u, channelId);
  await getDb().insert(chatReads).values({ channelId, userId: u.id, lastReadAt: new Date() })
    .onConflictDoUpdate({ target: [chatReads.channelId, chatReads.userId], set: { lastReadAt: new Date() } });
}

/** Unread messages across every channel the person can see, for the bell in the top bar. Never throws. */
export async function unreadTotal(user: ChatUser | null): Promise<number> {
  try {
    const u = requireAccount(user);
    return (await listChannels(u)).reduce((n, c) => n + c.unread, 0);
  } catch {
    return 0;
  }
}
