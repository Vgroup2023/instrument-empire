import { guarded } from '@/lib/tenancy/guard';
import { NextResponse } from 'next/server';
import { listIncomeAccounts } from '@/lib/accounting/products';
import { apiErrorResponse } from '@/lib/apiError';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

async function handleGET() {
  try {
    const accounts = await listIncomeAccounts();
    return NextResponse.json({ accounts });
  } catch (err) {
    return apiErrorResponse(err);
  }
}

export const GET = guarded({ resource: 'product', method: 'GET' }, handleGET);
