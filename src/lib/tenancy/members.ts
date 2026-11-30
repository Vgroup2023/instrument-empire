import { and, eq, inArray, sql } from 'drizzle-orm';
import { organizationMemberships, teamMemberships, teams } from '@/db/schema';
import { DEPARTMENT_KEYS, type DepartmentKey, type RoleKey } from '@/lib/auth/permissions';
import type { OrgRole, TeamRole } from './permissions';

// Keeps the organization and team memberships in step with the account list while both exist. The account's role and
// departments are still what the sign-in gate reads; this derives the same standing in the new tables, the way the
// migration backfilled it, so every change to a person is reflected in both places in one transaction.

export interface MembershipPlan {
  orgRole: OrgRole;
  status: 'active' | 'suspended';
  /** The departments whose team the person belongs to, and the role they have in each. */
  teams: { department: DepartmentKey; role: TeamRole }[];
}

/** Pure: what a person's organization role, status and team memberships should be, given their account. */
export function membershipPlan(user: { role: RoleKey; departments: readonly string[]; status: string }): MembershipPlan {
  const orgRole: OrgRole = user.role === 'owner' ? 'org_owner' : user.role === 'admin' ? 'it_admin' : 'employee';
  const teamRole: TeamRole = user.role === 'owner' || user.role === 'manager' ? 'team_lead' : user.role === 'viewer' ? 'viewer' : 'editor';
  const departments = user.role === 'owner' || user.role === 'admin' ? [...DEPARTMENT_KEYS] : DEPARTMENT_KEYS.filter((d) => user.departments.includes(d));
  return { orgRole, status: user.status === 'disabled' ? 'suspended' : 'active', teams: departments.map((department) => ({ department, role: teamRole })) };
}

/** What the transaction object needs to be: a drizzle database or transaction. */
type Tx = Pick<ReturnType<typeof import('@/db/client').getDb>, 'select' | 'insert' | 'delete' | 'update'>;

/**
 * Makes the person's memberships in this organization match their account. Never touches another organization.
 * Suspending keeps the membership row (and everything the person created); only its status changes.
 */
export async function syncMembership(tx: Tx, organizationId: string, user: { id: string; role: RoleKey; departments: readonly string[]; status: string }, actorId: string | null = null): Promise<MembershipPlan> {
  const plan = membershipPlan(user);
  const now = new Date();
  await tx
    .insert(organizationMemberships)
    .values({ userId: user.id, organizationId, role: plan.orgRole, status: plan.status, suspendedAt: plan.status === 'suspended' ? now : null, suspendedBy: plan.status === 'suspended' ? actorId : null })
    .onConflictDoUpdate({
      target: [organizationMemberships.userId, organizationMemberships.organizationId],
      set: {
        role: plan.orgRole,
        status: plan.status,
        // Keep the original suspension time and actor while it stays suspended; clear them when reactivated.
        suspendedAt: plan.status === 'suspended' ? sql`coalesce(${organizationMemberships.suspendedAt}, ${now.toISOString()}::timestamptz)` : null,
        suspendedBy: plan.status === 'suspended' ? sql`coalesce(${organizationMemberships.suspendedBy}, ${actorId}::uuid)` : null,
        updatedAt: now,
      },
    });
  const wanted = plan.teams.map((t) => t.department);
  const orgTeams = wanted.length
    ? await tx.select({ id: teams.id, department: teams.departmentKey }).from(teams).where(and(eq(teams.organizationId, organizationId), inArray(teams.departmentKey, wanted)))
    : [];
  const teamIds = orgTeams.map((t) => t.id);
  // Drop memberships in teams the person no longer belongs to (department teams only; teams added later are managed by hand).
  const deptTeamIds = (await tx.select({ id: teams.id }).from(teams).where(and(eq(teams.organizationId, organizationId), sql`${teams.departmentKey} is not null`))).map((t) => t.id);
  const toDrop = deptTeamIds.filter((id) => !teamIds.includes(id));
  if (toDrop.length) await tx.delete(teamMemberships).where(and(eq(teamMemberships.userId, user.id), eq(teamMemberships.organizationId, organizationId), inArray(teamMemberships.teamId, toDrop)));
  for (const t of orgTeams) {
    const role = plan.teams.find((p) => p.department === t.department)!.role;
    await tx
      .insert(teamMemberships)
      .values({ userId: user.id, organizationId, teamId: t.id, role })
      .onConflictDoUpdate({ target: [teamMemberships.userId, teamMemberships.teamId], set: { role, updatedAt: now } });
  }
  return plan;
}

/** Removes a person's memberships in one organization (used when an invitation that was never accepted is cancelled). */
export async function dropMemberships(tx: Tx, organizationId: string, userId: string): Promise<void> {
  await tx.delete(teamMemberships).where(and(eq(teamMemberships.userId, userId), eq(teamMemberships.organizationId, organizationId)));
  await tx.delete(organizationMemberships).where(and(eq(organizationMemberships.userId, userId), eq(organizationMemberships.organizationId, organizationId)));
}

/**
 * Pure: the role and departments the page-level rules (the sign-in gate, the menu, the Team page) understand, taken from a
 * person's standing in the organization they are working in. This is the reverse of membershipPlan. The old rules have one
 * role per person, so a person with different roles in different teams gets the most capable of them here; the finer
 * per-team rules (can() on every guarded route) still apply on top.
 */
export function principalFromMembership(m: { orgRole: OrgRole; teams: readonly { role: TeamRole; module: string | null }[] }): { role: RoleKey; departments: DepartmentKey[] } {
  if (m.orgRole === 'org_owner') return { role: 'owner', departments: [] };
  if (m.orgRole === 'it_admin') return { role: 'admin', departments: [] };
  const departments = DEPARTMENT_KEYS.filter((d) => m.teams.some((t) => t.module === d));
  const roles = m.teams.map((t) => t.role);
  // A billing administrator works with the finance side without being able to change it here.
  if (m.orgRole === 'billing_admin') return { role: 'viewer', departments: departments.includes('finance') ? departments : ['finance', ...departments] };
  const role: RoleKey = roles.includes('team_lead') ? 'manager' : roles.includes('editor') ? 'member' : 'viewer';
  return { role, departments };
}
