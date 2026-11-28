import { guarded } from '@/lib/tenancy/guard';
import { NextRequest, NextResponse } from 'next/server';
import { createRun, listRuns } from '@/lib/payroll/service';
import { apiErrorResponse } from '@/lib/apiError';
import { readJson } from '@/lib/http';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

async function handleGET() {
  try {
    return NextResponse.json({ runs: await listRuns() });
  } catch (err) {
    return apiErrorResponse(err);
  }
}

async function handlePOST(request: NextRequest) {
  try {
    return NextResponse.json(await createRun(await readJson(request)));
  } catch (err) {
    return apiErrorResponse(err);
  }
}

export const GET = guarded({ resource: 'payroll', method: 'GET' }, handleGET);
export const POST = guarded({ resource: 'payroll', method: 'POST' }, handlePOST);
