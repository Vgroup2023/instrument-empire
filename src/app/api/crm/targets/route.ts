import { guarded } from '@/lib/tenancy/guard';
import { NextRequest, NextResponse } from 'next/server';
import { listTargets, setTarget } from '@/lib/crm/service';
import { apiErrorResponse } from '@/lib/apiError';
import { asRecord } from '@/lib/validation';
import { readJsonAsUser } from '@/lib/crm/signedBody';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** ?period=2026-11 → that month's targets. */
async function handleGET(request: NextRequest) {
  try {
    return NextResponse.json({ targets: await listTargets(request.nextUrl.searchParams.get('period') ?? '') });
  } catch (err) {
    return apiErrorResponse(err);
  }
}

/** { period, owner?, amount }: sets (or with no amount, clears) a target. */
async function handlePUT(request: NextRequest) {
  try {
    const body = asRecord(await readJsonAsUser(request));
    const actor = typeof body.actor === 'string' && body.actor.trim() ? body.actor.trim().slice(0, 80) : 'Office team';
    return NextResponse.json({ targets: await setTarget(body, actor) });
  } catch (err) {
    return apiErrorResponse(err);
  }
}

export const GET = guarded({ resource: 'crm', method: 'GET' }, handleGET);
export const PUT = guarded({ resource: 'crm', method: 'PUT' }, handlePUT);
