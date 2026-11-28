import { guarded } from '@/lib/tenancy/guard';
import { NextRequest, NextResponse } from 'next/server';
import { deleteInvoicePayment } from '@/lib/accounting/invoices';
import { apiErrorResponse } from '@/lib/apiError';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

async function handleDELETE(_request: NextRequest, { params }: { params: Promise<{ id: string; paymentId: string }> }) {
  try {
    const { id, paymentId } = await params;
    await deleteInvoicePayment(id, paymentId);
    return NextResponse.json({ ok: true });
  } catch (err) {
    return apiErrorResponse(err);
  }
}

export const DELETE = guarded({ resource: 'invoice', method: 'DELETE' }, handleDELETE);
