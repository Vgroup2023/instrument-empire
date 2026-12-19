import { NextRequest, NextResponse } from 'next/server';
import { keyed } from '@/lib/apikeys/gateway';
import { upsertCustomsInvoice, type CustomsInvoiceInput } from '@/lib/accounting/customs';
import { readJson } from '@/lib/http';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * An ACE brokerage invoice: the importer, the entry, and a list of charges. Duties, taxes, government fees and advances
 * post to the "Customs duties & fees clearing" liability account; the brokerage's own fees post to income. Sending the
 * same invoiceNumber again updates that invoice (201 when it was made, 200 when it was updated).
 */
export const POST = keyed('billing:write', async (request: NextRequest) => {
  const body = (await readJson(request)) as unknown as CustomsInvoiceInput;
  const { invoice, created } = await upsertCustomsInvoice(body);
  return NextResponse.json({ invoice, created }, { status: created ? 201 : 200 });
});
