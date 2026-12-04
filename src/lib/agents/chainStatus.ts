import { sql } from 'drizzle-orm';
import { getDb } from '@/db/client';
import { CHAIN, type ChainCounts, type StepCount } from './chain';

const one = async (q: Promise<unknown>): Promise<number> => {
  try {
    const rows = (await q) as { n: string | number }[];
    return Number(rows[0]?.n ?? 0);
  } catch {
    // A count that cannot be read counts as nothing waiting; the page must still load.
    return 0;
  }
};

/** How much each step of the agent chain has waiting for a person right now. */
export async function chainCounts(): Promise<ChainCounts> {
  const db = getDb();
  const c: ChainCounts = {};
  const set = (id: string, waiting: number, urgent = 0) => { c[id] = { waiting, urgent } as StepCount; };

  const [drafts, alertsInbound, quiet, rfq, review, escalated, hold, ready, alertsFailed, findingRows] = await Promise.all([
    one(db.execute(sql`select count(*)::int as n from crm_drafts where status = 'pending'`)),
    one(db.execute(sql`select count(*)::int as n from crm_alerts where kind in ('complaint','hot_lead','meeting_request') and status <> 'sent'`)),
    one(db.execute(sql`select count(*)::int as n from crm_deals where closed_at is null and stage in ('qualified','proposal','negotiation') and updated_at < now() - interval '14 days'`)),
    one(db.execute(sql`select count(*)::int as n from rfqs where status = 'estimator_review'`)),
    one(db.execute(sql`select count(*)::int as n from orders where status = 'needs_review'`)),
    one(db.execute(sql`select count(*)::int as n from service_messages where status in ('escalated','awaiting_approval')`)),
    one(db.execute(sql`select count(*)::int as n from orders where status = 'on_hold'`)),
    one(db.execute(sql`select count(*)::int as n from orders where status = 'ready_to_ship'`)),
    one(db.execute(sql`select count(*)::int as n from crm_alerts where status in ('failed','no_channel')`)),
    db.execute(sql`select agent, count(*)::int as n, count(*) filter (where severity in ('critical','high'))::int as urgent from agent_findings where status = 'open' group by agent`).catch(() => []),
  ]);

  set('crm-inbox', alertsInbound);
  set('crm-follow-up', drafts);
  set('crm-pipeline', quiet);
  set('rfq-quoting', rfq);
  set('order-intake', review);
  set('customer-service', escalated);
  set('order-processing', hold);
  set('shipping-processing', ready);
  set('crm-alerts', alertsFailed);
  for (const r of findingRows as unknown as { agent: string; n: number; urgent: number }[]) set(r.agent, Number(r.n), Number(r.urgent));
  for (const s of CHAIN) if (!c[s.id]) set(s.id, 0);
  return c;
}
