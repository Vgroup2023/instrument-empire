import { and, desc, eq, gte, lt, lte, like } from 'drizzle-orm';
import { getDb } from '@/db/client';
import { appUsers, auditLogs } from '@/db/schema';

// Reading the audit trail: filters, paging and the CSV export. The trail itself is append-only (see migration 0027).

export interface AuditFilters {
  action?: string;
  actorId?: string;
  targetType?: string;
  from?: Date;
  to?: Date;
  limit: number;
  /** Return rows older than this one (a created-at ISO time). */
  before?: Date;
}

export interface AuditEntry {
  id: string;
  createdAt: string;
  actorId: string | null;
  actorName: string | null;
  actorEmail: string | null;
  action: string;
  targetType: string;
  targetId: string | null;
  metadata: Record<string, unknown>;
  ipAddress: string | null;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const WORD = /^[a-z0-9_.:-]{1,80}$/i;

/** Pure: reads filters from a query string. Anything malformed is ignored rather than trusted. */
export function parseAuditFilters(q: URLSearchParams): AuditFilters {
  const date = (k: string, endOfDay = false) => {
    const v = q.get(k);
    if (!v || !/^\d{4}-\d{2}-\d{2}(T[\d:.]+Z?)?$/.test(v)) return undefined;
    const d = new Date(v.length === 10 ? `${v}T${endOfDay ? '23:59:59.999' : '00:00:00.000'}Z` : v);
    return Number.isNaN(d.getTime()) ? undefined : d;
  };
  const action = q.get('action')?.trim();
  const actorId = q.get('actor')?.trim();
  const targetType = q.get('target')?.trim();
  const limit = Math.min(Math.max(Number(q.get('limit')) || 100, 1), 500);
  return {
    action: action && WORD.test(action) ? action : undefined,
    actorId: actorId && UUID.test(actorId) ? actorId : undefined,
    targetType: targetType && WORD.test(targetType) ? targetType : undefined,
    from: date('from'),
    to: date('to', true),
    before: date('before'),
    limit,
  };
}

export async function listAuditTrail(organizationId: string, f: AuditFilters): Promise<AuditEntry[]> {
  const where = and(
    eq(auditLogs.organizationId, organizationId),
    f.action ? like(auditLogs.action, `${f.action.replace(/[%_]/g, '')}%`) : undefined,
    f.actorId ? eq(auditLogs.actorId, f.actorId) : undefined,
    f.targetType ? eq(auditLogs.targetType, f.targetType) : undefined,
    f.from ? gte(auditLogs.createdAt, f.from) : undefined,
    f.to ? lte(auditLogs.createdAt, f.to) : undefined,
    f.before ? lt(auditLogs.createdAt, f.before) : undefined,
  );
  const rows = await getDb()
    .select({ a: auditLogs, name: appUsers.name, email: appUsers.email })
    .from(auditLogs)
    .leftJoin(appUsers, eq(appUsers.id, auditLogs.actorId))
    .where(where)
    .orderBy(desc(auditLogs.createdAt), desc(auditLogs.id))
    .limit(f.limit);
  return rows.map((r) => ({
    id: r.a.id,
    createdAt: r.a.createdAt.toISOString(),
    actorId: r.a.actorId,
    actorName: r.name,
    actorEmail: r.email,
    action: r.a.action,
    targetType: r.a.targetType,
    targetId: r.a.targetId,
    metadata: (r.a.metadata ?? {}) as Record<string, unknown>,
    ipAddress: r.a.ipAddress,
  }));
}

/** Pure: a CSV a spreadsheet opens safely. A cell that starts with = + - @ is prefixed so it cannot run as a formula. */
export function auditCsv(rows: AuditEntry[]): string {
  const cell = (v: unknown) => {
    let s = v === null || v === undefined ? '' : typeof v === 'string' ? v : JSON.stringify(v);
    if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
    return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const head = ['Time (UTC)', 'Who', 'Email', 'Action', 'Target type', 'Target', 'Details', 'IP address'];
  const lines = rows.map((r) => [r.createdAt, r.actorName ?? (r.actorId ? 'Unknown' : 'System'), r.actorEmail, r.action, r.targetType, r.targetId, r.metadata, r.ipAddress].map(cell).join(','));
  return [head.join(','), ...lines].join('\r\n') + '\r\n';
}
