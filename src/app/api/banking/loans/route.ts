import { guarded } from '@/lib/tenancy/guard';
import { NextRequest, NextResponse } from 'next/server';
import { apiErrorResponse } from '@/lib/apiError';
import { readJson } from '@/lib/http';
import { createLoan, listLoans } from '@/lib/banking/registers';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

async function handleGET() {
  try {
    return NextResponse.json({ loans: await listLoans() });
  } catch (err) {
    return apiErrorResponse(err);
  }
}

async function handlePOST(request: NextRequest) {
  try {
    return NextResponse.json({ loan: await createLoan(await readJson(request)) });
  } catch (err) {
    return apiErrorResponse(err);
  }
}

export const GET = guarded({ resource: 'banking', method: 'GET' }, handleGET);
export const POST = guarded({ resource: 'banking', method: 'POST' }, handlePOST);
