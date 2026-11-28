import { guarded } from '@/lib/tenancy/guard';
import { NextResponse } from 'next/server';
import { setupPayrollAccounts } from '@/lib/payroll/service';
import { apiErrorResponse } from '@/lib/apiError';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

async function handlePOST() {
  try {
    return NextResponse.json({ settings: await setupPayrollAccounts() });
  } catch (err) {
    return apiErrorResponse(err);
  }
}

export const POST = guarded({ resource: 'payroll', method: 'POST' }, handlePOST);
