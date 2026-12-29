import { guarded } from '@/lib/tenancy/guard';
import { NextRequest, NextResponse } from 'next/server';
import { apiErrorResponse } from '@/lib/apiError';
import { disconnectBank } from '@/lib/banking/service';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

async function handleDELETE(_request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    await disconnectBank((await params).id);
    return NextResponse.json({ ok: true });
  } catch (err) {
    return apiErrorResponse(err);
  }
}

export const DELETE = guarded({ resource: 'banking', method: 'DELETE' }, handleDELETE);
