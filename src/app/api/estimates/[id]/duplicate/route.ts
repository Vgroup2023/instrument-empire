import { guarded } from '@/lib/tenancy/guard';
import { NextResponse } from 'next/server';
import { duplicateEstimate } from '@/lib/accounting/estimates';
import { apiErrorResponse } from '@/lib/apiError';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

async function handlePOST(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await params;
    const estimate = await duplicateEstimate(id);
    return NextResponse.json({ estimate });
  } catch (err) {
    return apiErrorResponse(err);
  }
}

export const POST = guarded({ resource: 'estimate', method: 'POST' }, handlePOST);
