import { guarded } from '@/lib/tenancy/guard';
import { NextResponse } from 'next/server';
import { apiErrorResponse } from '@/lib/apiError';
import { approveConfident } from '@/lib/bookkeeping/service';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 26;

async function handlePOST() {
  try {
    return NextResponse.json({ result: await approveConfident() });
  } catch (err) {
    return apiErrorResponse(err);
  }
}

export const POST = guarded({ resource: 'bookkeeping', method: 'POST' }, handlePOST);
