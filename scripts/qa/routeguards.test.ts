// Every API route must decide access with can() (wrapped in guarded(...)), unless it is public or only needs a sign-in.
// Routes not converted yet are listed in unguarded-routes.txt. That list may only shrink: a route that is not guarded and
// not listed fails, and a listed route that is now guarded must be removed from the list.
// Run: npx tsx scripts/qa/routeguards.test.ts
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { needFor } from '../../src/lib/auth/permissions';
import { isPublicPath } from '../../src/lib/auth/publicPaths';

const ROOT = join(process.cwd(), 'src/app/api');
function walk(dir: string): string[] {
  return readdirSync(dir).flatMap((n) => {
    const p = join(dir, n);
    return statSync(p).isDirectory() ? walk(p) : n === 'route.ts' ? [p] : [];
  });
}

const listed = new Set(readFileSync(join(process.cwd(), 'scripts/qa/unguarded-routes.txt'), 'utf8').split('\n').map((l) => l.trim()).filter((l) => l && !l.startsWith('#')));
const routes = walk(ROOT).map((f) => ({ file: relative(process.cwd(), f).split(sep).join('/'), urlPath: '/api/' + relative(ROOT, f).split(sep).join('/').replace(/\/?route\.ts$/, ''), source: readFileSync(f, 'utf8') }));

const missing: string[] = [], stale: string[] = [];
let guardedCount = 0, exempt = 0;
for (const r of routes) {
  const isGuarded = /\bguarded\(/.test(r.source);
  const isExempt = isPublicPath(r.urlPath) || needFor(r.urlPath) === 'all';
  if (isGuarded) guardedCount++;
  else if (isExempt) exempt++;
  else if (!listed.has(r.file)) missing.push(r.file);
  if (listed.has(r.file) && (isGuarded || isExempt)) stale.push(r.file);
}
for (const l of listed) if (!routes.some((r) => r.file === l)) stale.push(`${l} (no such route)`);

assert.deepEqual(missing, [], `these routes are neither guarded nor listed; wrap them in guarded(...): ${missing.join(', ')}`);
assert.deepEqual(stale, [], `remove these from scripts/qa/unguarded-routes.txt: ${stale.join(', ')}`);
console.log(`route guards: ok (${guardedCount} guarded, ${exempt} public or sign-in only, ${listed.size} still to convert)`);

// ---- parity: moving a route from the old role and department rules to can() must not change who gets in ----
import { canAccess, DEPARTMENT_KEYS, ROLE_KEYS, type Principal } from '../../src/lib/auth/permissions';
import { can, type Membership, type ModuleKey, type OrgRole, type TeamRole } from '../../src/lib/tenancy/permissions';
import { permissionFor } from '../../src/lib/tenancy/guard';

// The same mapping the backfill in migration 0027 applies to existing accounts.
function membershipFor(p: Principal): Membership {
  const orgRole: OrgRole = p.role === 'owner' ? 'org_owner' : p.role === 'admin' ? 'it_admin' : 'employee';
  const teamRole: TeamRole = p.role === 'owner' || p.role === 'manager' ? 'team_lead' : p.role === 'viewer' ? 'viewer' : 'editor';
  const modules: ModuleKey[] = p.role === 'owner' || p.role === 'admin' ? [...DEPARTMENT_KEYS] : p.departments;
  return { userId: 'u', organizationId: 'o', orgRole, status: 'active', teams: modules.map((m) => ({ teamId: `t-${m}`, role: teamRole, module: m })) };
}

const principals: Principal[] = [];
for (const role of ROLE_KEYS) {
  principals.push({ role, departments: [] });
  for (const d of DEPARTMENT_KEYS) principals.push({ role, departments: [d] });
  principals.push({ role, departments: ['finance', 'sales'] });
}
const differences: string[] = [];
for (const r of routes) {
  for (const m of r.source.matchAll(/guarded\(\{ (resource|permission): '([\w:]+)', method: '(\w+)'/g)) {
    const spec = (m[1] === 'resource' ? { resource: m[2], method: m[3] } : { permission: m[2], method: m[3] }) as never;
    for (const p of principals) {
      // Only owners and admins can have no department; every other account must have at least one.
      if (p.role !== 'owner' && p.role !== 'admin' && p.departments.length === 0) continue;
      const old = canAccess(p, r.urlPath.replace(/\[(\w+)\]/g, '1'), m[3]);
      const now = can(membershipFor(p), permissionFor(spec), { organizationId: 'o' });
      if (old !== now) differences.push(`${m[3]} ${r.urlPath} as ${p.role}[${p.departments.join(',')}]: old ${old}, can() ${now}`);
    }
  }
}
assert.deepEqual(differences.slice(0, 15), [], `${differences.length} access differences between the old rules and can(); first shown`);
console.log(`route parity: ok (${principals.length} kinds of account checked against every guarded route)`);
