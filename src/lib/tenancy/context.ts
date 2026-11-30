import { cache } from 'react';
import { cookies } from 'next/headers';
import { and, asc, eq } from 'drizzle-orm';
import { sql } from 'drizzle-orm';
import { getDb } from '@/db/client';
import { organizationMemberships, organizations, teamMemberships, teams } from '@/db/schema';
import { getAccountUser, type SessionUser } from '@/lib/auth/current';
import { principalFromMembership } from './members';
import { runAsSystem } from './scope';
import { MODULES, type Membership, type ModuleKey, type OrgRole, type TeamRole } from './permissions';

// Who is acting, and in which organization. Always read from the membership tables on each request (never from the
// cookie), so suspending someone or changing a role takes effect on their very next request.

export const ACTIVE_ORG_COOKIE = 'ac_active_org';
export const ACTIVE_TEAM_COOKIE = 'ac_active_team';

export interface TenantContext {
  user: SessionUser;
  organizationId: string;
  membership: Membership;
  /** A team the person chose to work in, or null for all of their teams. Always one of their own teams. */
  activeTeamId: string | null;
}

const isModule = (k: string | null): k is ModuleKey => !!k && (MODULES as readonly string[]).includes(k);

/** Pure: turns rows from the membership tables into the shape the permission rules use. */
export function buildMembership(
  org: { userId: string; organizationId: string; role: string; status: string },
  teamRows: { teamId: string; role: string; departmentKey: string | null }[],
): Membership {
  return {
    userId: org.userId,
    organizationId: org.organizationId,
    orgRole: org.role as OrgRole,
    status: org.status as Membership['status'],
    teams: teamRows.map((t) => ({ teamId: t.teamId, role: t.role as TeamRole, module: isModule(t.departmentKey) ? t.departmentKey : null })),
  };
}

/** The person's standing in one organization, or null if they have none there. Never returns another organization's data. */
export async function loadMembership(userId: string, organizationId: string): Promise<Membership | null> {
  const db = getDb();
  const [org] = await db
    .select({ userId: organizationMemberships.userId, organizationId: organizationMemberships.organizationId, role: organizationMemberships.role, status: organizationMemberships.status, orgStatus: organizations.status })
    .from(organizationMemberships)
    .innerJoin(organizations, eq(organizations.id, organizationMemberships.organizationId))
    .where(and(eq(organizationMemberships.userId, userId), eq(organizationMemberships.organizationId, organizationId)))
    .limit(1);
  if (!org) return null;
  // A suspended organization cannot be entered by anyone, whatever their own status.
  if (org.orgStatus !== 'active') return { ...buildMembership(org, []), status: 'suspended' };
  const rows = await db
    .select({ teamId: teamMemberships.teamId, role: teamMemberships.role, departmentKey: teams.departmentKey })
    .from(teamMemberships)
    .innerJoin(teams, and(eq(teams.id, teamMemberships.teamId), eq(teams.organizationId, teamMemberships.organizationId)))
    .where(and(eq(teamMemberships.userId, userId), eq(teamMemberships.organizationId, organizationId)));
  return buildMembership(org, rows);
}

/** Every organization the person belongs to, oldest first, for the switcher and for choosing a default. */
export async function listOrganizations(userId: string): Promise<{ id: string; name: string; slug: string; role: OrgRole; status: string }[]> {
  const rows = await getDb()
    .select({ id: organizations.id, name: organizations.name, slug: organizations.slug, role: organizationMemberships.role, status: organizationMemberships.status })
    .from(organizationMemberships)
    .innerJoin(organizations, eq(organizations.id, organizationMemberships.organizationId))
    .where(and(eq(organizationMemberships.userId, userId), eq(organizationMemberships.status, 'active'), eq(organizations.status, 'active')))
    .orderBy(asc(organizationMemberships.createdAt));
  return rows.map((r) => ({ ...r, role: r.role as OrgRole }));
}

async function cookieId(name: string): Promise<string | null> {
  try {
    const v = (await cookies()).get(name)?.value;
    return v && /^[0-9a-f-]{36}$/i.test(v) ? v : null;
  } catch {
    return null;
  }
}
const activeOrgFromCookie = () => cookieId(ACTIVE_ORG_COOKIE);

/**
 * The acting person and organization for this request, or null when nobody is signed in or they belong to no active
 * organization. The cookie only says which of their organizations they last chose; it grants nothing, because the
 * membership is looked up again every time.
 */
export const getTenantContext = cache((): Promise<TenantContext | null> => runAsSystem(readTenantContext));

async function readTenantContext(): Promise<TenantContext | null> {
  const user = await getAccountUser();
  if (!user) return null;
  const db = getDb();
  if (!user.id) {
    // The shared passphrase (only before accounts exist) acts as the owner of the one organization.
    const [org] = await db.select({ id: organizations.id }).from(organizations).where(eq(organizations.status, 'active')).orderBy(asc(organizations.createdAt)).limit(1);
    if (!org) return null;
    return { user, organizationId: org.id, membership: { userId: 'legacy', organizationId: org.id, orgRole: 'org_owner', status: 'active', teams: [] }, activeTeamId: null };
  }
  const mine = await listOrganizations(user.id);
  const wanted = await activeOrgFromCookie();
  const chosen = (wanted && mine.find((o) => o.id === wanted)) || mine[0];
  if (!chosen) return null;
  const membership = await loadMembership(user.id, chosen.id);
  if (!membership || membership.status !== 'active') return null;
  // The chosen team only counts if it is one of the person's own teams in this organization.
  const wantedTeam = await cookieId(ACTIVE_TEAM_COOKIE);
  const activeTeamId = wantedTeam && membership.teams.some((t) => t.teamId === wantedTeam) ? wantedTeam : null;
  // What the page-level rules see is the person's standing in THIS organization, not the role stored on the account.
  return { user: { ...user, ...principalFromMembership(membership) }, organizationId: chosen.id, membership, activeTeamId };
}

/**
 * Runs work as one organization: inside a transaction that tells the database who is asking, so row-level security (when
 * it is switched on) can refuse anything outside that organization and those teams. The settings last only for this
 * transaction, so they can never leak to another request that reuses the pooled connection.
 */
export async function withTenant<T>(ctx: Pick<TenantContext, 'organizationId' | 'membership'>, fn: (tx: ReturnType<typeof getDb>) => Promise<T>): Promise<T> {
  const teamIds = ctx.membership.teams.map((t) => t.teamId).join(',');
  return getDb().transaction(async (tx) => {
    await tx.execute(sql`select set_config('app.org_id', ${ctx.organizationId}, true), set_config('app.team_ids', ${teamIds}, true), set_config('app.org_role', ${ctx.membership.orgRole}, true)`);
    return fn(tx as unknown as ReturnType<typeof getDb>);
  });
}
