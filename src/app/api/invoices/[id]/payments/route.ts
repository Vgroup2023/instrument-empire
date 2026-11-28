import { guarded } from '@/lib/tenancy/guard';
import { NextRequest, NextResponse } from 'next/server';
import {
  listInvoicePayments,
  recordInvoicePayment,
  type RecordInvoicePaymentInput,
} from '@/lib/accounting/invoices';
import { apiErrorResponse } from '@/lib/apiError';
import { readJson } from '@/lib/http';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

async function handleGET(_request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await params;
    const payments = await listInvoicePayments(id);
    return NextResponse.json({ payments });
  } catch (err) {
    return apiErrorResponse(err);
  }
}

async function handlePOST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await params;
    const body = (await readJson(request)) as unknown as Omit<RecordInvoicePaymentInput, 'invoiceId'>;
    if (!body.amount || !body.depositAccountId) {
      return NextResponse.json({ error: 'An amount and a deposit account are required.' }, { status: 400 });
    }
    const payment = await recordInvoicePayment({ invoiceId: id, ...body });
    return NextResponse.json({ payment });
  } catch (err) {
    return apiErrorResponse(err);
  }
}

export const GET = guarded({ resource: 'invoice', method: 'GET' }, handleGET);
export const POST = guarded({ resource: 'invoice', method: 'POST' }, handlePOST);
