import { NextRequest, NextResponse } from 'next/server';
import { keyed } from '@/lib/apikeys/gateway';
import { createInvoice, listInvoices, listInvoicesPage, type CreateInvoiceInput } from '@/lib/accounting/invoices';
import { parsePaging } from '@/lib/paging';
import { readJson } from '@/lib/http';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export const GET = keyed('billing:read', async (request: NextRequest) => {
  const paging = parsePaging(request.nextUrl.searchParams);
  if (paging) {
    const { items, total } = await listInvoicesPage(paging.limit, paging.offset);
    return NextResponse.json({ invoices: items, total });
  }
  return NextResponse.json({ invoices: await listInvoices() });
});

export const POST = keyed('billing:write', async (request: NextRequest) => {
  const body = (await readJson(request)) as unknown as CreateInvoiceInput;
  if (!body.customerId || !body.lines?.length) return NextResponse.json({ error: 'A customer and at least one line item are required.' }, { status: 400 });
  return NextResponse.json({ invoice: await createInvoice(body) }, { status: 201 });
});
