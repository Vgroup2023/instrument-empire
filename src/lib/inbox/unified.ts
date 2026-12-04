import { sql } from 'drizzle-orm';
import { getDb } from '@/db/client';
import { canAccess } from '@/lib/auth/permissions';
import { listTasks, type Viewer } from '@/lib/team/tasks';
import type { InboxItem } from './types';
export type { InboxItem, InboxKind } from './types';
export { KIND_LABEL } from './types';

// One list of everything waiting on a person, from every part of the app: tasks handed to them or their department, CRM tasks,
// messages to answer, drafts to approve, urgent agent findings and quotes waiting for review. It reads what each part already
// stores, so nothing moves and nothing is duplicated; a source only appears for someone who may open its page.

const rows = async <T>(q: Promise<unknown>): Promise<T[]> => {
  try {
    return (await q) as unknown as T[];
  } catch {
    // One source failing must not hide the rest of the list.
    return [];
  }
};
const iso = (v: unknown) => (v instanceof Date ? v.toISOString() : new Date(String(v)).toISOString());
const clip = (s: string | null, n = 140) => (s ? (s.length > n ? `${s.slice(0, n - 1)}…` : s) : null);

/** Overdue first within urgent, then urgent, then by due date, then newest. Pure, so it can be tested. */
export function rankInbox(items: InboxItem[], now = Date.now()): InboxItem[] {
  const dueMs = (i: InboxItem) => (i.due ? new Date(i.due).getTime() : Infinity);
  const overdue = (i: InboxItem) => dueMs(i) < now;
  const tier = (i: InboxItem) => (i.urgent ? 0 : overdue(i) ? 1 : 2);
  return [...items].sort((a, b) => tier(a) - tier(b) || dueMs(a) - dueMs(b) || new Date(b.at).getTime() - new Date(a.at).getTime());
}

export async function unifiedInbox(v: Viewer, limit = 60): Promise<InboxItem[]> {
  const db = getDb();
  const may = (href: string) => canAccess(v, href, 'GET');
  const out: InboxItem[] = [];

  const [team, crmTasks, messages, drafts, findings, quotes] = await Promise.all([
    listTasks(v, 'inbox').catch(() => []),
    may('/dashboard/crm')
      ? rows<{ id: string; summary: string; detail: string | null; actor: string; due_at: Date | null; created_at: Date; contact: string | null }>(db.execute(sql`
          select a.id, a.summary, a.detail, a.actor, a.due_at, a.created_at, c.name as contact
          from crm_activities a left join crm_contacts c on c.id = a.contact_id
          where a.kind = 'task' and a.done_at is null order by a.due_at nulls last, a.created_at desc limit 40`))
      : [],
    may('/dashboard/crm')
      ? rows<{ id: string; summary: string; detail: string | null; channel: string | null; priority: number | null; created_at: Date; contact: string | null }>(db.execute(sql`
          select a.id, a.summary, a.detail, a.channel, a.priority, a.created_at, c.name as contact
          from crm_activities a left join crm_contacts c on c.id = a.contact_id
          where a.direction = 'in' and a.done_at is null and a.kind in ('email','sms','call') order by a.created_at desc limit 40`))
      : [],
    may('/dashboard/crm')
      ? rows<{ id: string; subject: string | null; body: string; reason: string | null; channel: string; created_at: Date; contact: string | null }>(db.execute(sql`
          select d.id, d.subject, d.body, d.reason, d.channel, d.created_at, c.name as contact
          from crm_drafts d left join crm_contacts c on c.id = d.contact_id where d.status = 'pending' order by d.created_at desc limit 30`))
      : [],
    may('/dashboard/agents')
      ? rows<{ id: string; title: string; detail: string; agent: string; created_at: Date }>(db.execute(sql`
          select id, title, detail, agent, created_at from agent_findings where status = 'open' and severity in ('critical','high') order by created_at desc limit 20`))
      : [],
    may('/dashboard/rfqs')
      ? rows<{ id: string; rfq_number: string; customer_name: string; due_date: string | null; created_at: Date }>(db.execute(sql`
          select id, rfq_number, customer_name, due_date::text as due_date, created_at from rfqs where status = 'estimator_review' order by due_date nulls last, created_at desc limit 20`))
      : [],
  ]);

  for (const t of team) out.push({ key: `task:${t.id}`, kind: 'task', id: t.id, title: t.title, detail: clip(t.detail), from: t.fromName, href: t.href ?? '/dashboard/inbox', at: t.createdAt, due: t.dueDate, urgent: false, overdue: false, canComplete: v.role !== 'viewer' });
  for (const a of crmTasks) out.push({ key: `crm-task:${a.id}`, kind: 'crm-task', id: a.id, title: a.summary, detail: clip(a.detail ?? (a.contact ? `About ${a.contact}` : null)), from: a.actor, href: '/dashboard/crm', at: iso(a.created_at), due: a.due_at ? iso(a.due_at) : null, urgent: false, overdue: false, canComplete: v.role !== 'viewer' });
  for (const m of messages) out.push({ key: `message:${m.id}`, kind: 'message', id: m.id, title: `${m.contact ?? 'Someone'}: ${m.summary}`, detail: clip(m.detail), from: m.channel ?? 'message', href: '/dashboard/crm', at: iso(m.created_at), due: null, urgent: (m.priority ?? 0) >= 70, overdue: false, canComplete: v.role !== 'viewer' });
  for (const d of drafts) out.push({ key: `draft:${d.id}`, kind: 'draft', id: d.id, title: `Reply to ${d.contact ?? 'a contact'}${d.subject ? `: ${d.subject}` : ''}`, detail: clip(d.reason ?? d.body), from: 'Follow-up agent', href: '/dashboard/crm', at: iso(d.created_at), due: null, urgent: false, overdue: false, canComplete: false });
  for (const f of findings) out.push({ key: `finding:${f.id}`, kind: 'finding', id: f.id, title: f.title, detail: clip(f.detail), from: f.agent, href: '/dashboard/agents', at: iso(f.created_at), due: null, urgent: true, overdue: false, canComplete: false });
  for (const q of quotes) out.push({ key: `quote:${q.id}`, kind: 'quote', id: q.id, title: `Review quote ${q.rfq_number} for ${q.customer_name}`, detail: null, from: 'Quoting estimator', href: `/dashboard/rfqs/${q.id}`, at: iso(q.created_at), due: q.due_date ? new Date(`${q.due_date}T23:59:59Z`).toISOString() : null, urgent: false, overdue: false, canComplete: false });

  const now = Date.now();
  return rankInbox(out, now).slice(0, limit).map((i) => ({ ...i, overdue: i.due ? new Date(i.due).getTime() < now : false }));
}
