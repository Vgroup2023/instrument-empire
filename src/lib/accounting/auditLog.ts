import { getDb } from '@/db/client';
import { auditLog } from '@/db/schema';
import { desc, eq } from 'drizzle-orm';
import type { Executor } from '@/lib/accounting/entryRules';
import { currentActor } from '@/lib/tenancy/actor';

// A change-history trail for month-end/audit review: what changed, the snapshot after (and before, for a deletion or
// where the caller has it), who did it, and when. For an update, the "before" is the previous row for the same record.
// Who is the signed-in person, or the API key / job that acted (see src/lib/tenancy/actor.ts). Recording without a
// transaction is best-effort: a logging failure never blocks the underlying save, but it is written to the server log
// so a gap can be seen and chased.

export type AuditEntityType =
  | 'journal_entry' | 'account'
  | 'invoice' | 'invoice_payment' | 'estimate' | 'bill' | 'bill_payment' | 'expense' | 'customer' | 'vendor' | 'product' | 'transfer'
  | 'pay_run' | 'tax_return' | 'bank_connection' | 'bank_account' | 'insurance_policy' | 'loan';
export type AuditAction = 'create' | 'update' | 'delete';

export interface AuditLogEntry {
  Id: string;
  EntityType: AuditEntityType;
  EntityId: string;
  Action: AuditAction;
  Before: unknown;
  After: unknown;
  /** Who made the change (a person's name, "API key: …", or empty for a system job). */
  Actor?: string;
  CreatedAt: string;
}

export interface RecordAuditLogInput {
  entityType: AuditEntityType;
  entityId: string;
  action: AuditAction;
  before?: unknown;
  after?: unknown;
}

/**
 * With no executor this is best-effort (see above). Pass the open transaction
 * and the row is written atomically with the change itself: both land or
 * neither does, so the trail can never silently miss a committed change.
 */
async function resolveActor(): Promise<{ actorId: string | null; actorLabel: string | null }> {
  const set = currentActor();
  if (set) return { actorId: set.id, actorLabel: set.label };
  try {
    // Imported here because the tenant lookup itself uses the database.
    const { getTenantContext } = await import('@/lib/tenancy/context');
    const ctx = await getTenantContext();
    if (ctx) return { actorId: ctx.user.id, actorLabel: ctx.user.name || ctx.user.email || null };
  } catch {
    // Outside a request (a script, a test): nobody to name.
  }
  return { actorId: null, actorLabel: null };
}

/**
 * With no executor this is best-effort (see above). Pass the open transaction
 * and the row is written atomically with the change itself: both land or
 * neither does, so the trail can never silently miss a committed change.
 */
export async function recordAuditLog(input: RecordAuditLogInput, ex?: Executor): Promise<void> {
  const row = {
    entityType: input.entityType,
    entityId: input.entityId,
    action: input.action,
    before: input.before ?? null,
    after: input.after ?? null,
    ...(await resolveActor()),
  };
  if (ex) {
    await ex.insert(auditLog).values(row);
    return;
  }
  try {
    await getDb().insert(auditLog).values(row);
  } catch (err) {
    // Never block the save, but leave a trace so a missing row can be investigated.
    console.error(JSON.stringify({ audit: 'write-failed', entityType: input.entityType, entityId: input.entityId, action: input.action, error: err instanceof Error ? err.message : String(err) }));
  }
}

interface AuditSpec<A extends unknown[], R> {
  entityType: AuditEntityType;
  action: AuditAction;
  /** The record(s) this call changed, from its result and arguments. Default: the result itself, by its Id. */
  record?: (result: R, args: A) => { id: string; after?: unknown }[] | Promise<{ id: string; after?: unknown }[]>;
  /** Reads the record as it is now, before the call changes it. A failure here never stops the call. */
  before?: (args: A) => Promise<unknown>;
}

/**
 * Wraps a function that changes the books so every successful call leaves an entry in the audit trail: who, what, and
 * the record before (for an edit or deletion) and after. A call that fails writes nothing. The wrapped function keeps
 * its name, arguments and result, so no caller changes.
 */
export function audited<A extends unknown[], R>(spec: AuditSpec<A, R>, fn: (...args: A) => Promise<R>): (...args: A) => Promise<R> {
  return async (...args: A) => {
    let before: unknown;
    if (spec.before) {
      try {
        before = await spec.before(args);
      } catch {
        before = undefined; // the call itself will report a missing or invalid record
      }
    }
    const result = await fn(...args);
    const items = spec.record ? await spec.record(result, args) : [{ id: (result as { Id: string }).Id, after: result as unknown }];
    for (const item of items) {
      await recordAuditLog({
        entityType: spec.entityType,
        entityId: item.id,
        action: spec.action,
        before,
        after: spec.action === 'delete' ? undefined : (item.after ?? result),
      });
    }
    return result;
  };
}

const LIST_LIMIT = 200;

export async function listAuditLog(entityType?: AuditEntityType, limit = LIST_LIMIT): Promise<AuditLogEntry[]> {
  const db = getDb();
  const rows = entityType
    ? await db.select().from(auditLog).where(eq(auditLog.entityType, entityType)).orderBy(desc(auditLog.createdAt)).limit(Math.min(Math.max(1, limit), LIST_LIMIT))
    : await db.select().from(auditLog).orderBy(desc(auditLog.createdAt)).limit(Math.min(Math.max(1, limit), LIST_LIMIT));
  return rows.map((row) => ({
    Id: row.id,
    EntityType: row.entityType,
    EntityId: row.entityId,
    Action: row.action,
    Before: row.before,
    After: row.after,
    Actor: row.actorLabel ?? undefined,
    CreatedAt: row.createdAt.toISOString(),
  }));
}
