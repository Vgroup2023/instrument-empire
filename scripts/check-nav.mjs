// Fails if a dashboard page exists that the navigation (and so the master
// dashboard) doesn't list, or the navigation lists a page that doesn't exist.
import { readdirSync, readFileSync, existsSync } from 'node:fs';

const root = 'src/app/dashboard';
const pages = new Set(['/dashboard']);
// Pages can sit in folders inside a section (for example /dashboard/banking/accounts), so look all the way down.
function walk(dir, url) {
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    if (!e.isDirectory() || e.name.startsWith('[') || e.name.startsWith('(')) continue;
    if (existsSync(`${dir}/${e.name}/page.tsx`)) pages.add(`${url}/${e.name}`);
    walk(`${dir}/${e.name}`, `${url}/${e.name}`);
  }
}
walk(root, '/dashboard');
const nav = readFileSync('src/components/layout/navGroups.ts', 'utf8');
const listed = new Set([...nav.matchAll(/href: '([^']+)'/g)].map((m) => m[1]));

// Each page is listed once, and a section is worth having only if it holds more than one page.
const allHrefs = [...nav.matchAll(/href: '([^']+)'/g)].map((m) => m[1]);
const dupes = allHrefs.filter((h, i) => allHrefs.indexOf(h) !== i);
const sections = nav.split(/\n  \{\n    title: '/).slice(1).map((chunk) => ({ title: chunk.slice(0, chunk.indexOf("'")), n: (chunk.match(/href: '/g) ?? []).length, flat: /\n    flat: true,/.test(chunk) }));
const thin = sections.filter((x) => x.n < 2 && !x.flat).map((x) => x.title);
if (dupes.length || thin.length) {
  if (dupes.length) console.error(`Pages listed more than once in navGroups.ts: ${dupes.join(', ')}`);
  if (thin.length) console.error(`Sections with fewer than two pages (fold them into another section): ${thin.join(', ')}`);
  process.exit(1);
}

const missing = [...pages].filter((p) => !listed.has(p));
const dead = [...listed].filter((h) => h.startsWith('/dashboard') && !pages.has(h));
const nonDashboard = [...listed].filter((h) => !h.startsWith('/dashboard') && !existsSync(`src/app${h}/page.tsx`));
if (missing.length || dead.length || nonDashboard.length) {
  if (missing.length) console.error(`Pages missing from navGroups.ts: ${missing.join(', ')}`);
  if (dead.length) console.error(`navGroups.ts links to pages that don't exist: ${dead.join(', ')}`);
  if (nonDashboard.length) console.error(`navGroups.ts links to missing pages: ${nonDashboard.join(', ')}`);
  process.exit(1);
}
const sc = readFileSync('src/lib/shortcuts.ts', 'utf8');
const keys = [...sc.matchAll(/\{ key: '(.)', href: '([^']+)'/g)];
const dupKeys = keys.map((k) => k[1]).filter((k, i, a) => a.indexOf(k) !== i);
const badKeyTargets = keys.filter((k) => !pages.has(k[2])).map((k) => k[2]);
if (dupKeys.length || badKeyTargets.length) {
  if (dupKeys.length) console.error(`Keyboard shortcuts use a key twice: ${dupKeys.join(', ')}`);
  if (badKeyTargets.length) console.error(`Keyboard shortcuts point at missing pages: ${badKeyTargets.join(', ')}`);
  process.exit(1);
}
console.log(`Navigation covers all ${pages.size} dashboard pages.`);
