// The call log: calls recorded on contacts' timelines, with what a person needs to see at a glance. Pure rules, tested without a database.

export interface CallRow {
  id: string;
  contactId: string | null;
  contactName: string;
  phone: string | null;
  company: string | null;
  dealId: string | null;
  direction: 'in' | 'out';
  summary: string;
  detail: string | null;
  durationSeconds: number | null;
  createdAt: string;
  handled: boolean;
  actor: string;
}

export type CallFilter = 'follow-up' | 'all' | 'missed' | 'out';

/** "Incoming call (no answer)" gives "no answer"; a call logged by hand has no status and counts as answered. */
export function statusOf(summary: string): string {
  const m = /\(([^)]+)\)\s*$/.exec(summary);
  return m ? m[1]!.toLowerCase() : 'completed';
}

export const isMissedCall = (c: CallRow) => c.direction === 'in' && (statusOf(c.summary) !== 'completed' || !c.durationSeconds);
/** Needs a person: a missed call nobody handled, or an answered incoming call that has not been marked handled. */
export const needsFollowUp = (c: CallRow) => c.direction === 'in' && !c.handled;

export function formatDuration(s: number | null): string {
  if (!s) return '–';
  const m = Math.floor(s / 60);
  return m ? `${m}m ${String(s % 60).padStart(2, '0')}s` : `${s}s`;
}

export function filterCalls(calls: CallRow[], filter: CallFilter, q = ''): CallRow[] {
  const needle = q.trim().toLowerCase();
  return calls.filter((c) => {
    if (filter === 'follow-up' && !needsFollowUp(c)) return false;
    if (filter === 'missed' && !isMissedCall(c)) return false;
    if (filter === 'out' && c.direction !== 'out') return false;
    return !needle || [c.contactName, c.company ?? '', c.phone ?? '', c.summary, c.detail ?? ''].join(' ').toLowerCase().includes(needle);
  });
}

export interface CallStats { total: number; incoming: number; outgoing: number; missed: number; followUp: number; avgSeconds: number }

export function callStats(calls: CallRow[]): CallStats {
  const answered = calls.filter((c) => c.durationSeconds);
  return {
    total: calls.length,
    incoming: calls.filter((c) => c.direction === 'in').length,
    outgoing: calls.filter((c) => c.direction === 'out').length,
    missed: calls.filter(isMissedCall).length,
    followUp: calls.filter(needsFollowUp).length,
    avgSeconds: answered.length ? Math.round(answered.reduce((s, c) => s + (c.durationSeconds ?? 0), 0) / answered.length) : 0,
  };
}
