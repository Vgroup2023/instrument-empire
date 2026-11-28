import { guarded } from '@/lib/tenancy/guard';
import { NextResponse } from 'next/server';
import { duplicateBill } from '@/lib/accounting/bills';
import { apiErrorResponse } from '@/lib/apiError';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

async function handlePOST(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await params;
    const bill = await duplicateBill(id);
    return NextResponse.json({ bill });
  } catch (err) {
    return apiErrorResponse(err);
  }
}

export const POST = guarded({ resource: 'bill', method: 'POST' }, handlePOST);
