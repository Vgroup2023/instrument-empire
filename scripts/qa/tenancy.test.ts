// Tests for organizations, teams, roles and the audit trail.
// Run: npx tsx scripts/qa/tenancy.test.ts   (the database half needs DATABASE_URL pointing at a migrated database)
import assert from 'node:assert/strict';
import postgres from 'postgres';
import { sql as sqlTag } from 'drizzle-orm';
import { can, visibleModules, wouldLeaveNoOwner, type Membership } from '../../src/lib/tenancy/permissions';
import { clientIp, redact } from '../../src/lib/tenancy/audit';
import { buildMembership, loadMembership, withTenant } from '../../src/lib/tenancy/context';
import { currentScope, runAsOrganization, runAsSystem, settingsFor } from '../../src/lib/tenancy/scope';
import { auditCsv, listAuditTrail, parseAuditFilters } from '../../src/lib/tenancy/auditQuery';
import { membershipPlan, principalFromMembership } from '../../src/lib/tenancy/members';
import { actionFor, decide, guarded, permissionFor, tenancyMode } from '../../src/lib/tenancy/guard';
import { GLOBAL_TABLES, TENANT_TABLES } from '../../src/lib/tenancy/tables';

const A = '11111111-1111-1111-1111-111111111111', B = '22222222-2222-2222-2222-222222222222';
const T1 = 't1', T2 = 't2';
const member = (over: Partial<Membership>): Membership => ({ userId: 'u', organizationId: A, orgRole: 'employee', status: 'active', teams: [], ...over });

async function main() {
  // ---- organization roles ----
  const owner = member({ orgRole: 'org_owner' });
  assert.ok(can(owner, 'invoice:delete', { organizationId: A }) && can(owner, 'member:suspend', { organizationId: A }));
  const it = member({ orgRole: 'it_admin' });
  assert.ok(can(it, 'member:invite', { organizationId: A }) && can(it, 'audit:read', { organizationId: A }) && can(it, 'org:sso', { organizationId: A }));
  assert.ok(!can(it, 'invoice:read', { organizationId: A }), 'an IT admin manages people, not the books');
  const bill = member({ orgRole: 'billing_admin' });
  assert.ok(can(bill, 'billing:manage', { organizationId: A }) && can(bill, 'invoice:read', { organizationId: A }) && !can(bill, 'invoice:write', { organizationId: A }) && !can(bill, 'member:invite', { organizationId: A }));
  const emp = member({});
  assert.ok(!can(emp, 'invoice:read', { organizationId: A }) && !can(emp, 'member:invite', { organizationId: A }));

  // ---- team roles ----
  const viewer = member({ teams: [{ teamId: T1, role: 'viewer', module: 'finance' }] });
  const editor = member({ teams: [{ teamId: T1, role: 'editor', module: 'finance' }, { teamId: T2, role: 'viewer', module: 'sales' }] });
  const lead = member({ teams: [{ teamId: T1, role: 'team_lead', module: 'finance' }] });
  assert.ok(can(viewer, 'invoice:read', { organizationId: A, teamId: T1 }) && !can(viewer, 'invoice:write', { organizationId: A, teamId: T1 }));
  assert.ok(can(editor, 'invoice:write', { organizationId: A, teamId: T1 }) && can(editor, 'invoice:delete', { organizationId: A, teamId: T1 }) && !can(editor, 'bill:approve', { organizationId: A, teamId: T1 }));
  assert.ok(can(lead, 'invoice:delete', { organizationId: A, teamId: T1 }) && can(lead, 'bill:approve', { organizationId: A, teamId: T1 }));
  // Right team, wrong module: a Finance editor cannot touch CRM, and a Sales viewer cannot write CRM.
  assert.ok(!can(editor, 'crm:read', { organizationId: A, teamId: T1 }), 'team 1 is a finance team');
  assert.ok(can(editor, 'crm:read', { organizationId: A, teamId: T2 }) && !can(editor, 'crm:write', { organizationId: A, teamId: T2 }));
  // Team 2 data is invisible to someone who is only in team 1.
  assert.ok(!can(lead, 'invoice:read', { organizationId: A, teamId: T2 }));
  // No team given: organization-wide data is readable if any of their teams works in that module.
  assert.ok(can(viewer, 'invoice:read', { organizationId: A }) && !can(viewer, 'payroll:read', { organizationId: A }));

  // ---- another organization is always refused, whatever the role ----
  for (const m of [owner, it, bill, lead]) {
    for (const p of ['invoice:read', 'invoice:write', 'member:invite', 'audit:read'] as const) assert.ok(!can(m, p, { organizationId: B, teamId: T1 }), `${m.orgRole} must not reach organization B (${p})`);
  }
  // ---- suspended, removed or missing people are refused everything ----
  assert.ok(!can(member({ orgRole: 'org_owner', status: 'suspended' }), 'invoice:read', { organizationId: A }));
  assert.ok(!can(member({ orgRole: 'org_owner', status: 'removed' }), 'member:read', { organizationId: A }));
  assert.ok(!can(null, 'invoice:read', { organizationId: A }) && !can(undefined, 'invoice:read', { organizationId: A }));

  // ---- last owner ----
  const people = [{ userId: 'o1', orgRole: 'org_owner' as const, status: 'active' as const }, { userId: 'a1', orgRole: 'it_admin' as const, status: 'active' as const }];
  assert.ok(wouldLeaveNoOwner(people, { userId: 'o1', to: 'employee' }) && wouldLeaveNoOwner(people, { userId: 'o1', status: 'suspended' }));
  assert.ok(!wouldLeaveNoOwner(people, { userId: 'a1', status: 'suspended' }));
  assert.ok(!wouldLeaveNoOwner([...people, { userId: 'o2', orgRole: 'org_owner', status: 'active' }], { userId: 'o1', status: 'removed' }));

  // ---- menu ----
  assert.deepEqual(visibleModules(lead), ['finance']);
  assert.equal(visibleModules(owner).length, 5);
  assert.deepEqual(visibleModules(member({ status: 'suspended', orgRole: 'org_owner' })), []);

  // ---- audit helpers ----
  const r = redact({ role: 'it_admin', password: 'x', nested: { apiKey: 'k', token: 't', ok: 1 }, list: [{ secret: 's', n: 2 }] }) as Record<string, unknown>;
  assert.equal(r.password, '[removed]');
  assert.deepEqual(r.nested, { apiKey: '[removed]', token: '[removed]', ok: 1 });
  assert.deepEqual(r.list, [{ secret: '[removed]', n: 2 }]);
  assert.equal(r.role, 'it_admin');
  assert.equal(clientIp(new Headers({ 'x-nf-client-connection-ip': '203.0.113.9', 'x-forwarded-for': '1.1.1.1' })), '203.0.113.9');
  assert.equal(clientIp(new Headers({ 'x-forwarded-for': '198.51.100.4, 10.0.0.1' })), '198.51.100.4');
  assert.equal(clientIp(new Headers()), null);

  // ---- route guard decisions ----
  assert.equal(tenancyMode({} as NodeJS.ProcessEnv), 'off');
  assert.equal(tenancyMode({ TENANCY_MODE: 'enforce' } as unknown as NodeJS.ProcessEnv), 'enforce');
  assert.equal(tenancyMode({ TENANCY_MODE: 'bogus' } as unknown as NodeJS.ProcessEnv), 'off');
  assert.equal(actionFor('GET'), 'read'); assert.equal(actionFor('PATCH'), 'write'); assert.equal(actionFor('DELETE'), 'delete');
  assert.equal(permissionFor({ resource: 'crm', method: 'POST' }), 'crm:write');
  assert.equal(permissionFor({ resource: 'bill', method: 'POST', action: 'approve' }), 'bill:approve');
  const salesEditor = { user: { id: 'u' } as never, activeTeamId: null, organizationId: A, membership: member({ teams: [{ teamId: T1, role: 'editor', module: 'sales' }] }) };
  assert.equal(decide('off', null, 'crm:write'), 'run');
  assert.equal(decide('enforce', salesEditor, 'crm:write'), 'run');
  assert.equal(decide('enforce', salesEditor, 'payroll:write'), 'forbidden');
  assert.equal(decide('enforce', null, 'crm:read'), 'unauthenticated');
  assert.equal(decide('shadow', salesEditor, 'payroll:write'), 'run-and-log');
  assert.equal(decide('shadow', null, 'crm:read'), 'run-and-log');
  assert.equal(decide('enforce', { ...salesEditor, organizationId: B }, 'crm:read'), 'forbidden', 'a context for another organization never matches the membership');
  // The wrapper in its default (off) mode is a straight pass-through.
  const calls: string[] = [];
  const wrapped = guarded({ resource: 'crm', method: 'GET' }, async (x: string) => { calls.push(x); return new Response('ok'); });
  assert.equal(await (await wrapped('a')).text(), 'ok'); assert.deepEqual(calls, ['a']);
  const built = buildMembership({ userId: 'u', organizationId: A, role: 'employee', status: 'active' }, [{ teamId: T1, role: 'editor', departmentKey: 'sales' }, { teamId: T2, role: 'viewer', departmentKey: null }]);
  assert.deepEqual(built.teams, [{ teamId: T1, role: 'editor', module: 'sales' }, { teamId: T2, role: 'viewer', module: null }]);

  // ---- scopes: what a statement is run for ----
  assert.deepEqual(settingsFor(undefined), { org: '', teams: '', role: '' });
  assert.deepEqual(settingsFor({ kind: 'system' }), { org: '', teams: '', role: 'lookup' });
  assert.deepEqual(settingsFor({ kind: 'org', organizationId: A, teamIds: [T1, T2], role: 'employee' }), { org: A, teams: `${T1},${T2}`, role: 'employee' });
  assert.equal(currentScope(), undefined);
  assert.deepEqual(await runAsSystem(async () => currentScope()), { kind: 'system' });
  // A query builder only runs when it is awaited; it must still run inside the scope it was created in.
  const lazy = { then: (ok: (v: unknown) => void) => ok(currentScope()) } as PromiseLike<unknown>;
  assert.deepEqual(await runAsOrganization(A, () => lazy), { kind: 'org', organizationId: A, teamIds: [], role: 'system' });
  assert.equal(currentScope(), undefined, 'the scope must not leak out of the call');

  // ---- how a person's account maps to memberships (the same mapping the migration backfilled) ----
  assert.deepEqual(membershipPlan({ role: 'owner', departments: [], status: 'active' }), { orgRole: 'org_owner', status: 'active', teams: ['finance', 'sales', 'operations', 'people', 'admin'].map((d) => ({ department: d, role: 'team_lead' })) });
  assert.equal(membershipPlan({ role: 'admin', departments: [], status: 'active' }).orgRole, 'it_admin');
  assert.deepEqual(membershipPlan({ role: 'manager', departments: ['sales', 'finance'], status: 'active' }).teams, [{ department: 'finance', role: 'team_lead' }, { department: 'sales', role: 'team_lead' }]);
  assert.deepEqual(membershipPlan({ role: 'viewer', departments: ['people'], status: 'active' }).teams, [{ department: 'people', role: 'viewer' }]);
  assert.equal(membershipPlan({ role: 'member', departments: ['finance'], status: 'disabled' }).status, 'suspended');
  // ---- the page-level role a membership stands for (the reverse mapping) ----
  assert.deepEqual(principalFromMembership({ orgRole: 'org_owner', teams: [] }), { role: 'owner', departments: [] });
  assert.deepEqual(principalFromMembership({ orgRole: 'it_admin', teams: [] }), { role: 'admin', departments: [] });
  assert.deepEqual(principalFromMembership({ orgRole: 'employee', teams: [{ role: 'team_lead', module: 'sales' }, { role: 'editor', module: 'finance' }] }), { role: 'manager', departments: ['finance', 'sales'] });
  assert.deepEqual(principalFromMembership({ orgRole: 'employee', teams: [{ role: 'viewer', module: 'people' }] }), { role: 'viewer', departments: ['people'] });
  assert.deepEqual(principalFromMembership({ orgRole: 'employee', teams: [] }), { role: 'viewer', departments: [] });
  assert.deepEqual(principalFromMembership({ orgRole: 'billing_admin', teams: [] }), { role: 'viewer', departments: ['finance'] });
  // Going out and back gives the same standing for every account the old rules could express.
  for (const [role, departments] of [['owner', []], ['admin', []], ['manager', ['sales', 'finance']], ['member', ['people']], ['viewer', ['operations']]] as const) {
    const plan = membershipPlan({ role, departments, status: 'active' });
    const back = principalFromMembership({ orgRole: plan.orgRole, teams: plan.teams.map((t) => ({ role: t.role, module: t.department })) });
    assert.equal(back.role, role); assert.deepEqual(back.departments, [...departments].sort((a, b) => ['finance', 'sales', 'operations', 'people', 'admin'].indexOf(a) - ['finance', 'sales', 'operations', 'people', 'admin'].indexOf(b)) as never);
  }
  // ---- audit trail filters and export ----
  const pf = parseAuditFilters(new URLSearchParams({ action: 'member.', actor: 'not-a-uuid', from: '2026-01-05', to: '2026-01-06', limit: '99999', target: "x'; drop table" }));
  assert.equal(pf.action, 'member.'); assert.equal(pf.actorId, undefined); assert.equal(pf.targetType, undefined);
  assert.equal(pf.limit, 500); assert.equal(pf.from?.toISOString(), '2026-01-05T00:00:00.000Z'); assert.equal(pf.to?.toISOString(), '2026-01-06T23:59:59.999Z');
  const csv = auditCsv([{ id: '1', createdAt: '2026-01-01T00:00:00.000Z', actorId: null, actorName: null, actorEmail: null, action: 'member.invited', targetType: 'user', targetId: 't', metadata: { note: '=HYPERLINK("x")', n: 1 }, ipAddress: '1.2.3.4' }]);
  assert.ok(csv.startsWith('Time (UTC),Who,Email,Action') && csv.includes('System') && !/(^|,)=HYPERLINK/.test(csv.split('\r\n')[1]), 'formula-looking text is neutralised');

  if (!process.env.DATABASE_URL) { console.log('tenancy: ok (rules only; set DATABASE_URL to run the database checks too)'); return; }

  // ---- database ----
  const sql = postgres(process.env.DATABASE_URL, { max: 1, ssl: process.env.DATABASE_SSL === 'off' ? false : 'require', onnotice: () => {} });
  try {
    const rows = await sql`select count(*)::int as n from organizations where slug = 'globlexai'`;
    assert.equal(rows[0].n, 1, 'the default organization exists');
    const teams = await sql`select count(*)::int as n from teams t join organizations o on o.id = t.organization_id where o.slug = 'globlexai' and t.department_key is not null`;
    assert.equal(teams[0].n, 5, 'five department teams');
    const orphans = await sql`select count(*)::int as n from app_users u where u.created_at < (select created_at from organizations where slug = 'globlexai') and not exists (select 1 from organization_memberships m where m.user_id = u.id)`;
    assert.equal(orphans[0].n, 0, 'every existing account was given a membership');

    // Every table in the database is either a company's data (listed, with the columns and index) or deliberately global.
    const all = (await sql`select table_name as t from information_schema.tables where table_schema = 'public' and table_type = 'BASE TABLE'`).map((r) => r.t as string).filter((t) => !t.startsWith('__'));
    const unclassified = all.filter((t) => !(t in TENANT_TABLES) && !(GLOBAL_TABLES as readonly string[]).includes(t));
    assert.deepEqual(unclassified, [], `add these tables to src/lib/tenancy/tables.ts: ${unclassified.join(', ')}`);
    const missingTables = Object.keys(TENANT_TABLES).filter((t) => !all.includes(t));
    assert.deepEqual(missingTables, [], 'listed tables must exist');
    const cols = await sql`select table_name as t, column_name as c, is_nullable as n, column_default as d from information_schema.columns where table_schema = 'public' and column_name in ('organization_id','team_id')`;
    const idxs = new Set((await sql`select indexname as i from pg_indexes where schemaname = 'public'`).map((r) => r.i as string));
    for (const [t, how] of Object.entries(TENANT_TABLES)) {
      const org = cols.find((c) => c.t === t && c.c === 'organization_id'), team = cols.find((c) => c.t === t && c.c === 'team_id');
      assert.ok(org && org.n === 'NO', `${t}.organization_id must exist and be required`);
      assert.ok(team, `${t}.team_id must exist`);
      assert.ok(idxs.has(`ix_${t}_org_team`), `${t} needs its (organization_id, team_id) index`);
      assert.equal(/default_team_id/.test(String(team!.d)), how.kind === 'team', `${t}.team_id default should ${how.kind === 'team' ? '' : 'not '}pick a team`);
      const nulls = await sql`select count(*)::int as n from ${sql(t)} where organization_id is null`;
      assert.equal(nulls[0].n, 0, `${t} has rows with no organization`);
      if (how.kind === 'team') { const bad = await sql`select count(*)::int as n from ${sql(t)} where team_id is null`; assert.equal(bad[0].n, 0, `${t} has rows with no team`); }
    }
    for (const t of ['hts_codes', 'reference_syncs', 'screening_entries', 'app_users']) assert.ok(!cols.some((c) => c.t === t), `${t} is global and must not carry an organization`);

    const ROLLBACK = new Error('rollback');
    await sql.begin(async (tx) => {
      const [o2] = await tx`insert into organizations (name, slug) values ('Org B', ${'b-' + Date.now()}) returning id`;
      const [t2] = await tx`insert into teams (organization_id, name) values (${o2.id}, 'Team 2') returning id`;
      const [u] = await tx`insert into app_users (email, name, status) values (${`t${Date.now()}@example.com`}, 'T', 'active') returning id`;
      const [home] = await tx`select id from organizations where slug = 'globlexai'`;
      // A team membership cannot pair the default organization with a team that belongs to Org B.
      await tx`savepoint s1`;
      await assert.rejects(() => tx`insert into team_memberships (user_id, organization_id, team_id) values (${u.id}, ${home.id}, ${t2.id})`, /foreign key|violates/i);
      await tx`rollback to savepoint s1`;
      await tx`insert into team_memberships (user_id, organization_id, team_id) values (${u.id}, ${o2.id}, ${t2.id})`;
      // Bad role values are refused by the database itself.
      await tx`savepoint s2`;
      await assert.rejects(() => tx`insert into organization_memberships (user_id, organization_id, role) values (${u.id}, ${o2.id}, 'god')`, /check/i);
      await tx`rollback to savepoint s2`;
      // The audit trail takes inserts and refuses changes, deletes and truncation.
      await tx`insert into audit_logs (organization_id, actor_id, action, target_type, metadata) values (${o2.id}, ${u.id}, 'member.invited', 'user', '{"role":"employee"}')`;
      await tx`savepoint s3`;
      await assert.rejects(() => tx`update audit_logs set action = 'x' where organization_id = ${o2.id}`, /append-only/);
      await tx`rollback to savepoint s3`;
      await tx`savepoint s4`;
      await assert.rejects(() => tx`delete from audit_logs where organization_id = ${o2.id}`, /append-only/);
      await tx`rollback to savepoint s4`;
      await tx`savepoint s5`;
      await assert.rejects(() => tx`truncate audit_logs`, /append-only/);
      await tx`rollback to savepoint s5`;
      throw ROLLBACK;
    }).catch((e) => { if (e !== ROLLBACK) throw e; });
    // ---- membership lookup and tenant settings against the real database ----
    const stamp = Date.now();
    const [orgA] = await sql`select id from organizations where slug = 'globlexai'`;
    const [orgB] = await sql`insert into organizations (name, slug) values ('Org B test', ${'bt-' + stamp}) returning id`;
    const [teamB] = await sql`insert into teams (organization_id, name, department_key) values (${orgB.id}, 'Sales B', 'sales') returning id`;
    const [uA] = await sql`insert into app_users (email, name, status) values (${`a${stamp}@example.com`}, 'A', 'active') returning id`;
    const [uB] = await sql`insert into app_users (email, name, status) values (${`b${stamp}@example.com`}, 'B', 'active') returning id`;
    try {
      const [teamA] = await sql`select id from teams where organization_id = ${orgA.id} and department_key = 'sales'`;
      await sql`insert into organization_memberships (user_id, organization_id, role) values (${uA.id}, ${orgA.id}, 'employee'), (${uB.id}, ${orgB.id}, 'employee')`;
      await sql`insert into team_memberships (user_id, organization_id, team_id, role) values (${uA.id}, ${orgA.id}, ${teamA.id}, 'editor'), (${uB.id}, ${orgB.id}, ${teamB.id}, 'editor')`;
      const mA = await loadMembership(uA.id, orgA.id);
      assert.ok(mA && mA.status === 'active' && mA.teams.length === 1 && mA.teams[0].module === 'sales');
      assert.ok(can(mA, 'crm:write', { organizationId: orgA.id, teamId: teamA.id }));
      // Organization A's person has no standing in organization B, and the reverse.
      assert.equal(await loadMembership(uA.id, orgB.id), null);
      assert.equal(await loadMembership(uB.id, orgA.id), null);
      const mB = await loadMembership(uB.id, orgB.id);
      assert.ok(mB && !can(mB, 'crm:read', { organizationId: orgA.id }) && !can(mA, 'crm:read', { organizationId: orgB.id }));
      assert.ok(!can(mA, 'crm:read', { organizationId: orgA.id, teamId: teamB.id }), 'another organization team id is never one of their teams');
      // Suspending a membership takes effect on the next lookup.
      await sql`update organization_memberships set status = 'suspended' where user_id = ${uA.id}`;
      assert.ok(!can(await loadMembership(uA.id, orgA.id), 'crm:read', { organizationId: orgA.id }));
      // A suspended organization cannot be entered.
      await sql`update organization_memberships set status = 'active' where user_id = ${uB.id}`;
      await sql`update organizations set status = 'suspended' where id = ${orgB.id}`;
      assert.ok(!can(await loadMembership(uB.id, orgB.id), 'crm:read', { organizationId: orgB.id }));
      // withTenant sets the organization for one transaction only.
      const seen = await withTenant({ organizationId: orgA.id, membership: mA! }, async (tx) => ((await tx.execute(sqlTag`select current_setting('app.org_id', true) as o`)) as unknown as { o: string }[])[0].o);
      assert.equal(seen, orgA.id);
      const after = await sql`select current_setting('app.org_id', true) as o`;
      assert.ok(!after[0].o, 'the setting must not survive the transaction');
    } finally {
      await sql`delete from team_memberships where user_id in (${uA.id}, ${uB.id})`;
      await sql`delete from organization_memberships where user_id in (${uA.id}, ${uB.id})`;
      await sql`delete from teams where organization_id = ${orgB.id}`;
      await sql`delete from organizations where id = ${orgB.id}`;
      await sql`delete from app_users where id in (${uA.id}, ${uB.id})`;
    }
    await integrityChecks(sql);
    await memberLifecycle(sql);
    await rowLevelSecurity(sql);
    console.log('tenancy: ok (rules and database)');
  } finally {
    await sql.end();
  }
}

/** The database itself keeps organizations apart: numbers repeat per organization, and rows cannot point across organizations. */
async function integrityChecks(admin: postgres.Sql) {
  const ROLLBACK = new Error('rollback');
  await admin.begin(async (tx) => {
    const stamp = Date.now();
    const [orgA] = await tx`select id from organizations where slug = 'globlexai'`;
    const [orgB] = await tx`insert into organizations (name, slug) values ('Integrity B', ${'int-' + stamp}) returning id`;
    const [teamA] = await tx`select id from teams where organization_id = ${orgA.id} and department_key = 'sales'`;
    const [teamB] = await tx`insert into teams (organization_id, name, department_key) values (${orgB.id}, 'Sales B', 'sales') returning id`;
    const expectFails = async (what: string, pattern: RegExp, run: () => Promise<unknown>) => {
      await tx`savepoint sp`;
      await assert.rejects(run, pattern, what);
      await tx`rollback to savepoint sp`;
    };
    // The same number in two organizations is fine; twice in one is not.
    await tx`insert into rfqs (rfq_number, customer_name, organization_id, team_id) values ('RFQ-9001', 'A', ${orgA.id}, ${teamA.id}), ('RFQ-9001', 'B', ${orgB.id}, ${teamB.id})`;
    await expectFails('a repeat in the same organization', /unique/i, () => tx`insert into rfqs (rfq_number, customer_name, organization_id, team_id) values ('RFQ-9001', 'again', ${orgA.id}, ${teamA.id})`);
    // One settings row per organization.
    await tx`insert into payroll_settings (organization_id, team_id, id) values (${orgB.id}, null, 1)`;
    await expectFails('a second settings row in one organization', /unique|duplicate|primary/i, () => tx`insert into payroll_settings (organization_id, team_id, id) values (${orgB.id}, null, 1)`);
    // A row must belong to a real organization, and to a team of that organization.
    await expectFails('an organization that does not exist', /foreign key/i, () => tx`insert into customers (display_name, organization_id) values ('x', gen_random_uuid())`);
    await expectFails('a team of another organization', /foreign key/i, () => tx`insert into crm_contacts (name, organization_id, team_id) values ('x', ${orgB.id}, ${teamA.id})`);
    // A row cannot point at another organization's record, even knowing its id.
    const [custA] = await tx`insert into customers (display_name, organization_id) values ('Cust A', ${orgA.id}) returning id`;
    await tx`insert into shipments (reference, customer_id, organization_id, team_id) values ('SHIP-A', ${custA.id}, ${orgA.id}, null)`;
    await expectFails('a shipment of B pointing at a customer of A', /foreign key/i, () => tx`insert into shipments (reference, customer_id, organization_id) values ('SHIP-B', ${custA.id}, ${orgB.id})`);
    await expectFails('an invoice line of B pointing at an invoice of A', /foreign key/i, async () => {
      const [inv] = await tx`insert into invoices (customer_id, txn_date, organization_id) values (${custA.id}, current_date, ${orgA.id}) returning id`;
      await tx`insert into invoice_lines (invoice_id, line_number, qty, unit_price, amount, organization_id, team_id) values (${inv.id}, 1, 1, 1, 1, ${orgB.id}, null)`;
    });
    // With more than one organization, a row that names none is refused instead of landing in the first one.
    await expectFails('a row with no organization when there are two', /null value|not-null/i, () => tx`insert into customers (display_name) values ('nowhere')`);
    throw ROLLBACK;
  }).catch((e) => { if (e !== ROLLBACK) throw e; });
}

/** Inviting, changing, suspending and cancelling people keeps memberships and the audit trail in step, and loses no history. */
async function memberLifecycle(admin: postgres.Sql) {
  const { inviteUser, updateUser, removeInvitation, acceptToken } = await import('../../src/lib/auth/service');
  const { hashPassword } = await import('../../src/lib/auth/password');
  const [org] = await admin`select id from organizations where slug = 'globlexai'`;
  const stamp = Date.now();
  const mails: string[] = [];
  const mk = async (name: string, role: string, departments: string[]) => { const email = `${name}-${stamp}@example.com`; mails.push(email); return (await admin`insert into app_users (email, name, role, departments, status, password_hash) values (${email}, ${name}, ${role}, ${departments}, 'active', ${await hashPassword('Correct-Horse-9!')}) returning id`)[0].id as string; };
  const ownerId = await mk('boss', 'owner', []);
  const ownerPrincipal = { role: 'owner' as const, departments: [], id: ownerId, name: 'boss' };
  const ctx = { organizationId: org.id as string, actorId: ownerId, ip: '203.0.113.7' };
  const members = async (id: string) => (await admin`select role, status, suspended_at as s from organization_memberships where user_id = ${id} and organization_id = ${org.id}`)[0];
  const teamsOf = async (id: string) => (await admin`select t.department_key as d, m.role as r from team_memberships m join teams t on t.id = m.team_id where m.user_id = ${id} order by 1`).map((r) => `${r.d}:${r.r}`);
  const trail = async (action: string, target?: string) => admin`select * from audit_logs where organization_id = ${org.id} and action = ${action} ${target ? admin`and target_id = ${target}` : admin``} order by created_at`;
  try {
    await admin`insert into organization_memberships (user_id, organization_id, role) values (${ownerId}, ${org.id}, 'org_owner')`;
    // Invite: account, membership, team memberships and the audit row appear together.
    const inv = (await inviteUser(ownerPrincipal, { name: 'Pat', email: `pat-${stamp}@example.com`, role: 'member', departments: ['finance'] }, ctx)) as import('../../src/lib/auth/service').LinkResult;
    mails.push(`pat-${stamp}@example.com`);
    const pat = inv.user.id;
    assert.deepEqual(await members(pat), { role: 'employee', status: 'active', s: null });
    assert.deepEqual(await teamsOf(pat), ['finance:editor']);
    const invited = await trail('member.invited', pat);
    assert.equal(invited.length, 1); assert.equal(invited[0].actor_id, ownerId); assert.equal(invited[0].ip_address, '203.0.113.7');
    assert.ok(!JSON.stringify(invited[0].metadata).includes('Correct-Horse'), 'no password in the trail');
    // A failed invitation leaves nothing behind (same transaction).
    await assert.rejects(() => inviteUser(ownerPrincipal, { name: 'Dup', email: `pat-${stamp}@example.com`, role: 'member', departments: ['sales'] }, ctx), /already has an account/);
    assert.equal((await trail('member.invited')).filter((r) => r.metadata.email === `pat-${stamp}@example.com`).length, 1);
    await acceptToken(inv.token, 'Correct-Horse-9!');
    // Role change moves the team memberships and is recorded with before and after.
    await updateUser(ownerPrincipal, pat, { role: 'manager', departments: ['finance', 'sales'] }, ctx);
    assert.deepEqual(await teamsOf(pat), ['finance:team_lead', 'sales:team_lead']);
    const changed = await trail('member.role_changed', pat);
    assert.equal(changed.length, 1); assert.equal(changed[0].metadata.from.role, 'member'); assert.equal(changed[0].metadata.to.role, 'manager');
    // Suspend: history stays, open work is handed over, sign-in links die, the record says how much moved.
    await admin`insert into team_tasks (title, from_name, to_user_id, status) values (${'open ' + stamp}, 'x', ${pat}, 'open'), (${'done ' + stamp}, 'x', ${pat}, 'done')`;
    await admin`insert into app_user_tokens (user_id, token_hash, kind, expires_at) values (${pat}, ${'h' + stamp}, 'reset', now() + interval '1 day')`;
    await updateUser(ownerPrincipal, pat, { status: 'disabled', reassignTo: ownerId, reason: 'left the company' }, ctx);
    const susp = await members(pat);
    assert.equal(susp.status, 'suspended'); assert.ok(susp.s, 'suspended_at is set');
    assert.equal((await admin`select count(*)::int as n from app_users where id = ${pat} and status = 'disabled'`)[0].n, 1, 'the account is kept');
    assert.deepEqual(await teamsOf(pat), ['finance:team_lead', 'sales:team_lead'], 'team memberships are kept');
    assert.equal((await admin`select count(*)::int as n from app_user_tokens where user_id = ${pat} and used_at is null`)[0].n, 0, 'unused links are cancelled');
    assert.equal((await admin`select to_user_id as u from team_tasks where title = ${'open ' + stamp}`)[0].u, ownerId, 'open work handed over');
    assert.equal((await admin`select to_user_id as u from team_tasks where title = ${'done ' + stamp}`)[0].u, pat, 'finished work stays with them');
    const sus = (await trail('member.suspended', pat))[0];
    assert.equal(sus.metadata.tasksReassigned, 1); assert.equal(sus.metadata.reason, 'left the company');
    assert.ok(!can(await loadMembership(pat, org.id), 'crm:read', { organizationId: org.id }), 'a suspended person has no access at once');
    // Reactivate.
    await updateUser(ownerPrincipal, pat, { status: 'active' }, ctx);
    assert.deepEqual(await members(pat), { role: 'employee', status: 'active', s: null });
    assert.equal((await trail('member.reactivated', pat)).length, 1);
    // The last owner can not be suspended or demoted.
    await assert.rejects(() => updateUser({ ...ownerPrincipal, id: 'someone-else' } as never, ownerId, { status: 'disabled' }, ctx), /at least one active owner|can not change/);
    // Cancelling an invitation removes the memberships and says so.
    const inv2 = (await inviteUser(ownerPrincipal, { name: 'Lee', email: `lee-${stamp}@example.com`, role: 'viewer', departments: ['sales'] }, ctx)) as import('../../src/lib/auth/service').LinkResult;
    mails.push(`lee-${stamp}@example.com`);
    await removeInvitation(ownerPrincipal, inv2.user.id, ctx);
    assert.equal((await admin`select count(*)::int as n from organization_memberships where user_id = ${inv2.user.id}`)[0].n, 0);
    assert.equal((await trail('invite.cancelled', inv2.user.id)).length, 1);
    // A person with an account in one organization can be added to a second one, with a different role there.
    const [orgY] = await admin`insert into organizations (name, slug) values ('Second Co', ${'sc-' + stamp}) returning id`;
    try {
      await admin`insert into teams (organization_id, name, department_key) values (${orgY.id}, 'Sales Y', 'sales'), (${orgY.id}, 'Finance Y', 'finance')`;
      const ctxY = { organizationId: orgY.id as string, actorId: ownerId, ip: null };
      await admin`insert into organization_memberships (user_id, organization_id, role) values (${ownerId}, ${orgY.id}, 'org_owner')`;
      const { listUsers } = await import('../../src/lib/auth/service');
      const added = await inviteUser(ownerPrincipal, { name: 'Pat', email: `pat-${stamp}@example.com`, role: 'viewer', departments: ['sales'] }, ctxY);
      assert.equal(added.kind, 'added', 'an existing account is added, not duplicated');
      assert.equal((await admin`select count(*)::int as n from app_users where lower(email) = ${`pat-${stamp}@example.com`}`)[0].n, 1);
      const inA = (await listUsers(org.id)).find((u) => u.id === pat), inY = (await listUsers(orgY.id)).find((u) => u.id === pat);
      assert.deepEqual([inA?.role, inA?.departments], ['manager', ['finance', 'sales']], 'in the first organization they are still a manager of finance and sales');
      assert.deepEqual([inY?.role, inY?.departments], ['viewer', ['sales']], 'in the second they are a view-only sales person');
      await assert.rejects(() => inviteUser(ownerPrincipal, { name: 'Pat', email: `pat-${stamp}@example.com`, role: 'viewer', departments: ['sales'] }, ctxY), /already has an account/);
      // Suspending them in the second organization leaves the first untouched, and the account itself still works.
      await updateUser(ownerPrincipal, pat, { status: 'disabled' }, ctxY);
      assert.equal((await admin`select status from organization_memberships where user_id = ${pat} and organization_id = ${orgY.id}`)[0].status, 'suspended');
      assert.equal((await admin`select status from organization_memberships where user_id = ${pat} and organization_id = ${org.id}`)[0].status, 'active');
      assert.equal((await admin`select status from app_users where id = ${pat}`)[0].status, 'active', 'the account is not turned off for everyone');
      assert.ok(can(await loadMembership(pat, org.id), 'invoice:read', { organizationId: org.id }));
      assert.ok(!can(await loadMembership(pat, orgY.id), 'crm:read', { organizationId: orgY.id }));
      // A role change in the second organization does not rewrite the first.
      await updateUser(ownerPrincipal, ownerId, { name: 'boss' }, ctxY);
      assert.deepEqual((await listUsers(org.id)).find((u) => u.id === pat)?.departments, ['finance', 'sales']);
    } finally {
      await admin`delete from team_memberships where organization_id = ${orgY.id}`;
      await admin`delete from organization_memberships where organization_id = ${orgY.id}`;
      await admin`delete from teams where organization_id = ${orgY.id}`;
      await admin`delete from organizations where id = ${orgY.id}`;
    }
    // The trail lists this organization's rows, newest first, and nobody else's.
    const [orgX] = await admin`insert into organizations (name, slug) values ('Trail X', ${'tx-' + stamp}) returning id`;
    await admin`insert into audit_logs (organization_id, action, target_type) values (${orgX.id}, 'secret.action', 'x')`;
    const list = await listAuditTrail(org.id, parseAuditFilters(new URLSearchParams({ limit: '50' })));
    assert.ok(list.length >= 5 && list.every((e) => e.action !== 'secret.action'));
    assert.ok(list.every((e, i) => i === 0 || list[i - 1].createdAt >= e.createdAt), 'newest first');
    assert.ok(list.some((e) => e.actorName === 'boss'), 'actor names are joined in');
    assert.ok((await listAuditTrail(org.id, parseAuditFilters(new URLSearchParams({ action: 'member.susp' })))).every((e) => e.action.startsWith('member.susp')));
    assert.deepEqual((await listAuditTrail(orgX.id, parseAuditFilters(new URLSearchParams()))).map((e) => e.action), ['secret.action']);
    await admin`delete from organizations where id = ${orgX.id}`;
  } finally {
    const ids = (await admin`select id from app_users where email = any(${mails})`).map((r) => r.id as string);
    await admin`delete from team_tasks where title like ${'%' + stamp}`;
    if (ids.length) {
      await admin`delete from team_memberships where user_id = any(${ids})`;
      await admin`delete from organization_memberships where user_id = any(${ids})`;
      await admin`delete from app_user_tokens where user_id = any(${ids})`;
      await admin`delete from app_users where id = any(${ids})`;
    }
  }
}

/** Connects as a login that is only a member of app_runtime (it cannot bypass row-level security) and proves the policies. */
async function rowLevelSecurity(admin: postgres.Sql) {
  const policies = await admin`select tablename as t from pg_policies where schemaname = 'public' and policyname in ('tenant_isolation')`;
  const have = new Set(policies.map((r) => r.t as string));
  const lacking = Object.keys(TENANT_TABLES).filter((t) => !have.has(t));
  assert.deepEqual(lacking, [], `no tenant_isolation policy on: ${lacking.join(', ')}`);
  const off = await admin`select relname as t from pg_class c join pg_namespace n on n.oid = c.relnamespace where n.nspname = 'public' and c.relkind = 'r' and not c.relrowsecurity`;
  assert.deepEqual(off.map((r) => r.t), [], 'row-level security must be on for every table');
  const [role] = await admin`select rolbypassrls as b, rolsuper as s from pg_roles where rolname = 'app_runtime'`;
  assert.ok(role && !role.b && !role.s, 'app_runtime must not bypass row-level security');

  const login = `rls_test_${Date.now()}`;
  try { await admin.unsafe(`create role ${login} login password 'rls-test-pass' in role app_runtime`); } catch { console.log('tenancy: row-level security behaviour skipped (cannot create a role here)'); return; }
  const u = new URL(process.env.DATABASE_URL!); u.username = login; u.password = 'rls-test-pass';
  const app = postgres(u.toString(), { max: 1, prepare: false, ssl: process.env.DATABASE_SSL === 'off' ? false : 'require', onnotice: () => {} });
  // Each call below is one transaction that sets who is asking, the way the application does.
  const as = <T>(org: string, teams: string[], role: string, fn: (tx: postgres.TransactionSql) => Promise<T>) =>
    app.begin(async (tx) => { await tx`select set_config('app.org_id', ${org}, true), set_config('app.team_ids', ${teams.join(',')}, true), set_config('app.org_role', ${role}, true)`; return fn(tx) }) as Promise<T>;
  const stamp = Date.now();
  const [orgA] = await admin`select id from organizations where slug = 'globlexai'`;
  const [orgB] = await admin`insert into organizations (name, slug) values ('RLS B', ${'rls-' + stamp}) returning id`;
  const [teamA] = await admin`select id from teams where organization_id = ${orgA.id} and department_key = 'sales'`;
  const [teamA2] = await admin`select id from teams where organization_id = ${orgA.id} and department_key = 'finance'`;
  const [teamB] = await admin`insert into teams (organization_id, name, department_key) values (${orgB.id}, 'Sales B', 'sales') returning id`;
  try {
    await admin`insert into customers (display_name, organization_id) values (${'cust-a-' + stamp}, ${orgA.id}), (${'cust-b-' + stamp}, ${orgB.id})`;
    await admin`insert into crm_contacts (name, organization_id, team_id) values (${'lead-a-' + stamp}, ${orgA.id}, ${teamA.id}), (${'lead-b-' + stamp}, ${orgB.id}, ${teamB.id})`;
    const names = (rows: { n: string }[]) => rows.map((r) => r.n).filter((n) => n.endsWith(String(stamp))).sort();

    // No scope at all: nothing is visible, in any company table.
    assert.deepEqual(names(await as('', [], '', (tx) => tx`select display_name as n from customers`)), []);
    assert.deepEqual(names(await as('', [], '', (tx) => tx`select name as n from crm_contacts`)), []);
    for (const t of Object.keys(TENANT_TABLES)) assert.equal((await as('', [], '', (tx) => tx`select count(*)::int as n from ${tx(t)}`))[0].n, 0, `${t} must be empty to a statement with no organization`);
    // Organization A sees only A; B only B.
    assert.deepEqual(names(await as(orgA.id, [], 'employee', (tx) => tx`select display_name as n from customers`)), ['cust-a-' + stamp]);
    assert.deepEqual(names(await as(orgB.id, [], 'employee', (tx) => tx`select display_name as n from customers`)), ['cust-b-' + stamp]);
    // Team tables: only members of the team (or owners and jobs) see the rows.
    assert.deepEqual(names(await as(orgA.id, [], 'employee', (tx) => tx`select name as n from crm_contacts`)), []);
    assert.deepEqual(names(await as(orgA.id, [teamA2.id], 'employee', (tx) => tx`select name as n from crm_contacts`)), [], 'a member of another team in the same organization sees nothing');
    assert.deepEqual(names(await as(orgA.id, [teamA.id], 'employee', (tx) => tx`select name as n from crm_contacts`)), ['lead-a-' + stamp]);
    assert.deepEqual(names(await as(orgA.id, [], 'org_owner', (tx) => tx`select name as n from crm_contacts`)), ['lead-a-' + stamp]);
    assert.deepEqual(names(await as(orgA.id, [], 'system', (tx) => tx`select name as n from crm_contacts`)), ['lead-a-' + stamp]);
    // Another organization's team id grants nothing, and an owner of A never sees B.
    assert.deepEqual(names(await as(orgA.id, [teamB.id], 'employee', (tx) => tx`select name as n from crm_contacts`)), []);
    assert.deepEqual(names(await as(orgA.id, [], 'org_owner', (tx) => tx`select name as n from crm_contacts where name like ${'lead-b-%'}`)), []);

    // Writing: into your own organization yes, into another organization's no, and other people's rows cannot be changed or deleted.
    await as(orgA.id, [teamA.id], 'employee', (tx) => tx`insert into crm_contacts (name, organization_id, team_id) values (${'new-a-' + stamp}, ${orgA.id}, ${teamA.id})`);
    await assert.rejects(() => as(orgA.id, [teamA.id], 'employee', (tx) => tx`insert into customers (display_name, organization_id) values ('sneaky', ${orgB.id})`), /row-level security/);
    await assert.rejects(() => as(orgA.id, [teamA.id], 'employee', (tx) => tx`insert into crm_contacts (name, organization_id, team_id) values ('sneaky', ${orgA.id}, ${teamB.id})`), /row-level security/);
    await assert.rejects(() => as(orgA.id, [], 'employee', (tx) => tx`insert into crm_contacts (name, organization_id, team_id) values ('sneaky', ${orgA.id}, ${teamA.id})`), /row-level security/, 'not on that team');
    const moved = await as(orgA.id, [teamA.id], 'org_owner', (tx) => tx`update customers set display_name = 'hacked' where display_name = ${'cust-b-' + stamp}`);
    assert.equal(moved.count, 0);
    const gone = await as(orgA.id, [teamA.id], 'org_owner', (tx) => tx`delete from customers where display_name = ${'cust-b-' + stamp}`);
    assert.equal(gone.count, 0);
    assert.equal((await admin`select count(*)::int as n from customers where display_name = ${'cust-b-' + stamp}`)[0].n, 1, 'organization B customer is untouched');
    // A change cannot move a row to another organization.
    await assert.rejects(() => as(orgA.id, [], 'org_owner', (tx) => tx`update customers set organization_id = ${orgB.id} where display_name = ${'cust-a-' + stamp}`), /row-level security/);

    // The trail: add and read your own organization's rows; no changes, no deletes, nothing of another organization.
    await as(orgA.id, [], 'employee', (tx) => tx`insert into audit_logs (organization_id, action, target_type) values (${orgA.id}, 'rls.test', 'test')`);
    await assert.rejects(() => as(orgA.id, [], 'employee', (tx) => tx`insert into audit_logs (organization_id, action, target_type) values (${orgB.id}, 'rls.test', 'test')`), /row-level security/);
    await assert.rejects(() => as(orgA.id, [], 'org_owner', (tx) => tx`update audit_logs set action = 'x'`), /permission denied/);
    await assert.rejects(() => as(orgA.id, [], 'org_owner', (tx) => tx`delete from audit_logs`), /permission denied/);
    // People and organizations: a lookup finds them, an organization sees only itself.
    assert.ok((await as('', [], 'lookup', (tx) => tx`select id from organizations`)).length >= 2);
    assert.deepEqual((await as(orgA.id, [], 'employee', (tx) => tx`select id from organizations`)).map((r) => r.id), [orgA.id]);
    assert.equal((await as('', [], '', (tx) => tx`select id from organizations`)).length, 0);
  } finally {
    await app.end();
    await admin`delete from crm_contacts where name like ${'%-' + stamp}`;
    await admin`delete from customers where display_name like ${'cust-%-' + stamp}`;
    await admin`delete from teams where organization_id = ${orgB.id}`;
    await admin`delete from organizations where id = ${orgB.id}`;
    await admin.unsafe(`drop owned by ${login}`).catch(() => {});
    await admin.unsafe(`drop role ${login}`).catch(() => {});
  }
}

main().then(() => process.exit(0), (e) => { console.error(e); process.exit(1); });
