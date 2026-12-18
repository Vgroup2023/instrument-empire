import { NextRequest, NextResponse } from 'next/server';
import { keyed } from '@/lib/apikeys/gateway';
import { deleteInvoice, getInvoice, updateInvoice, type UpdateInvoiceInput } from '@/lib/accounting/invoices';
import { readJson } from '@/lib/http';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
type Ctx = { params: Promise<{ id: string }> };

export const GET = keyed('billing:read', async (_r: NextRequest, { params }: Ctx) => NextResponse.json({ invoice: await getInvoice((await params).id) }));

export const PATCH = keyed('billing:write', async (request: NextRequest, { params }: Ctx) => {
  const body = (await readJson(request)) as unknown as Omit<UpdateInvoiceInput, 'id'>;
  return NextResponse.json({ invoice: await updateInvoice({ id: (await params).id, ...body }) });
});

export const DELETE = keyed('billing:write', async (_r: NextRequest, { params }: Ctx) => {
  await deleteInvoice((await params).id);
  return NextResponse.json({ ok: true });
});
