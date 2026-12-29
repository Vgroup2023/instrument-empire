import { guarded } from '@/lib/tenancy/guard';
import { NextResponse } from 'next/server';
import { apiErrorResponse } from '@/lib/apiError';
import { createLinkToken } from '@/lib/banking/service';
import { getCurrentUser } from '@/lib/auth/current';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

async function handlePOST() {
  try {
    const me = await getCurrentUser();
    return NextResponse.json(await createLinkToken(me?.id ?? 'shared-session'));
  } catch (err) {
    return apiErrorResponse(err);
  }
}

export const POST = guarded({ resource: 'banking', method: 'POST' }, handlePOST);
