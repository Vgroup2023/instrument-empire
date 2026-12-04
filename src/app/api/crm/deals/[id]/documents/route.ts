import { guarded } from '@/lib/tenancy/guard';
import { NextRequest, NextResponse } from 'next/server';
import { sql } from 'drizzle-orm';
import { getDb } from '@/db/client';
import { apiErrorResponse } from '@/lib/apiError';
import { NotFoundError, uuid } from '@/lib/validation';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** The estimates and invoices on a deal's customer, with the invoice made when the deal was won, so a deal shows its paperwork. */
async function handleGET(_request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const id = uuid((await params).id, 'Deal');
    const db = getDb();
    const [deal] = (await db.execute(sql`select id, customer_id, invoice_id from crm_deals where id = ${id}`)) as unknown as { id: string; customer_id: string | null; invoice_id: string | null }[];
    if (!deal) throw new NotFoundError('Deal not found.');
    if (!deal.customer_id && !deal.invoice_id) return NextResponse.json({ documents: [] });
    const rows = (await db.execute(sql`
      select * from (
        select 'invoice' as kind, i.id, i.doc_number, i.txn_date::text as date, i.due_date::text as due,
               coalesce((select sum(amount) from invoice_lines l where l.invoice_id = i.id), 0)::float as total,
               coalesce((select sum(amount) from invoice_payments p where p.invoice_id = i.id), 0)::float as paid,
               null::text as status, (i.id = ${deal.invoice_id}::uuid) as from_deal
        from invoices i where i.customer_id = ${deal.customer_id}::uuid or i.id = ${deal.invoice_id}::uuid
        union all
        select 'estimate', e.id, e.doc_number, e.txn_date::text, e.expiration_date::text,
               coalesce((select sum(amount) from estimate_lines l where l.estimate_id = e.id), 0)::float, 0::float,
               e.status::text, false
        from estimates e where e.customer_id = ${deal.customer_id}::uuid
      ) d order by date desc limit 30`)) as unknown as { kind: string; id: string; doc_number: string | null; date: string; due: string | null; total: number; paid: number; status: string | null; from_deal: boolean }[];
    return NextResponse.json({ documents: rows.map((r) => ({ kind: r.kind, id: r.id, number: r.doc_number, date: r.date, due: r.due, total: r.total, paid: r.paid, status: r.status, fromDeal: r.from_deal })) });
  } catch (err) {
    return apiErrorResponse(err);
  }
}

export const GET = guarded({ resource: 'crm', method: 'GET' }, handleGET);
