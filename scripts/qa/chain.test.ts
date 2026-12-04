import assert from 'node:assert/strict';
import { CHAIN, PHASES, guidanceFrom, neighbours, stepsForPath, type ChainCounts } from '../../src/lib/agents/chain';
import { AGENTS, DESK_AGENTS } from '../../src/lib/agents/types';
import { CRM_AGENTS } from '../../src/lib/crm/agents';
import { allNavItems } from '../../src/components/layout/navGroups';

// Every agent appears once in the chain, so none works outside the sequence.
const ids = CHAIN.map((s) => s.id);
assert.equal(new Set(ids).size, ids.length, 'chain ids are unique');
for (const a of [...AGENTS, ...DESK_AGENTS]) assert.ok(ids.includes(a.id), `${a.id} is in the chain`);
for (const a of CRM_AGENTS.filter((x) => x.id !== 'crm-digest')) assert.ok(ids.includes(a.id), `${a.id} is in the chain`);
// Phases run in order and every step belongs to a real phase.
const order = PHASES.map((p) => p.id);
let last = -1;
for (const s of CHAIN) { const i = order.indexOf(s.phase); assert.ok(i >= last, `${s.id} is out of phase order`); last = i; }
// Every step points at a real page, and every touch-point page exists in the menu.
const pages = new Set(allNavItems.map((i) => i.href));
for (const s of CHAIN) { assert.ok(pages.has(s.tab.href), `${s.id} links to ${s.tab.href}`); for (const p of s.pages) assert.ok(pages.has(p), `${s.id} touch point ${p}`); }
// Neighbours, touch points and guidance.
assert.equal(neighbours(CHAIN[0]!.id).prev, null);
assert.equal(neighbours(CHAIN.at(-1)!.id).next, null);
assert.equal(neighbours('order-intake').prev?.id, 'rfq-quoting');
assert.deepEqual(stepsForPath('/dashboard/orders').map((s) => s.id), ['order-intake']);
assert.equal(stepsForPath('/dashboard/rfqs/abc')[0]?.id, 'rfq-quoting');
assert.equal(stepsForPath('/dashboard/payroll').length, 0);
const counts: ChainCounts = { 'crm-follow-up': { waiting: 2, urgent: 0 }, 'order-processing': { waiting: 1, urgent: 0 }, 'export-shield': { waiting: 3, urgent: 1 } };
const g = guidanceFrom(counts);
assert.deepEqual(g.map((x) => x.stepId), ['export-shield', 'crm-follow-up', 'order-processing'], 'urgent first, then chain order');
assert.deepEqual(guidanceFrom({}), []);

async function withDb() {
  if (!process.env.DATABASE_URL) return;
  const { getDb } = await import('../../src/db/client');
  const { orders, teamTasks } = await import('../../src/db/schema');
  const { eq, like } = await import('drizzle-orm');
  const { chainCounts } = await import('../../src/lib/agents/chainStatus');
  const { runHandoffs } = await import('../../src/lib/agents/handoffs');
  const db = getDb();
  await db.delete(teamTasks).where(like(teamTasks.source, 'handoff-ship:%'));
  await db.delete(orders).where(like(orders.orderNumber, 'QA-CHAIN-%'));
  const [o] = await db.insert(orders).values({ orderNumber: 'QA-CHAIN-1', status: 'ready_to_ship', customerName: 'QA Customer' }).returning();
  const c = await chainCounts();
  assert.ok(c['shipping-processing']!.waiting >= 1, 'a ready order is counted for Shipping Processing');
  for (const s of CHAIN) assert.ok(c[s.id], `${s.id} has a count`);
  const first = await runHandoffs();
  assert.ok(first.created >= 1, 'the ready order makes a task for operations');
  const tasks = await db.select().from(teamTasks).where(eq(teamTasks.source, `handoff-ship:${o!.id}`));
  assert.equal(tasks.length, 1);
  assert.equal(tasks[0]!.toDepartment, 'operations');
  const second = await runHandoffs();
  assert.equal(second.created, 0, 'running the hand-offs again makes no second task');
  await db.delete(teamTasks).where(like(teamTasks.source, 'handoff-ship:%'));
  await db.delete(orders).where(eq(orders.id, o!.id));
  console.log('chain (database): ok');
  process.exit(0);
}
withDb().then(() => console.log('chain: ok')).catch((e) => { console.error(e); process.exit(1); });
