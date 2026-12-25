import assert from 'node:assert/strict';
import { accessMatrix, levelFor, AREAS } from '../../src/lib/auth/accessMatrix';
import { ROLES } from '../../src/lib/auth/permissions';

// The access table on the Admin console is computed from the app's real rules. These are the answers it must give.
const level = (role: Parameters<typeof levelFor>[0], name: string) => levelFor(role, AREAS.find((a) => a.name.startsWith(name))!);
for (const area of AREAS) {
  assert.equal(levelFor('owner', area), 'change', `an owner can change everything: ${area.name}`);
  assert.equal(levelFor('admin', area), 'change', `an admin can change everything: ${area.name}`);
}
for (const dept of ['Finance', 'Sales', 'Operations', 'People']) {
  assert.equal(level('manager', dept), 'change', `a manager works in ${dept}`);
  assert.equal(level('member', dept), 'change', `an editor works in ${dept}`);
  assert.equal(level('viewer', dept), 'view', `a viewer only looks in ${dept}`);
}
assert.equal(level('manager', 'Team & access'), 'change', 'a manager manages their people');
assert.equal(level('member', 'Team & access'), 'none', 'an editor does not');
assert.equal(level('viewer', 'Team & access'), 'none');
for (const role of ['manager', 'member', 'viewer'] as const) assert.equal(level(role, 'Settings'), 'none', `${role} cannot open settings, API keys or the audit trail`);
assert.equal(accessMatrix().length, AREAS.length);
assert.deepEqual(ROLES.map((r) => r.name), ['Owner (super user)', 'Admin', 'Manager', 'Editor', 'Viewer']);

async function withDb() {
  if (!process.env.DATABASE_URL) { console.log('admin: ok (rules only; set DATABASE_URL for the database checks)'); return; }
  const { getDb } = await import('../../src/db/client');
  const { appUserTokens, appUsers, auditLogs, organizationMemberships, organizations, teamMemberships, teamTasks } = await import('../../src/db/schema');
  const { and, asc, eq, inArray, like } = await import('drizzle-orm');
  const svc = await import('../../src/lib/auth/service');
  const db = getDb();
  const [org] = await db.select({ id: organizations.id }).from(organizations).orderBy(asc(organizations.createdAt)).limit(1);
  const ctx = { organizationId: org!.id, actorId: null, ip: null };
  const owner = { role: 'owner' as const, departments: [], name: 'QA Owner', id: null };
  const clean = async () => {
    const ids = (await db.select({ id: appUsers.id }).from(appUsers).where(like(appUsers.email, 'qa-admin-%'))).map((u) => u.id);
    if (!ids.length) return;
    await db.delete(teamTasks).where(inArray(teamTasks.toUserId, ids));
    await db.delete(appUserTokens).where(inArray(appUserTokens.userId, ids));
    await db.delete(teamMemberships).where(inArray(teamMemberships.userId, ids));
    await db.delete(organizationMemberships).where(inArray(organizationMemberships.userId, ids));
    await db.delete(appUsers).where(inArray(appUsers.id, ids));
  };
  await clean();
  const add = async (name: string, role: 'owner' | 'admin' | 'manager' | 'member' | 'viewer', departments: string[], accept = true) => {
    const r = await svc.inviteUser(owner, { name, email: `qa-admin-${name.toLowerCase()}@example.com`, role, departments }, ctx);
    if ('user' in r && accept) await db.update(appUsers).set({ status: 'active', passwordHash: 'qa-not-a-real-hash' }).where(eq(appUsers.id, r.user.id));
    return r.user.id;
  };
  const eddie = await add('Eddie', 'member', ['finance']);
  const mia = await add('Mia', 'manager', ['finance']);
  const ada = await add('Ada', 'admin', []);
  const olga = await add('Olga', 'owner', []);
  const salesSam = await add('Sam', 'member', ['sales']);
  const pending = await add('Pending', 'member', ['finance'], false);
  const managerMia = { role: 'manager' as const, departments: ['finance' as const], id: mia };

  // Who may remove whom.
  await assert.rejects(() => svc.removeMember(managerMia, ada, {}, ctx), /can not remove/, 'a manager cannot remove an admin');
  await assert.rejects(() => svc.removeMember(managerMia, salesSam, {}, ctx), /can not remove/, 'nor someone in another department');
  await assert.rejects(() => svc.removeMember({ role: 'admin', departments: [], id: ada }, olga, {}, ctx), /can not remove/, 'an admin cannot remove an owner');
  await assert.rejects(() => svc.removeMember({ ...owner, id: olga }, olga, {}, ctx), /yourself/, 'nobody removes themselves');
  await assert.rejects(() => svc.removeMember(owner, pending, {}, ctx), /Cancel the invitation/, 'an unaccepted invitation is cancelled instead');
  await assert.rejects(() => svc.removeMember(owner, '00000000-0000-4000-8000-000000000000', {}, ctx), /not found/i);

  // A manager removes an editor in their own department, handing over open tasks.
  const [task] = await db.insert(teamTasks).values({ title: 'QA task', fromName: 'QA', toDepartment: 'finance', toUserId: eddie }).returning();
  assert.ok((await svc.listUsers(org!.id)).some((u) => u.id === eddie));
  const r = await svc.removeMember(managerMia, eddie, { reassignTo: mia }, ctx);
  assert.equal(r.tasksReassigned, 1);
  assert.equal((await db.select().from(teamTasks).where(eq(teamTasks.id, task!.id)))[0]!.toUserId, mia, 'the open task moved');
  assert.ok(!(await svc.listUsers(org!.id)).some((u) => u.id === eddie), 'gone from the list');
  assert.equal((await db.select().from(organizationMemberships).where(and(eq(organizationMemberships.userId, eddie), eq(organizationMemberships.organizationId, org!.id))))[0]!.status, 'removed', 'the membership is kept as a record, marked removed');
  assert.equal((await db.select().from(teamMemberships).where(eq(teamMemberships.userId, eddie))).length, 0);
  assert.equal((await db.select().from(appUsers).where(eq(appUsers.id, eddie)))[0]!.status, 'disabled', 'their only organization: the account is turned off');
  assert.ok((await db.select().from(auditLogs).where(and(eq(auditLogs.targetId, eddie), eq(auditLogs.action, 'member.removed')))).length === 1, 'the removal is in the audit trail');
  await assert.rejects(() => svc.removeMember(owner, eddie, {}, ctx), /not in this organization/, 'removing twice is refused');

  // Adding the same email again brings them back, with their account on again.
  const again = await svc.inviteUser(owner, { name: 'Eddie', email: 'qa-admin-eddie@example.com', role: 'member', departments: ['sales'] }, ctx);
  assert.equal(again.kind, 'added');
  const back = (await svc.listUsers(org!.id)).find((u) => u.id === eddie)!;
  assert.deepEqual([back.status, back.role, back.departments], ['active', 'member', ['sales']]);

  await clean();
  console.log('admin (database): ok');
}

withDb().then(() => { console.log('admin: ok'); process.exit(0); }).catch((e) => { console.error(e); process.exit(1); });
