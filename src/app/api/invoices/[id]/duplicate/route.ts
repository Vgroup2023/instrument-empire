import { guarded } from '@/lib/tenancy/guard';
import { NextResponse } from 'next/server';
import { duplicateInvoice } from '@/lib/accounting/invoices';
import { apiErrorResponse } from '@/lib/apiError';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

async function handlePOST(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await params;
    const invoice = await duplicateInvoice(id);
    return NextResponse.json({ invoice });
  } catch (err) {
    return apiErrorResponse(err);
  }
}

export const POST = guarded({ resource: 'invoice', method: 'POST' }, handlePOST);
