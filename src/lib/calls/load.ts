import { sql } from 'drizzle-orm';
import { getDb } from '@/db/client';
import type { CallRow } from './log';

const iso = (v: unknown) => (v instanceof Date ? v.toISOString() : new Date(String(v)).toISOString());

/** The most recent calls on any contact's timeline, newest first. */
export async function loadCalls(limit = 300): Promise<CallRow[]> {
  const rows = (await getDb().execute(sql`
    select a.id, a.contact_id, c.name as contact_name, c.phone, c.company, a.deal_id, a.direction, a.summary, a.detail,
           a.duration_seconds, a.created_at, a.done_at, a.actor
    from crm_activities a left join crm_contacts c on c.id = a.contact_id
    where a.kind = 'call' order by a.created_at desc limit ${limit}`)) as unknown as Record<string, unknown>[];
  return rows.map((r) => ({
    id: String(r.id), contactId: (r.contact_id as string | null) ?? null, contactName: (r.contact_name as string | null) ?? 'Unknown caller', phone: (r.phone as string | null) ?? null,
    company: (r.company as string | null) ?? null, dealId: (r.deal_id as string | null) ?? null, direction: r.direction === 'in' ? 'in' : 'out', summary: String(r.summary),
    detail: (r.detail as string | null) ?? null, durationSeconds: (r.duration_seconds as number | null) ?? null, createdAt: iso(r.created_at), handled: r.direction !== 'in' || r.done_at !== null, actor: String(r.actor),
  }));
}

/** People with a phone number, for the "Log a call" box. */
export async function loadCallable(): Promise<{ id: string; name: string; phone: string; company: string | null }[]> {
  const rows = (await getDb().execute(sql`
    select id, name, phone, company from crm_contacts where phone is not null and phone <> '' and do_not_contact = false order by name limit 500`)) as unknown as { id: string; name: string; phone: string; company: string | null }[];
  return rows.map((r) => ({ id: String(r.id), name: r.name, phone: r.phone, company: r.company ?? null }));
}
