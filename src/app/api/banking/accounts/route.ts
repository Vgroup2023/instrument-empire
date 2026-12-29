import { guarded } from '@/lib/tenancy/guard';
import { NextRequest, NextResponse } from 'next/server';
import { apiErrorResponse } from '@/lib/apiError';
import { readJson } from '@/lib/http';
import { addManualAccount } from '@/lib/banking/service';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

async function handlePOST(request: NextRequest) {
  try {
    return NextResponse.json({ account: await addManualAccount(await readJson(request)) });
  } catch (err) {
    return apiErrorResponse(err);
  }
}

export const POST = guarded({ resource: 'banking', method: 'POST' }, handlePOST);
