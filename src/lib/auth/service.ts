import { and, asc, eq, gt, isNull, sql } from 'drizzle-orm';
import { getDb } from '@/db/client';
import { appUserTokens, appUsers, organizationMemberships, organizations, teamMemberships, teams, teamTasks } from '@/db/schema';
import { audit } from '@/lib/tenancy/audit';
import { dropMemberships, principalFromMembership, syncMembership } from '@/lib/tenancy/members';
import { wouldLeaveNoOwner, type OrgRole, type TeamRole } from '@/lib/tenancy/permissions';
import {
  ConflictError, NotFoundError, ValidationError, asRecord, oneOf, text, uuid,
} from '@/lib/validation';
import { hashPassword, hashToken, newToken, passwordProblem, verifyPassword } from './password';
import {
  DEPARTMENT_KEYS, ROLE_KEYS, canManageUser, type DepartmentKey, type Principal, type RoleKey,
} from './permissions';

export interface AppUser {
  id: string;
  email: string;
  name: string;
  role: RoleKey;
  departments: DepartmentKey[];
  status: 'invited' | 'active' | 'disabled';
  sessionVersion: number;
  lastLoginAt: string | null;
  createdAt: string;
}

type Row = typeof appUsers.$inferSelect;
const toUser = (r: Row): AppUser => ({
  id: r.id, email: r.email, name: r.name, role: r.role as RoleKey,
  departments: (r.departments ?? []).filter((d): d is DepartmentKey => (DEPARTMENT_KEYS as string[]).includes(d)),
  status: r.status as AppUser['status'], sessionVersion: r.sessionVersion, lastLoginAt: r.lastLoginAt ? r.lastLoginAt.toISOString() : null,
  createdAt: r.createdAt.toISOString(),
});

/** Who is making a change, in which organization, from where. Used to keep the memberships and the audit trail in step. */
export interface ChangeContext {
  organizationId: string;
  actorId: string | null;
  ip: string | null;
}

type Conn = Pick<ReturnType<typeof getDb>, 'select'>;
type Membership = { userId: string; role: string; status: string };

/** The role, departments and status of a person as they stand in one organization (their membership there), on top of the account itself. */
function overlay(base: AppUser, m: Membership | undefined, teamRows: { role: string; department: string | null }[]): AppUser {
  if (!m) return base;
  const p = principalFromMembership({ orgRole: m.role as OrgRole, teams: teamRows.map((t) => ({ role: t.role as TeamRole, module: t.department })) });
  const status = base.status === 'invited' ? 'invited' : base.status === 'disabled' || m.status !== 'active' ? 'disabled' : 'active';
  return { ...base, role: p.role, departments: p.departments, status };
}

async function orgView(conn: Conn, row: Row, organizationId: string | undefined): Promise<AppUser> {
  const base = toUser(row);
  if (!organizationId) return base;
  const [m] = await conn.select({ userId: organizationMemberships.userId, role: organizationMemberships.role, status: organizationMemberships.status }).from(organizationMemberships).where(and(eq(organizationMemberships.userId, row.id), eq(organizationMemberships.organizationId, organizationId)));
  const tr = m
    ? await conn.select({ role: teamMemberships.role, department: teams.departmentKey }).from(teamMemberships).innerJoin(teams, eq(teams.id, teamMemberships.teamId)).where(and(eq(teamMemberships.userId, row.id), eq(teamMemberships.organizationId, organizationId)))
    : [];
  return overlay(base, m, tr);
}

export const INVITE_DAYS = 7;
const RESET_HOURS = 24;
/** After a link is made for someone, another one for them is not made for this long (stops inbox flooding and link churn). */
export const RESET_THROTTLE_MS = 2 * 60_000;

export async function countUsers(): Promise<number> {
  const [r] = await getDb().select({ n: sql<number>`count(*)::int` }).from(appUsers);
  return r.n;
}

/** Everyone with an account, or (given an organization) everyone who belongs to that organization. */
export async function listUsers(organizationId?: string): Promise<AppUser[]> {
  const db = getDb();
  if (!organizationId) return (await db.select().from(appUsers).orderBy(asc(appUsers.name))).map(toUser);
  const rows = await db
    .select({ u: appUsers, m: { userId: organizationMemberships.userId, role: organizationMemberships.role, status: organizationMemberships.status } })
    .from(appUsers)
    .innerJoin(organizationMemberships, and(eq(organizationMemberships.userId, appUsers.id), eq(organizationMemberships.organizationId, organizationId), sql`${organizationMemberships.status} <> 'removed'`))
    .orderBy(asc(appUsers.name));
  const tm = await db.select({ userId: teamMemberships.userId, role: teamMemberships.role, department: teams.departmentKey }).from(teamMemberships).innerJoin(teams, eq(teams.id, teamMemberships.teamId)).where(eq(teamMemberships.organizationId, organizationId));
  // Shown the way each person stands in this organization, which can differ from how they stand in another.
  return rows.map((r) => overlay(toUser(r.u), r.m, tm.filter((t) => t.userId === r.u.id)));
}

export async function getUser(id: string): Promise<AppUser | null> {
  const [r] = await getDb().select().from(appUsers).where(eq(appUsers.id, id));
  return r ? toUser(r) : null;
}

function emailOf(v: unknown): string {
  const e = text(v, 'Email', { max: 200 }).toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e)) throw new ValidationError('Enter a valid email address.');
  return e;
}

function departmentsOf(v: unknown, role: RoleKey): DepartmentKey[] {
  if (role === 'owner' || role === 'admin') return [];
  if (!Array.isArray(v)) throw new ValidationError('Choose at least one department.');
  const out = [...new Set(v.map(String))];
  if (!out.every((d) => (DEPARTMENT_KEYS as string[]).includes(d))) throw new ValidationError('That department does not exist.');
  if (out.length === 0) throw new ValidationError('Choose at least one department.');
  return out as DepartmentKey[];
}

async function activeOwners(): Promise<number> {
  const [r] = await getDb().select({ n: sql<number>`count(*)::int` }).from(appUsers).where(and(eq(appUsers.role, 'owner'), eq(appUsers.status, 'active')));
  return r.n;
}

/** The very first account, made while nobody has one yet. It is the owner. */
export async function createFirstOwner(input: unknown): Promise<AppUser> {
  const raw = asRecord(input, 'The account');
  const email = emailOf(raw.email);
  const name = text(raw.name, 'Name', { max: 120 });
  const problem = passwordProblem(raw.password, email);
  if (problem) throw new ValidationError(problem);
  const hash = await hashPassword(raw.password as string);
  return getDb().transaction(async (tx) => {
    // Two people finishing setup at once: only the first gets in.
    await tx.execute(sql`select pg_advisory_xact_lock(7440011)`);
    const [n] = await tx.select({ n: sql<number>`count(*)::int` }).from(appUsers);
    if (n.n > 0) throw new ConflictError('Accounts already exist. Sign in with your own account.');
    const [row] = await tx.insert(appUsers).values({ email, name, passwordHash: hash, role: 'owner', departments: [], status: 'active', lastLoginAt: new Date() }).returning();
    // The first owner owns the one organization.
    const [org] = await tx.select({ id: organizations.id }).from(organizations).orderBy(asc(organizations.createdAt)).limit(1);
    if (org) await syncMembership(tx, org.id, toUser(row), row.id);
    return toUser(row);
  });
}

export interface LinkResult {
  user: AppUser;
  /** The one-time token for the link. Shown once; only its hash is kept. */
  token: string;
  kind: 'invite' | 'reset';
  expiresAt: string;
}

/** The person already had an account (in another organization) and was added to this one: there is no link to send. */
export interface AddedResult {
  user: AppUser;
  kind: 'added';
}

async function issueToken(userId: string, kind: 'invite' | 'reset', conn?: Pick<ReturnType<typeof getDb>, 'delete' | 'insert'>): Promise<{ token: string; expiresAt: Date }> {
  const { token, hash } = newToken();
  const expiresAt = new Date(Date.now() + (kind === 'invite' ? INVITE_DAYS * 86_400_000 : RESET_HOURS * 3_600_000));
  const db = conn ?? getDb();
  // One live link per person: a new one replaces any older unused one.
  await db.delete(appUserTokens).where(and(eq(appUserTokens.userId, userId), isNull(appUserTokens.usedAt)));
  await db.insert(appUserTokens).values({ userId, tokenHash: hash, kind, expiresAt });
  return { token, expiresAt };
}

/** Adds a person and makes their invitation link. With a context, the organization membership and the audit record are saved in the same transaction. */
export async function inviteUser(actor: Principal & { name: string }, input: unknown): Promise<LinkResult>;
export async function inviteUser(actor: Principal & { name: string }, input: unknown, ctx?: ChangeContext): Promise<LinkResult | AddedResult>;
export async function inviteUser(actor: Principal & { name: string }, input: unknown, ctx?: ChangeContext): Promise<LinkResult | AddedResult> {
  const raw = asRecord(input, 'The invitation');
  const email = emailOf(raw.email);
  const name = text(raw.name, 'Name', { max: 120 });
  const role = oneOf(raw.role, 'Role', ROLE_KEYS);
  const departments = departmentsOf(raw.departments, role);
  if (!canManageUser(actor, null, { role, departments })) throw new ConflictError('You can not add someone with that role or in those departments.');
  return getDb().transaction(async (tx) => {
    const [clash] = await tx.select().from(appUsers).where(sql`lower(${appUsers.email}) = ${email}`);
    if (clash) {
      // Without an organization this is the old rule: one email, one account. With one, a person who already has an account
      // elsewhere can be added to THIS organization with the role and departments chosen here, without a new account.
      if (!ctx) throw new ConflictError('Someone with that email already has an account.');
      const [already] = await tx.select({ s: organizationMemberships.status }).from(organizationMemberships).where(and(eq(organizationMemberships.userId, clash.id), eq(organizationMemberships.organizationId, ctx.organizationId)));
      if (already && already.s !== 'removed') throw new ConflictError('Someone with that email already has an account.');
      const wasRemoved = already?.s === 'removed';
      if (clash.status === 'disabled' && !wasRemoved) throw new ConflictError('That account is turned off. Turn it back on first.');
      // Someone removed earlier had their account turned off with the removal (when this was their only organization). Adding
      // them back turns it on again; they keep their password and every record that carries their name.
      if (wasRemoved && clash.status === 'disabled') await tx.update(appUsers).set({ status: 'active', role, departments, updatedAt: new Date(), sessionVersion: clash.sessionVersion + 1 }).where(eq(appUsers.id, clash.id));
      await syncMembership(tx, ctx.organizationId, { id: clash.id, role, departments, status: 'active' }, ctx.actorId);
      await audit(tx, { organizationId: ctx.organizationId, actorId: ctx.actorId, action: 'member.added', targetType: 'user', targetId: clash.id, ipAddress: ctx.ip, metadata: { email, role, departments, existingAccount: true } });
      return { user: await orgView(tx, clash, ctx.organizationId), kind: 'added' as const };
    }
    const [row] = await tx.insert(appUsers).values({ email, name, role, departments, status: 'invited', invitedBy: actor.name }).returning();
    if (ctx) {
      await syncMembership(tx, ctx.organizationId, toUser(row), ctx.actorId);
      await audit(tx, { organizationId: ctx.organizationId, actorId: ctx.actorId, action: 'member.invited', targetType: 'user', targetId: row.id, ipAddress: ctx.ip, metadata: { email, role, departments } });
    }
    const { token, expiresAt } = await issueToken(row.id, 'invite', tx);
    return { user: toUser(row), token, kind: 'invite' as const, expiresAt: expiresAt.toISOString() };
  });
}

/**
 * Changes someone's name, role, departments or whether they can sign in. With a context, the membership change and the audit
 * record are saved in the same transaction. Turning an account off (suspending it) keeps everything the person created,
 * signs them out, cancels any unused sign-in link, and can hand their open tasks to someone else (reassignTo).
 */
export async function updateUser(actor: Principal & { id?: string | null }, id: string, input: unknown, ctx?: ChangeContext): Promise<AppUser> {
  uuid(id, 'Person');
  const raw = asRecord(input, 'The change');
  return getDb().transaction(async (tx) => {
    const [before] = await tx.select().from(appUsers).where(eq(appUsers.id, id));
    if (!before) throw new NotFoundError('That person was not found.');
    // With an organization, "current" is how the person stands in THAT organization (their membership), not the role stored on the account.
    const cur = await orgView(tx, before, ctx?.organizationId);
    const role = raw.role === undefined ? cur.role : oneOf(raw.role, 'Role', ROLE_KEYS);
    const departments = raw.departments === undefined && (role === cur.role) ? cur.departments : departmentsOf(raw.departments ?? cur.departments, role);
    const status = raw.status === undefined ? cur.status : oneOf(raw.status, 'Status', ['active', 'disabled'] as const);
    const name = raw.name === undefined ? cur.name : text(raw.name, 'Name', { max: 120 });
    const touchesAccess = role !== cur.role || status !== cur.status || departments.join() !== cur.departments.join();
    if (touchesAccess && !canManageUser(actor, { role: cur.role, departments: cur.departments, isSelf: actor.id === id }, { role, departments })) {
      throw new ConflictError(actor.id === id ? 'You can not change your own role or access.' : 'You can not change that person.');
    }
    if (cur.role === 'owner' && (role !== 'owner' || status === 'disabled')) {
      // The owners of this organization (or, without an organization, of the whole account list).
      const owners = ctx
        ? (await tx.select({ id: organizationMemberships.userId }).from(organizationMemberships).where(and(eq(organizationMemberships.organizationId, ctx.organizationId), eq(organizationMemberships.role, 'org_owner'), eq(organizationMemberships.status, 'active')))).map((o) => o.id)
        : (await tx.select({ id: appUsers.id }).from(appUsers).where(and(eq(appUsers.role, 'owner'), eq(appUsers.status, 'active')))).map((o) => o.id);
      if (wouldLeaveNoOwner(owners.map((o) => ({ userId: o, orgRole: 'org_owner' as const, status: 'active' as const })), { userId: id, status: 'suspended' })) throw new ConflictError('There must always be at least one active owner.');
    }
    if (status === 'active' && !before.passwordHash) throw new ConflictError('They have not accepted their invitation yet.');
    // Does the person belong to any other organization? Then their account-wide settings (the role kept on the account, and
    // whether the account can sign in at all) are not changed by what happens in this one.
    const elsewhere = ctx ? (await tx.select({ o: organizationMemberships.organizationId }).from(organizationMemberships).where(and(eq(organizationMemberships.userId, id), sql`${organizationMemberships.organizationId} <> ${ctx.organizationId}`, eq(organizationMemberships.status, 'active')))).length > 0 : false;
    const patch: Partial<typeof appUsers.$inferInsert> = elsewhere ? { name, updatedAt: new Date() } : { name, role, departments, updatedAt: new Date() };
    const accessChanged = role !== cur.role || departments.join() !== cur.departments.join();
    if (status !== cur.status && !elsewhere) {
      patch.status = status;
      // Disabling or changing access signs them out everywhere (within about half a minute).
      patch.sessionVersion = before.sessionVersion + 1;
    } else if (accessChanged && !elsewhere) {
      patch.sessionVersion = before.sessionVersion + 1;
    }
    const [row] = await tx.update(appUsers).set(patch).where(eq(appUsers.id, id)).returning();

    const suspending = status === 'disabled' && cur.status !== 'disabled';
    const reactivating = status === 'active' && cur.status === 'disabled';
    let reassigned = 0;
    if (suspending) {
      // A link sent to someone who has been suspended must not still work.
      await tx.delete(appUserTokens).where(and(eq(appUserTokens.userId, id), isNull(appUserTokens.usedAt)));
      if (raw.reassignTo !== undefined && raw.reassignTo !== null && raw.reassignTo !== '') {
        const to = uuid(raw.reassignTo, 'Person to hand the work to');
        if (to === id) throw new ValidationError('Choose someone else to hand the work to.');
        const [target] = await tx.select({ id: appUsers.id, status: appUsers.status }).from(appUsers).where(eq(appUsers.id, to));
        if (!target || target.status !== 'active') throw new ValidationError('The person you chose to take over the work must have an active account.');
        // Only open items move; finished work and everything the person created stays exactly as it was, under their name.
        const moved = await tx.update(teamTasks).set({ toUserId: to }).where(and(eq(teamTasks.toUserId, id), eq(teamTasks.status, 'open'))).returning({ id: teamTasks.id });
        reassigned = moved.length;
      }
    }
    if (ctx) {
      await syncMembership(tx, ctx.organizationId, { id, role, departments, status }, ctx.actorId);
      const base = { organizationId: ctx.organizationId, actorId: ctx.actorId, targetType: 'user', targetId: id, ipAddress: ctx.ip };
      if (suspending) await audit(tx, { ...base, action: 'member.suspended', metadata: { email: cur.email, reason: typeof raw.reason === 'string' ? raw.reason.slice(0, 300) : undefined, tasksReassigned: reassigned, reassignedTo: raw.reassignTo || undefined } });
      else if (reactivating) await audit(tx, { ...base, action: 'member.reactivated', metadata: { email: cur.email } });
      if (accessChanged) await audit(tx, { ...base, action: 'member.role_changed', metadata: { email: cur.email, from: { role: cur.role, departments: cur.departments }, to: { role, departments } } });
      if (name !== cur.name) await audit(tx, { ...base, action: 'member.renamed', metadata: { from: cur.name, to: name } });
    }
    return orgView(tx, row, ctx?.organizationId);
  });
}

/**
 * Removes a person from this organization for good: they can no longer sign in to it or appear in its lists, their open
 * tasks can be handed to someone else, and everything they created stays exactly as it was, under their name (the
 * history of the books must never change). If this was their only organization their account is turned off too, so
 * they cannot sign in at all; if they belong to others, those are untouched. Adding the same email again brings them back.
 * Nobody can remove themselves, and the last active owner can never be removed.
 */
export async function removeMember(actor: Principal & { id?: string | null }, id: string, input: unknown, ctx: ChangeContext): Promise<{ tasksReassigned: number }> {
  uuid(id, 'Person');
  const raw = asRecord(input ?? {}, 'The removal');
  return getDb().transaction(async (tx) => {
    const [row] = await tx.select().from(appUsers).where(eq(appUsers.id, id));
    if (!row) throw new NotFoundError('That person was not found.');
    const [m] = await tx.select({ s: organizationMemberships.status }).from(organizationMemberships).where(and(eq(organizationMemberships.userId, id), eq(organizationMemberships.organizationId, ctx.organizationId)));
    if (!m || m.s === 'removed') throw new NotFoundError('That person is not in this organization.');
    const cur = await orgView(tx, row, ctx.organizationId);
    if (cur.status === 'invited') throw new ConflictError('That invitation has not been accepted. Cancel the invitation instead.');
    if (actor.id === id) throw new ConflictError('You can not remove yourself.');
    if (!canManageUser(actor, { role: cur.role, departments: cur.departments, isSelf: false }, { role: cur.role, departments: cur.departments })) throw new ConflictError('You can not remove that person.');
    if (cur.role === 'owner') {
      const owners = (await tx.select({ id: organizationMemberships.userId }).from(organizationMemberships).where(and(eq(organizationMemberships.organizationId, ctx.organizationId), eq(organizationMemberships.role, 'org_owner'), eq(organizationMemberships.status, 'active')))).map((o) => o.id);
      if (wouldLeaveNoOwner(owners.map((o) => ({ userId: o, orgRole: 'org_owner' as const, status: 'active' as const })), { userId: id, status: 'removed' })) throw new ConflictError('There must always be at least one active owner.');
    }
    let reassigned = 0;
    if (raw.reassignTo !== undefined && raw.reassignTo !== null && raw.reassignTo !== '') {
      const to = uuid(raw.reassignTo, 'Person to hand the work to');
      if (to === id) throw new ValidationError('Choose someone else to hand the work to.');
      const [target] = await tx.select({ s: appUsers.status }).from(appUsers).innerJoin(organizationMemberships, and(eq(organizationMemberships.userId, appUsers.id), eq(organizationMemberships.organizationId, ctx.organizationId), eq(organizationMemberships.status, 'active'))).where(eq(appUsers.id, to));
      if (!target || target.s !== 'active') throw new ValidationError('The person you chose to take over the work must be an active member of this organization.');
      reassigned = (await tx.update(teamTasks).set({ toUserId: to }).where(and(eq(teamTasks.toUserId, id), eq(teamTasks.status, 'open'))).returning({ id: teamTasks.id })).length;
    }
    // Out of this organization: no teams, membership marked removed (kept as a record, never deleted).
    await tx.delete(teamMemberships).where(and(eq(teamMemberships.userId, id), eq(teamMemberships.organizationId, ctx.organizationId)));
    await tx.update(organizationMemberships).set({ status: 'removed', updatedAt: new Date() }).where(and(eq(organizationMemberships.userId, id), eq(organizationMemberships.organizationId, ctx.organizationId)));
    await tx.delete(appUserTokens).where(and(eq(appUserTokens.userId, id), isNull(appUserTokens.usedAt)));
    const [elsewhere] = await tx.select({ n: sql<number>`count(*)::int` }).from(organizationMemberships).where(and(eq(organizationMemberships.userId, id), sql`${organizationMemberships.organizationId} <> ${ctx.organizationId}`, eq(organizationMemberships.status, 'active')));
    // Signed out everywhere within about half a minute; and, with no other organization, unable to sign in at all.
    await tx.update(appUsers).set({ ...(elsewhere!.n === 0 ? { status: 'disabled' as const } : {}), sessionVersion: row.sessionVersion + 1, updatedAt: new Date() }).where(eq(appUsers.id, id));
    await audit(tx, { organizationId: ctx.organizationId, actorId: ctx.actorId, action: 'member.removed', targetType: 'user', targetId: id, ipAddress: ctx.ip, metadata: { email: cur.email, name: cur.name, role: cur.role, departments: cur.departments, tasksReassigned: reassigned, reassignedTo: raw.reassignTo || undefined } });
    return { tasksReassigned: reassigned };
  });
}

/** Cancels an invitation that was never accepted. */
export async function removeInvitation(actor: Principal & { id?: string | null }, id: string, ctx?: ChangeContext): Promise<void> {
  uuid(id, 'Person');
  await getDb().transaction(async (tx) => {
    const [row] = await tx.select().from(appUsers).where(eq(appUsers.id, id));
    if (!row) throw new NotFoundError('That person was not found.');
    if (row.status !== 'invited') throw new ConflictError('Only an invitation that has not been accepted can be removed. Disable the account instead.');
    const cur = toUser(row);
    if (!canManageUser(actor, { role: cur.role, departments: cur.departments, isSelf: actor.id === id }, { role: cur.role, departments: cur.departments })) throw new ConflictError('You can not remove that invitation.');
    if (ctx) {
      await dropMemberships(tx, ctx.organizationId, id);
      await audit(tx, { organizationId: ctx.organizationId, actorId: ctx.actorId, action: 'invite.cancelled', targetType: 'user', targetId: id, ipAddress: ctx.ip, metadata: { email: cur.email } });
    }
    await tx.delete(appUsers).where(eq(appUsers.id, id));
  });
}

/** A fresh link for someone to set a new password, or to accept an invitation that expired. */
export async function issueLink(actor: Principal & { id?: string | null }, id: string): Promise<LinkResult> {
  uuid(id, 'Person');
  const db = getDb();
  const [row] = await db.select().from(appUsers).where(eq(appUsers.id, id));
  if (!row) throw new NotFoundError('That person was not found.');
  const cur = toUser(row);
  if (cur.status === 'disabled') throw new ConflictError('Turn the account back on first.');
  if (!canManageUser(actor, { role: cur.role, departments: cur.departments, isSelf: false }, { role: cur.role, departments: cur.departments })) throw new ConflictError('You can not do that for this person.');
  const kind = cur.status === 'invited' ? 'invite' : 'reset';
  const { token, expiresAt } = await issueToken(id, kind);
  return { user: cur, token, kind, expiresAt: expiresAt.toISOString() };
}

/**
 * "Forgot my password", started by the person themselves from the sign-in page. Finds the account by email and makes a
 * one-time link for it: a reset link for a normal account, or a fresh invitation link for someone who never finished
 * setting up. Returns null when there is nothing to send: no such account, a disabled one, or a link that was already
 * made in the last two minutes. The caller must answer the same way in every case, so the page never reveals which
 * emails have an account. A badly formed email is the one thing that is reported (a 400), since it can not be an account.
 */
export async function startPasswordReset(emailRaw: unknown): Promise<{ user: AppUser; token: string; kind: 'invite' | 'reset'; expiresAt: string } | null> {
  const email = emailOf(emailRaw);
  const db = getDb();
  const [row] = await db.select().from(appUsers).where(sql`lower(${appUsers.email}) = ${email}`);
  if (!row || row.status === 'disabled') return null;
  const [recent] = await db
    .select({ id: appUserTokens.id })
    .from(appUserTokens)
    .where(and(eq(appUserTokens.userId, row.id), isNull(appUserTokens.usedAt), gt(appUserTokens.createdAt, new Date(Date.now() - RESET_THROTTLE_MS))));
  if (recent) return null;
  const kind = row.status === 'invited' ? 'invite' : 'reset';
  const { token, expiresAt } = await issueToken(row.id, kind);
  return { user: toUser(row), token, kind, expiresAt: expiresAt.toISOString() };
}

/** What a link is for, without using it up. Null if it is wrong, used or expired. */
export async function peekToken(token: string): Promise<{ email: string; name: string; kind: 'invite' | 'reset' } | null> {
  if (typeof token !== 'string' || token.length < 20 || token.length > 200) return null;
  const [r] = await getDb()
    .select({ email: appUsers.email, name: appUsers.name, kind: appUserTokens.kind, status: appUsers.status })
    .from(appUserTokens)
    .innerJoin(appUsers, eq(appUsers.id, appUserTokens.userId))
    .where(and(eq(appUserTokens.tokenHash, hashToken(token)), isNull(appUserTokens.usedAt), gt(appUserTokens.expiresAt, new Date())));
  if (!r || r.status === 'disabled') return null;
  return { email: r.email, name: r.name, kind: r.kind as 'invite' | 'reset' };
}

/** Uses a link: sets the password and activates the account. Returns the signed-in person. */
export async function acceptToken(token: string, password: unknown): Promise<AppUser> {
  if (typeof token !== 'string' || token.length < 20 || token.length > 200) throw new ValidationError('This link is not valid.');
  const hash = hashToken(token);
  const db = getDb();
  const [found] = await db
    .select({ tokenId: appUserTokens.id, user: appUsers })
    .from(appUserTokens)
    .innerJoin(appUsers, eq(appUsers.id, appUserTokens.userId))
    .where(and(eq(appUserTokens.tokenHash, hash), isNull(appUserTokens.usedAt), gt(appUserTokens.expiresAt, new Date())));
  if (!found || found.user.status === 'disabled') throw new ValidationError('This link has expired or was already used. Ask for a new one.');
  const problem = passwordProblem(password, found.user.email);
  if (problem) throw new ValidationError(problem);
  const pw = await hashPassword(password as string);
  return db.transaction(async (tx) => {
    // Claim the link first so two clicks at once can not both use it.
    const [claimed] = await tx.update(appUserTokens).set({ usedAt: new Date() }).where(and(eq(appUserTokens.id, found.tokenId), isNull(appUserTokens.usedAt))).returning({ id: appUserTokens.id });
    if (!claimed) throw new ValidationError('This link was already used.');
    const [row] = await tx
      .update(appUsers)
      .set({ passwordHash: pw, status: 'active', sessionVersion: found.user.sessionVersion + 1, lastLoginAt: new Date(), updatedAt: new Date() })
      .where(eq(appUsers.id, found.user.id))
      .returning();
    return toUser(row);
  });
}

/** Checks an email and password. Returns the person, or null (the same for a wrong email, a wrong password and a disabled account). */
export async function authenticate(emailRaw: unknown, password: unknown): Promise<AppUser | null> {
  if (typeof emailRaw !== 'string' || typeof password !== 'string' || password.length > 200) return null;
  const email = emailRaw.trim().toLowerCase();
  const [row] = await getDb().select().from(appUsers).where(sql`lower(${appUsers.email}) = ${email}`);
  const ok = await verifyPassword(password, row?.passwordHash);
  if (!row || !ok || row.status !== 'active') return null;
  const [fresh] = await getDb().update(appUsers).set({ lastLoginAt: new Date() }).where(eq(appUsers.id, row.id)).returning();
  return toUser(fresh);
}

export async function changeOwnPassword(userId: string, current: unknown, next: unknown): Promise<AppUser> {
  const db = getDb();
  const [row] = await db.select().from(appUsers).where(eq(appUsers.id, userId));
  if (!row || row.status !== 'active') throw new NotFoundError('Account not found.');
  if (typeof current !== 'string' || !(await verifyPassword(current, row.passwordHash))) throw new ValidationError('Your current password is not right.');
  const problem = passwordProblem(next, row.email);
  if (problem) throw new ValidationError(problem);
  const [updated] = await db.update(appUsers).set({ passwordHash: await hashPassword(next as string), sessionVersion: row.sessionVersion + 1, updatedAt: new Date() }).where(eq(appUsers.id, userId)).returning();
  return toUser(updated);
}


/**
 * Signs in someone the single-sign-on provider has verified. The person must already have an account here: an invited
 * person is activated on first use (the provider has proved their email), an active one just signs in, a disabled one or
 * a stranger gets nothing. No account is ever created from outside.
 */
export async function signInWithSso(emailRaw: string): Promise<AppUser | null> {
  const email = emailRaw.trim().toLowerCase();
  const db = getDb();
  const [row] = await db.select().from(appUsers).where(sql`lower(${appUsers.email}) = ${email}`);
  if (!row || row.status === 'disabled') return null;
  if (row.status === 'invited') {
    return db.transaction(async (tx) => {
      const [u] = await tx.update(appUsers).set({ status: 'active', sessionVersion: row.sessionVersion + 1, lastLoginAt: new Date(), updatedAt: new Date() }).where(eq(appUsers.id, row.id)).returning();
      // The invitation link is spent: signing in this way accepted it.
      await tx.update(appUserTokens).set({ usedAt: new Date() }).where(and(eq(appUserTokens.userId, row.id), isNull(appUserTokens.usedAt)));
      return toUser(u);
    });
  }
  const [u] = await db.update(appUsers).set({ lastLoginAt: new Date() }).where(eq(appUsers.id, row.id)).returning();
  return toUser(u);
}
