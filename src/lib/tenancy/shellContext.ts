import { inArray } from 'drizzle-orm';
import { getDb } from '@/db/client';
import { teams } from '@/db/schema';
import { listOrganizations, type getTenantContext } from './context';
import { runAsSystem } from './scope';

type TenantContext = NonNullable<Awaited<ReturnType<typeof getTenantContext>>>;

/** What the top bar shows about where the person is working: their organizations and teams, and which one is current. */
export async function describeContext(ctx: TenantContext) {
  // Looking up which organizations a person belongs to is done as a lookup: it must see all of theirs, not only the current one.
  const orgs = ctx.user.id ? await runAsSystem(() => listOrganizations(ctx.user.id!)) : [];
  const ids = ctx.membership.teams.map((t) => t.teamId);
  const names = ids.length ? await getDb().select({ id: teams.id, name: teams.name }).from(teams).where(inArray(teams.id, ids)) : [];
  const orgName = orgs.find((o) => o.id === ctx.organizationId)?.name ?? null;
  return {
    organizations: orgs.map((o) => ({ id: o.id, name: o.name, role: o.role })),
    active: { organizationId: ctx.organizationId, organizationName: orgName, teamId: ctx.activeTeamId },
    teams: ctx.membership.teams.map((t) => ({ id: t.teamId, name: names.find((n) => n.id === t.teamId)?.name ?? 'Team', role: t.role })),
  };
}
