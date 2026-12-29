import { guarded } from '@/lib/tenancy/guard';
import { NextRequest, NextResponse } from 'next/server';
import { apiErrorResponse } from '@/lib/apiError';
import { readJson } from '@/lib/http';
import { connectBank, getBankingOverview } from '@/lib/banking/service';
import { getCurrentUser } from '@/lib/auth/current';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

async function handleGET() {
  try {
    return NextResponse.json(await getBankingOverview());
  } catch (err) {
    return apiErrorResponse(err);
  }
}

/** The bank sign-in finished in the browser; the one-time token it produced is swapped here, on the server. */
async function handlePOST(request: NextRequest) {
  try {
    const me = await getCurrentUser();
    return NextResponse.json(await connectBank(await readJson(request), me?.name ?? null));
  } catch (err) {
    return apiErrorResponse(err);
  }
}

export const GET = guarded({ resource: 'banking', method: 'GET' }, handleGET);
export const POST = guarded({ resource: 'banking', method: 'POST' }, handlePOST);
