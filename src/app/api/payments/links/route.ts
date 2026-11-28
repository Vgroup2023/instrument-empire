import { guarded } from '@/lib/tenancy/guard';
import { NextRequest, NextResponse } from 'next/server';
import { createPaymentLink, listPaymentLinks, type CreatePaymentLinkInput } from '@/lib/quickbooks/payments';
import { apiErrorResponse } from '@/lib/apiError';
import { readJson } from '@/lib/http';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

async function handleGET() {
  try {
    const links = await listPaymentLinks();
    return NextResponse.json({ links });
  } catch (err) {
    return apiErrorResponse(err);
  }
}

async function handlePOST(request: NextRequest) {
  try {
    const body = (await readJson(request)) as unknown as CreatePaymentLinkInput;
    const link = await createPaymentLink(body);
    return NextResponse.json({ link });
  } catch (err) {
    return apiErrorResponse(err);
  }
}

export const GET = guarded({ resource: 'payment', method: 'GET' }, handleGET);
export const POST = guarded({ resource: 'payment', method: 'POST' }, handlePOST);
