import { sql } from 'drizzle-orm';
import { getDb } from '@/db/client';
import { groupThreads, type MailRow, type MailThread } from './threads';

const MAX_MESSAGES = 600;

export interface MailDraft {
  id: string;
  contactId: string;
  contactName: string;
  contactEmail: string | null;
  subject: string | null;
  body: string;
  reason: string | null;
  createdAt: string;
}

const iso = (v: unknown) => (v instanceof Date ? v.toISOString() : new Date(String(v)).toISOString());

/** The conversations from the most recent emails on any contact's timeline, newest first. */
export async function loadThreads(): Promise<MailThread[]> {
  const rows = (await getDb().execute(sql`
    select a.id, a.contact_id, c.name as contact_name, c.email as contact_email, c.company, a.deal_id, a.summary, a.detail,
           a.direction, a.actor, a.created_at, a.done_at, a.priority
    from crm_activities a left join crm_contacts c on c.id = a.contact_id
    where a.kind = 'email' order by a.created_at desc limit ${MAX_MESSAGES}`)) as unknown as Record<string, unknown>[];
  const mapped: MailRow[] = rows.map((r) => ({
    id: String(r.id), contactId: (r.contact_id as string | null) ?? null, contactName: (r.contact_name as string | null) ?? null, contactEmail: (r.contact_email as string | null) ?? null,
    company: (r.company as string | null) ?? null, dealId: (r.deal_id as string | null) ?? null, summary: String(r.summary), detail: (r.detail as string | null) ?? null,
    direction: (r.direction as string | null) ?? null, actor: String(r.actor), createdAt: iso(r.created_at), doneAt: r.done_at ? iso(r.done_at) : null, priority: (r.priority as number | null) ?? null,
  }));
  return groupThreads(mapped);
}

/** Email drafts the Follow-up agent wrote, waiting for a person to read, edit and send. */
export async function loadDrafts(): Promise<MailDraft[]> {
  const rows = (await getDb().execute(sql`
    select d.id, d.contact_id, c.name as contact_name, c.email as contact_email, d.subject, d.body, d.reason, d.created_at
    from crm_drafts d join crm_contacts c on c.id = d.contact_id
    where d.status in ('pending','failed') and d.channel = 'email' order by d.created_at desc limit 50`)) as unknown as Record<string, unknown>[];
  return rows.map((r) => ({ id: String(r.id), contactId: String(r.contact_id), contactName: String(r.contact_name), contactEmail: (r.contact_email as string | null) ?? null, subject: (r.subject as string | null) ?? null, body: String(r.body), reason: (r.reason as string | null) ?? null, createdAt: iso(r.created_at) }));
}

/** People who have an email address, for the compose box. */
export async function loadRecipients(): Promise<{ id: string; name: string; email: string; company: string | null }[]> {
  const rows = (await getDb().execute(sql`
    select id, name, email, company from crm_contacts where email is not null and email <> '' and do_not_contact = false order by name limit 500`)) as unknown as { id: string; name: string; email: string; company: string | null }[];
  return rows.map((r) => ({ id: String(r.id), name: r.name, email: r.email, company: r.company ?? null }));
}
