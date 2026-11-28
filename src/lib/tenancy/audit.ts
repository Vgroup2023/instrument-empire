import { auditLogs } from '@/db/schema';

// Writes one row to the append-only audit trail. Pass the transaction the change itself runs in, so the change and its
// record are saved together or not at all: a sensitive change can never happen without a trail, and a failed change leaves none.

/** Anything that can insert a row: a drizzle database or, better, the transaction a change runs in. */
export interface Inserter {
  insert: (table: typeof auditLogs) => { values: (v: typeof auditLogs.$inferInsert) => PromiseLike<unknown> };
}

export interface AuditEvent {
  organizationId: string;
  actorId: string | null;
  action: string;
  targetType: string;
  targetId?: string | null;
  metadata?: Record<string, unknown>;
  ipAddress?: string | null;
}

const SECRET_KEY = /pass(word)?|secret|token|authorization|cookie|ssn|pin\b|api[_-]?key/i;

/** Drops anything that looks like a secret, at any depth, so a careless caller cannot put one in the trail. */
export function redact(value: unknown, depth = 0): unknown {
  if (value === null || typeof value !== 'object') return typeof value === 'string' && value.length > 2000 ? `${value.slice(0, 2000)}…` : value;
  if (depth > 5) return '[too deep]';
  if (Array.isArray(value)) return value.slice(0, 50).map((v) => redact(v, depth + 1));
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(value as Record<string, unknown>)) out[k] = SECRET_KEY.test(k) ? '[removed]' : redact(v, depth + 1);
  return out;
}

/** The caller's address from the proxy headers (Netlify sets x-nf-client-connection-ip), or null if there is none. */
export function clientIp(headers: { get(name: string): string | null }): string | null {
  const raw = headers.get('x-nf-client-connection-ip') ?? headers.get('x-forwarded-for')?.split(',')[0] ?? headers.get('x-real-ip');
  const ip = raw?.trim();
  return ip && ip.length <= 64 ? ip : null;
}

export async function audit(tx: Inserter, e: AuditEvent): Promise<void> {
  await tx.insert(auditLogs).values({
    organizationId: e.organizationId,
    actorId: e.actorId,
    action: e.action,
    targetType: e.targetType,
    targetId: e.targetId ?? null,
    metadata: redact(e.metadata ?? {}) as Record<string, unknown>,
    ipAddress: e.ipAddress ?? null,
  });
}
