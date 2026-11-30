// End-to-end isolation test over HTTP: people in two organizations and in different teams call the real API.
//   Needs a running app that connects as the non-bypass login, with TENANCY_RLS=on and TENANCY_MODE=enforce, and an admin
//   DATABASE_URL (to seed and to check the database directly):
//     BASE_URL=http://localhost:3133 DATABASE_URL=<admin url> npx tsx scripts/qa/tenancy-api.test.ts
import assert from 'node:assert/strict';
import postgres from 'postgres';
import { hashPassword } from '../../src/lib/auth/password';

const BASE = process.env.BASE_URL ?? 'http://localhost:3133';
const PASSWORD = 'Correct-Horse-9!';
const sql = postgres(process.env.DATABASE_URL!, { max: 1, ssl: process.env.DATABASE_SSL === 'off' ? false : 'require', onnotice: () => {} });
const stamp = Date.now();

class Client {
  cookies = new Map<string, string>();
  constructor(readonly email: string) {}
  private header() { return [...this.cookies].map(([k, v]) => `${k}=${v}`).join('; '); }
  private keep(res: Response) { for (const c of res.headers.getSetCookie?.() ?? []) { const [kv] = c.split(';'); const i = kv.indexOf('='); this.cookies.set(kv.slice(0, i), kv.slice(i + 1)); } }
  async signIn() { const r = await fetch(`${BASE}/api/login`, { method: 'POST', redirect: 'manual', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ email: this.email, password: PASSWORD }) }); this.keep(r); assert.ok(this.cookies.has('ac_app_session'), `${this.email} could not sign in (${r.status})`); return this; }
  async call(method: string, path: string, body?: unknown) {
    const r = await fetch(`${BASE}${path}`, { method, redirect: 'manual', headers: { cookie: this.header(), ...(body ? { 'content-type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined });
    this.keep(r);
    let json: Record<string, unknown> | null = null; try { json = (await r.json()) as Record<string, unknown>; } catch { /* not json */ }
    return { status: r.status, json, text: JSON.stringify(json) ?? '' };
  }
}

async function main() {
  const [orgA] = await sql`select id from organizations where slug = 'globlexai'`;
  const [orgB] = await sql`insert into organizations (name, slug) values ('Org B (api test)', ${'api-b-' + stamp}) returning id`;
  const salesA = (await sql`select id from teams where organization_id = ${orgA.id} and department_key = 'sales'`)[0].id as string;
  const opsA = (await sql`select id from teams where organization_id = ${orgA.id} and department_key = 'operations'`)[0].id as string;
  const salesB = (await sql`insert into teams (organization_id, name, department_key) values (${orgB.id}, 'Sales B', 'sales') returning id`)[0].id as string;
  const hash = await hashPassword(PASSWORD);
  const person = async (name: string, depts: string[], org: string, teamIds: string[], orgRole = 'employee') => {
    const email = `${name}-${stamp}@example.com`;
    const [u] = await sql`insert into app_users (email, name, role, departments, status, password_hash) values (${email}, ${name}, 'member', ${depts}, 'active', ${hash}) returning id`;
    await sql`insert into organization_memberships (user_id, organization_id, role) values (${u.id}, ${org}, ${orgRole})`;
    for (const t of teamIds) await sql`insert into team_memberships (user_id, organization_id, team_id, role) values (${u.id}, ${org}, ${t}, 'editor')`;
    return { id: u.id as string, email };
  };
  const ana = await person('ana', ['sales'], orgA.id, [salesA]);          // Org A, Sales team
  const omar = await person('omar', ['operations'], orgA.id, [opsA]);      // Org A, Operations team
  const bea = await person('bea', ['sales'], orgB.id, [salesB]);           // Org B, Sales team
  // Dan works in both organizations: a sales team member in A, view-only on the sales team in B.
  const dan = await person('dan', ['sales'], orgA.id, [salesA]);
  await sql`insert into organization_memberships (user_id, organization_id, role) values (${dan.id}, ${orgB.id}, 'employee')`;
  await sql`insert into team_memberships (user_id, organization_id, team_id, role) values (${dan.id}, ${orgB.id}, ${salesB}, 'viewer')`;
  const created: string[] = [];
  try {
    await sql`insert into crm_contacts (name, organization_id, team_id) values (${'lead-A-' + stamp}, ${orgA.id}, ${salesA}), (${'lead-B-' + stamp}, ${orgB.id}, ${salesB})`;
    const [leadA] = await sql`select id from crm_contacts where name = ${'lead-A-' + stamp}`;
    const [leadB] = await sql`select id from crm_contacts where name = ${'lead-B-' + stamp}`;
    await sql`insert into customers (display_name, organization_id) values (${'cust-A-' + stamp}, ${orgA.id}), (${'cust-B-' + stamp}, ${orgB.id})`;
    await sql`insert into rfqs (rfq_number, customer_name, organization_id, team_id) values (${'RFQ-A-' + stamp}, 'A', ${orgA.id}, ${salesA}), (${'RFQ-B-' + stamp}, 'B', ${orgB.id}, ${salesB})`;

    const A = await new Client(ana.email).signIn(), O = await new Client(omar.email).signIn(), B = await new Client(bea.email).signIn();

    // Reading: Org A sees only Org A, Org B only Org B.
    const snapA = await A.call('GET', '/api/crm'); assert.equal(snapA.status, 200);
    assert.ok(snapA.text.includes('lead-A-' + stamp) && !snapA.text.includes('lead-B-' + stamp), 'Org A sees its lead and not Org B\'s');
    const snapB = await B.call('GET', '/api/crm');
    assert.ok(snapB.text.includes('lead-B-' + stamp) && !snapB.text.includes('lead-A-' + stamp), 'Org B sees its lead and not Org A\'s');
    assert.ok((await A.call('GET', '/api/customers')).text.includes('cust-A-' + stamp) && !(await A.call('GET', '/api/customers')).text.includes('cust-B-' + stamp));
    assert.ok(!(await B.call('GET', '/api/customers')).text.includes('cust-A-' + stamp));

    // Reaching in by id: another organization's record does not exist for you.
    // Changing or deleting it does nothing, and the row is untouched.
    const patch = await A.call('PATCH', `/api/crm/contacts/${leadB.id}`, { name: 'hacked' });
    assert.ok(patch.status === 404 || patch.status === 400, `patch across organizations refused (${patch.status})`);
    const del = await A.call('DELETE', `/api/crm/contacts/${leadB.id}`);
    assert.ok(del.status >= 400, `delete across organizations refused (${del.status})`);
    assert.equal((await sql`select name from crm_contacts where id = ${leadB.id}`)[0].name, 'lead-B-' + stamp, 'Org B\'s lead is untouched');

    // Writing: new records land in the acting person's own organization and team.
    const mine = await A.call('POST', '/api/crm/contacts', { name: 'new-A-' + stamp }); assert.equal(mine.status, 200);
    const theirs = await B.call('POST', '/api/crm/contacts', { name: 'new-B-' + stamp }); assert.equal(theirs.status, 200);
    const rowA = (await sql`select organization_id as o, team_id as t from crm_contacts where name = ${'new-A-' + stamp}`)[0];
    const rowB = (await sql`select organization_id as o, team_id as t from crm_contacts where name = ${'new-B-' + stamp}`)[0];
    assert.deepEqual([rowA.o, rowA.t], [orgA.id, salesA]); assert.deepEqual([rowB.o, rowB.t], [orgB.id, salesB]);
    created.push('new-A-' + stamp, 'new-B-' + stamp);

    // Teams inside one organization: an Operations person may open the quotes screen but not see the Sales team's quotes.
    const rfqsO = await O.call('GET', '/api/rfqs'); assert.equal(rfqsO.status, 200);
    assert.ok(!rfqsO.text.includes('RFQ-A-' + stamp) && !rfqsO.text.includes('RFQ-B-' + stamp), 'Operations (Team 2) does not see Sales (Team 1) quotes');
    const rfqsA = await A.call('GET', '/api/rfqs'); assert.ok(rfqsA.text.includes('RFQ-A-' + stamp) && !rfqsA.text.includes('RFQ-B-' + stamp));
    // And the Operations person has no way into CRM at all.
    assert.equal((await O.call('GET', '/api/crm')).status, 403);

    // Switching context: you can only enter organizations you belong to, and a forged cookie grants nothing.
    assert.equal((await A.call('POST', '/api/auth/context', { organizationId: orgB.id })).status, 403);
    A.cookies.set('ac_active_org', orgB.id);
    const forged = await A.call('GET', '/api/crm');
    assert.ok(forged.text.includes('lead-A-' + stamp) && !forged.text.includes('lead-B-' + stamp), 'a forged organization cookie is ignored');
    A.cookies.delete('ac_active_org');
    assert.equal((await A.call('POST', '/api/auth/context', { organizationId: orgA.id, teamId: opsA })).status, 400, 'a team you are not on is refused');
    const me = await A.call('GET', '/api/auth/context');
    assert.deepEqual((me.json!.organizations as { id: string }[]).map((o) => o.id), [orgA.id]);

    // One person, two organizations, two roles: what they may do follows the organization they are working in.
    const D = await new Client(dan.email).signIn();
    assert.equal((await D.call('POST', '/api/crm/contacts', { name: 'dan-A-' + stamp })).status, 200, 'in Org A Dan can add a contact');
    created.push('dan-A-' + stamp);
    assert.equal((await D.call('POST', '/api/auth/context', { organizationId: orgB.id })).status, 200, 'Dan belongs to Org B, so he can switch');
    const inB = await D.call('GET', '/api/crm');
    assert.ok(inB.status === 200 && inB.text.includes('lead-B-' + stamp) && !inB.text.includes('lead-A-' + stamp), 'in Org B he sees Org B, not Org A');
    assert.equal((await D.call('POST', '/api/crm/contacts', { name: 'dan-B-' + stamp })).status, 403, 'in Org B he is view-only and cannot add');
    assert.equal((await sql`select count(*)::int as n from crm_contacts where name = ${'dan-B-' + stamp}`)[0].n, 0);
    assert.equal((await D.call('POST', '/api/auth/context', { organizationId: orgA.id })).status, 200);
    assert.equal((await D.call('POST', '/api/crm/contacts', { name: 'dan-A2-' + stamp })).status, 200, 'back in Org A he can add again');
    created.push('dan-A2-' + stamp);

    // A person with no organization role cannot read the audit trail; a suspended person is refused at once.
    assert.equal((await A.call('GET', '/api/audit')).status, 403);
    await sql`update organization_memberships set status = 'suspended' where user_id = ${ana.id}`;
    assert.ok([401, 403].includes((await A.call('GET', '/api/crm')).status), 'suspended people are refused on their next request');
    console.log('tenancy api: ok (reading, writing, ids, teams, context switching, suspension)');
  } finally {
    await sql`delete from crm_contacts where name like ${'%-' + stamp} or name = any(${created})`;
    await sql`delete from customers where display_name like ${'cust-%-' + stamp}`;
    await sql`delete from rfqs where rfq_number like ${'RFQ-%-' + stamp}`;
    const ids = [ana.id, omar.id, bea.id, dan.id];
    await sql`delete from team_memberships where user_id = any(${ids})`;
    await sql`delete from organization_memberships where user_id = any(${ids})`;
    await sql`delete from app_users where id = any(${ids})`;
    await sql`delete from teams where organization_id = ${orgB.id}`;
    await sql`delete from organizations where id = ${orgB.id}`;
    await sql.end();
  }
}
main().then(() => process.exit(0), (e) => { console.error(e); process.exit(1); });
