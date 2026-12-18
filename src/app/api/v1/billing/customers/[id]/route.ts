import { NextRequest, NextResponse } from 'next/server';
import { keyed } from '@/lib/apikeys/gateway';
import { getCustomer, updateCustomer, type UpdateCustomerInput } from '@/lib/accounting/customers';
import { readJson } from '@/lib/http';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
type Ctx = { params: Promise<{ id: string }> };

export const GET = keyed('billing:read', async (_r: NextRequest, { params }: Ctx) => NextResponse.json({ customer: await getCustomer((await params).id) }));

export const PATCH = keyed('billing:write', async (request: NextRequest, { params }: Ctx) => {
  const body = (await readJson(request)) as unknown as Omit<UpdateCustomerInput, 'id'>;
  return NextResponse.json({ customer: await updateCustomer({ id: (await params).id, ...body }) });
});
