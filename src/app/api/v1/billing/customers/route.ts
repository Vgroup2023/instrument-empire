import { NextRequest, NextResponse } from 'next/server';
import { keyed } from '@/lib/apikeys/gateway';
import { createCustomer, listCustomers, listCustomersPage, type CreateCustomerInput } from '@/lib/accounting/customers';
import { parsePaging } from '@/lib/paging';
import { readJson } from '@/lib/http';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export const GET = keyed('billing:read', async (request: NextRequest) => {
  const paging = parsePaging(request.nextUrl.searchParams);
  if (paging) {
    const { items, total } = await listCustomersPage(paging.limit, paging.offset);
    return NextResponse.json({ customers: items, total });
  }
  return NextResponse.json({ customers: await listCustomers() });
});

export const POST = keyed('billing:write', async (request: NextRequest) => {
  const body = (await readJson(request)) as unknown as CreateCustomerInput;
  return NextResponse.json({ customer: await createCustomer(body) }, { status: 201 });
});
