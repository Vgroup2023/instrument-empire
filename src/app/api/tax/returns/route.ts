import { guarded } from '@/lib/tenancy/guard';
import { NextRequest, NextResponse } from 'next/server';
import { apiErrorResponse } from '@/lib/apiError';
import { readJson } from '@/lib/http';
import { createTaxReturn, listTaxReturns } from '@/lib/tax/service';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

async function handleGET() {
  try {
    return NextResponse.json({ returns: await listTaxReturns() });
  } catch (err) {
    return apiErrorResponse(err);
  }
}

async function handlePOST(request: NextRequest) {
  try {
    return NextResponse.json({ taxReturn: await createTaxReturn(await readJson(request)) });
  } catch (err) {
    return apiErrorResponse(err);
  }
}

export const GET = guarded({ resource: 'tax', method: 'GET' }, handleGET);
export const POST = guarded({ resource: 'tax', method: 'POST' }, handlePOST);
