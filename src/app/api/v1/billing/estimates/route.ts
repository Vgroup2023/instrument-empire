import { NextRequest, NextResponse } from 'next/server';
import { keyed } from '@/lib/apikeys/gateway';
import { createEstimate, listEstimates, type CreateEstimateInput } from '@/lib/accounting/estimates';
import { readJson } from '@/lib/http';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export const GET = keyed('billing:read', async () => NextResponse.json({ estimates: await listEstimates() }));

export const POST = keyed('billing:write', async (request: NextRequest) => {
  const body = (await readJson(request)) as unknown as CreateEstimateInput;
  return NextResponse.json({ estimate: await createEstimate(body) }, { status: 201 });
});
