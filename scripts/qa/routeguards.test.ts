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
