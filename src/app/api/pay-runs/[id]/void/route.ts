import { guarded } from '@/lib/tenancy/guard';
import { NextRequest, NextResponse } from 'next/server';
import { voidRun } from '@/lib/payroll/service';
import { apiErrorResponse } from '@/lib/apiError';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

async function handlePOST(_request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    return NextResponse.json({ run: await voidRun((await params).id) });
  } catch (err) {
    return apiErrorResponse(err);
  }
}

export const POST = guarded({ resource: 'payroll', method: 'POST' }, handlePOST);
