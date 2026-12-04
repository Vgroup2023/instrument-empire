// A mailbox view over the email the CRM already records. Every email sent or received is a row on a contact's timeline; this
// groups them into conversations the way a mail program does. Pure rules here, so they can be tested without a database.

export interface MailMessage {
  id: string;
  direction: 'in' | 'out';
  subject: string;
  body: string;
  at: string;
  actor: string;
  /** For a received message: whether someone has marked it handled. Sent messages count as handled. */
  handled: boolean;
  priority: number | null;
  dealId: string | null;
}

export interface MailThread {
  key: string;
  contactId: string | null;
  contactName: string;
  contactEmail: string | null;
  company: string | null;
  /** The subject without Re: and Fwd:. */
  subject: string;
  /** Oldest first. */
  messages: MailMessage[];
  lastAt: string;
  lastDirection: 'in' | 'out';
  /** The last message came in and nobody has handled it. */
  needsReply: boolean;
  unhandled: number;
  preview: string;
  dealId: string | null;
}

export interface MailRow {
  id: string;
  contactId: string | null;
  contactName: string | null;
  contactEmail: string | null;
  company: string | null;
  dealId: string | null;
  summary: string;
  detail: string | null;
  direction: string | null;
  actor: string;
  createdAt: string;
  doneAt: string | null;
  priority: number | null;
}

export type Folder = 'needs-reply' | 'all' | 'sent';

/** "Re: Fwd: Parts quote" and "parts quote" are the same conversation. */
export function normSubject(s: string): string {
  const cleaned = s.replace(/^\s*((re|fw|fwd)\s*:\s*)+/i, '').trim();
  return cleaned || '(no subject)';
}

const clip = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);

export function groupThreads(rows: MailRow[]): MailThread[] {
  const map = new Map<string, MailThread>();
  for (const r of rows) {
    const subject = normSubject(r.summary);
    const key = `${r.contactId ?? `none:${r.contactEmail ?? r.id}`}|${subject.toLowerCase()}`;
    const direction: 'in' | 'out' = r.direction === 'in' ? 'in' : 'out';
    let t = map.get(key);
    if (!t) {
      t = { key, contactId: r.contactId, contactName: r.contactName ?? r.contactEmail ?? 'Unknown sender', contactEmail: r.contactEmail, company: r.company, subject, messages: [], lastAt: r.createdAt, lastDirection: direction, needsReply: false, unhandled: 0, preview: '', dealId: r.dealId };
      map.set(key, t);
    }
    t.messages.push({ id: r.id, direction, subject: r.summary, body: r.detail ?? '', at: r.createdAt, actor: r.actor, handled: direction === 'out' || r.doneAt !== null, priority: r.priority, dealId: r.dealId });
    if (r.dealId && !t.dealId) t.dealId = r.dealId;
  }
  const threads = [...map.values()];
  for (const t of threads) {
    t.messages.sort((a, b) => a.at.localeCompare(b.at));
    const last = t.messages[t.messages.length - 1]!;
    t.lastAt = last.at;
    t.lastDirection = last.direction;
    t.unhandled = t.messages.filter((m) => m.direction === 'in' && !m.handled).length;
    t.needsReply = last.direction === 'in' && !last.handled;
    t.preview = clip((last.body || last.subject).replace(/\s+/g, ' ').trim(), 140);
  }
  return threads.sort((a, b) => b.lastAt.localeCompare(a.lastAt));
}

export function filterThreads(threads: MailThread[], folder: Folder, q = ''): MailThread[] {
  const needle = q.trim().toLowerCase();
  return threads.filter((t) => {
    if (folder === 'needs-reply' && !t.needsReply) return false;
    if (folder === 'sent' && !t.messages.some((m) => m.direction === 'out')) return false;
    if (!needle) return true;
    return [t.subject, t.contactName, t.contactEmail ?? '', t.company ?? '', ...t.messages.map((m) => m.body)].join(' ').toLowerCase().includes(needle);
  });
}

export function folderCounts(threads: MailThread[]): Record<Folder, number> {
  return { 'needs-reply': threads.filter((t) => t.needsReply).length, all: threads.length, sent: threads.filter((t) => t.messages.some((m) => m.direction === 'out')).length };
}
