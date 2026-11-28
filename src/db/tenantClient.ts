import type postgres from 'postgres';
import { currentScope, runAsSystem, settingsFor, type Scope } from '@/lib/tenancy/scope';

// Wraps the database connection so that every statement runs with its organization, teams and role set for Postgres.
// Drizzle only ever calls unsafe() (one statement) and begin() (a transaction) on the connection, so those are the two
// things replaced. The settings are transaction-local, so they cannot outlive the statement or leak to another request
// that happens to reuse the pooled connection, and they work behind PgBouncer in transaction mode.

const SET = 'select set_config(\'app.org_id\', $1, true), set_config(\'app.team_ids\', $2, true), set_config(\'app.org_role\', $3, true)';

/** Who is asking: an explicit scope, or else the signed-in request this code is running inside. */
async function resolveScope(): Promise<Scope | undefined> {
  const explicit = currentScope();
  if (explicit) return explicit;
  try {
    // Imported here because the context lookup itself uses the database.
    const { getTenantContext } = await import('@/lib/tenancy/context');
    const ctx = await runAsSystem(() => getTenantContext());
    if (!ctx) return undefined;
    // Working inside one chosen team narrows what the database shows to that team (owners still see the whole organization).
    const teamIds = ctx.activeTeamId ? [ctx.activeTeamId] : ctx.membership.teams.map((t) => t.teamId);
    return { kind: 'org', organizationId: ctx.organizationId, teamIds, role: ctx.membership.orgRole };
  } catch {
    return undefined; // outside a request (a script, a build): no scope, so nothing is visible
  }
}

export function tenantAware(base: postgres.Sql): postgres.Sql {
  const run = async <T>(work: (tx: postgres.TransactionSql) => Promise<T>): Promise<T> => {
    const s = settingsFor(await resolveScope());
    return base.begin(async (tx) => {
      const [, result] = await Promise.all([tx.unsafe(SET, [s.org, s.teams, s.role]), work(tx)]);
      return result;
    }) as Promise<T>;
  };
  return new Proxy(base, {
    get(target, prop, receiver) {
      if (prop === 'unsafe') {
        return (query: string, params?: never[], options?: never) => {
          const exec = (values: boolean) => run((tx) => (values ? tx.unsafe(query, params, options).values() : tx.unsafe(query, params, options))) as Promise<unknown>;
          // Drizzle either awaits the result or asks for .values() (rows as arrays), so both are supported.
          return {
            values: () => exec(true),
            then: (ok: (v: unknown) => unknown, bad: (e: unknown) => unknown) => exec(false).then(ok, bad),
          };
        };
      }
      if (prop === 'begin') {
        return async (fn: (tx: postgres.TransactionSql) => Promise<unknown>) => {
          const s = settingsFor(await resolveScope());
          return target.begin(async (tx) => {
            await tx.unsafe(SET, [s.org, s.teams, s.role]);
            return fn(tx);
          });
        };
      }
      const v = Reflect.get(target, prop, receiver);
      return typeof v === 'function' ? v.bind(target) : v;
    },
  }) as postgres.Sql;
}
