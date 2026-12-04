import { canAccess, effectiveDepartments, DEPARTMENTS, type DepartmentKey, type Principal } from '@/lib/auth/permissions';

// Who may read and write which chat channel. Pure rules (no database), shared by the server and the tests.

export type ChannelKind = 'everyone' | 'department' | 'deal' | 'direct';

export interface ChannelRef {
  kind: ChannelKind;
  department: string | null;
  userA: string | null;
  userB: string | null;
}

export type ChatUser = Principal & { id: string | null; name: string };

export const MAX_BODY = 4000;
export const everyoneKey = () => 'everyone';
export const deptKey = (d: DepartmentKey) => `dept:${d}`;
export const dealKey = (dealId: string) => `deal:${dealId}`;
/** The same two people always give the same key, whoever starts the conversation. */
export const dmKey = (a: string, b: string) => `dm:${[a, b].sort().join(':')}`;

export const deptName = (d: string) => DEPARTMENTS.find((x) => x.key === d)?.name ?? d;

/** The departments whose channels this person belongs in: their own, or all of them for an owner or admin. */
export function chatDepartments(u: Principal): DepartmentKey[] {
  return effectiveDepartments(u);
}

export function canSeeChannel(u: ChatUser, ch: ChannelRef): boolean {
  switch (ch.kind) {
    case 'everyone': return true;
    case 'department': return ch.department !== null && chatDepartments(u).includes(ch.department as DepartmentKey);
    case 'deal': return canAccess(u, '/dashboard/crm', 'GET');
    case 'direct': return u.id !== null && (ch.userA === u.id || ch.userB === u.id);
  }
}

/** A view-only person can read but not write. */
export const canPost = (u: ChatUser) => u.id !== null && u.role !== 'viewer';
/** People delete their own messages; owners and admins may delete anyone's. */
export const canDelete = (u: ChatUser, authorId: string | null) => u.id !== null && (u.id === authorId || u.role === 'owner' || u.role === 'admin');
export const canEdit = (u: ChatUser, authorId: string | null) => u.id !== null && u.id === authorId && u.role !== 'viewer';

export function cleanBody(raw: unknown): string {
  if (typeof raw !== 'string') throw new Error('Write a message first.');
  const body = raw.replace(/\r\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
  if (!body) throw new Error('Write a message first.');
  if (body.length > MAX_BODY) throw new Error(`Messages can be up to ${MAX_BODY} characters.`);
  return body;
}

export interface ChannelListItem {
  id: string;
  key: string;
  kind: ChannelKind;
  name: string;
  department: string | null;
  dealId: string | null;
  lastAt: string | null;
  preview: string | null;
  unread: number;
}

/** Everyone first, then departments, then deals and direct messages by latest activity. */
export function orderChannels(list: ChannelListItem[]): ChannelListItem[] {
  const rank = (c: ChannelListItem) => (c.kind === 'everyone' ? 0 : c.kind === 'department' ? 1 : 2);
  return [...list].sort((a, b) => rank(a) - rank(b) || (rank(a) === 2 ? (b.lastAt ?? '').localeCompare(a.lastAt ?? '') : a.name.localeCompare(b.name)));
}
