import { guarded } from '@/lib/tenancy/guard';
import { NextRequest, NextResponse } from 'next/server';
import { createMilestoneInvoicePlan, type CreateMilestonePlanInput } from '@/lib/accounting/invoices';
import { apiErrorResponse } from '@/lib/apiError';
import { readJson } from '@/lib/http';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

async function handlePOST(request: NextRequest) {
  try {
    const body = (await readJson(request)) as unknown as CreateMilestonePlanInput;
    const invoices = await createMilestoneInvoicePlan(body);
    return NextResponse.json({ invoices });
  } catch (err) {
    return apiErrorResponse(err);
  }
}

export const POST = guarded({ resource: 'invoice', method: 'POST' }, handlePOST);
