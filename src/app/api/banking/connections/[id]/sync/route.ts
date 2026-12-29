import { guarded } from '@/lib/tenancy/guard';
import { NextRequest, NextResponse } from 'next/server';
import { apiErrorResponse } from '@/lib/apiError';
import { syncConnection } from '@/lib/banking/service';
import { uuid } from '@/lib/validation';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 60;

async function handlePOST(_request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    return NextResponse.json(await syncConnection(uuid((await params).id, 'Connection')));
  } catch (err) {
    return apiErrorResponse(err);
  }
}

export const POST = guarded({ resource: 'banking', method: 'POST' }, handlePOST);
