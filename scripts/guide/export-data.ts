// Writes the agent chain and the menu as JSON for the Training Guide pictures, so they are drawn from the same lists the app uses.
// Run: npx tsx scripts/guide/export-data.ts docs/guide/data.json
import { writeFileSync } from 'node:fs';
import { CHAIN, PHASES } from '../../src/lib/agents/chain';
import { navGroups } from '../../src/components/layout/navGroups';

const out = process.argv[2] ?? 'docs/guide/data.json';
writeFileSync(
  out,
  JSON.stringify(
    {
      phases: PHASES,
      chain: CHAIN.map((s) => ({ id: s.id, name: s.name, phase: s.phase, handsOver: s.handsOver, tab: s.tab.label })),
      menu: navGroups.map((g) => ({ title: g.title, items: g.items.map((i) => i.label) })),
    },
    null,
    2,
  ),
);
console.log('wrote', out);
