import { sql } from 'drizzle-orm';
import { getDb } from '@/db/client';
import { createSystemTask } from '@/lib/team/tasks';

/**
 * The hand-offs between steps of the agent chain that no single agent owns. Each one makes a task for the next team once, so the
 * work cannot fall in the gap between two agents. `source` keeps the same event from making a second task.
 */
export async function runHandoffs(): Promise<{ created: number }> {
  const db = getDb();
  const count = async () => Number((((await db.execute(sql`select count(*)::int as n from team_tasks where source like 'handoff-%'`).catch(() => [])) as unknown as { n: number }[])[0]?.n) ?? 0);
  const before = await count();
  const make = (t: Parameters<typeof createSystemTask>[1]) => createSystemTask(db, t);

  // Quote approved, but no estimate made from it yet: sales has to send it.
  const rfqs = (await db.execute(sql`select id, rfq_number, customer_name from rfqs where status = 'approved' and estimate_id is null limit 50`).catch(() => [])) as unknown as { id: string; rfq_number: string; customer_name: string }[];
  for (const r of rfqs) await make({ source: `handoff-quote:${r.id}`, title: `Send the approved quote ${r.rfq_number}`, detail: `${r.customer_name}'s quote was approved. Turn it into an estimate and send it.`, toDepartment: 'sales', href: `/dashboard/rfqs/${r.id}`, fromName: 'Quoting estimator' });

  // Order is ready to ship: operations has to ship it and record the tracking.
  const orders = (await db.execute(sql`select id, order_number, customer_name from orders where status = 'ready_to_ship' limit 50`).catch(() => [])) as unknown as { id: string; order_number: string; customer_name: string | null }[];
  for (const o of orders) await make({ source: `handoff-ship:${o.id}`, title: `Ship order ${o.order_number}`, detail: `${o.customer_name ?? 'The customer'}'s order passed credit and stock. Ship it and record the carrier and tracking.`, toDepartment: 'operations', href: '/dashboard/orders', fromName: 'Shipping Processing' });

  // A delivered file with no invoice: finance has to bill it.
  const delivered = (await db.execute(sql`select id, reference from shipments where status <> 'cancelled' and delivered_at is not null and invoiced_at is null limit 50`).catch(() => [])) as unknown as { id: string; reference: string }[];
  for (const s of delivered) await make({ source: `handoff-invoice:${s.id}`, title: `Invoice delivered file ${s.reference}`, detail: 'The file was delivered and has not been invoiced. Create the invoice and send it.', toDepartment: 'finance', href: `/dashboard/shipments/${s.id}`, fromName: 'BillBot' });

  return { created: Math.max(0, (await count()) - before) };
}
