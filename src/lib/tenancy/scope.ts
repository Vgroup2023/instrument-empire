import { AsyncLocalStorage } from 'node:async_hooks';

// Who a database call is being made for. Row-level security reads this (see src/db/tenantClient.ts), so every statement
// carries its organization and teams without any route having to pass them down.
//
//   org     an organization and the teams the caller belongs to (from a signed-in request, or set by a job)
//   system  looking people and organizations up before anyone's context exists (sign-in, membership checks)
//
// With neither, a statement carries no organization and row-level security returns nothing: forgetting to set a scope
// fails closed instead of leaking.

export interface OrgScope {
  kind: 'org';
  organizationId: string;
  teamIds: string[];
  /** The organization role, or 'system' for a background job that works across the organization's teams. */
  role: string;
}
export type Scope = OrgScope | { kind: 'system' };

// Next can load this module more than once (pages and routes are bundled apart), so the storage lives on globalThis:
// every copy must read and write the same one, or a scope set by a route would not be seen by the database layer.
const g = globalThis as typeof globalThis & { __tenantScope?: AsyncLocalStorage<Scope> };
const als = (g.__tenantScope ??= new AsyncLocalStorage<Scope>());

export const currentScope = (): Scope | undefined => als.getStore();
// fn is wrapped in an async function so that a query builder (which only runs when awaited) is awaited inside the scope.
export const runWithScope = <T>(scope: Scope, fn: () => PromiseLike<T> | T): Promise<T> => als.run(scope, async () => fn());

/** For code that looks up who someone is before there is any organization to scope to. */
export const runAsSystem = <T>(fn: () => PromiseLike<T> | T): Promise<T> => als.run({ kind: 'system' }, async () => fn());

/** For background work (scheduled jobs, incoming webhooks) that acts for one whole organization. */
export const runAsOrganization = <T>(organizationId: string, fn: () => PromiseLike<T> | T): Promise<T> =>
  als.run({ kind: 'org', organizationId, teamIds: [], role: 'system' }, async () => fn());

/** The settings Postgres is given for one statement. Empty strings mean "nobody", and policies treat them as no match. */
export function settingsFor(scope: Scope | undefined): { org: string; teams: string; role: string } {
  if (!scope) return { org: '', teams: '', role: '' };
  if (scope.kind === 'system') return { org: '', teams: '', role: 'lookup' };
  return { org: scope.organizationId, teams: scope.teamIds.join(','), role: scope.role };
}
