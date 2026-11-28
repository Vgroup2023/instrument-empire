import { asc, eq } from 'drizzle-orm';
import { getDb } from '@/db/client';
import { organizations } from '@/db/schema';
import { runAsOrganization, runAsSystem } from './scope';

// Scheduled jobs and incoming webhooks have no signed-in person, so with row-level security on they would see nothing.
// Until each integration key is tied to its own organization, they act for the one organization that exists.

/** Runs the work as a background job of the first active organization. A no-op unless row-level security is on. */
export async function inDefaultOrganization<T>(fn: () => Promise<T>): Promise<T> {
  if (process.env.TENANCY_RLS !== 'on') return fn();
  const [org] = await runAsSystem(() => getDb().select({ id: organizations.id }).from(organizations).where(eq(organizations.status, 'active')).orderBy(asc(organizations.createdAt)).limit(1));
  if (!org) return fn();
  return runAsOrganization(org.id, fn);
}

/** Wraps a route handler so it runs as a background job of the default organization. */
export function asJob<A extends unknown[]>(handler: (...args: A) => Promise<Response> | Response): (...args: A) => Promise<Response> {
  return (...args: A) => inDefaultOrganization(async () => handler(...args));
}
