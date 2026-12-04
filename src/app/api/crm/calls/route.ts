import { guarded } from '@/lib/tenancy/guard';
import { NextResponse } from 'next/server';
import { apiErrorResponse } from '@/lib/apiError';
import { loadCalls } from '@/lib/calls/load';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** The call log: calls on every contact's history, newest first. */
async function handleGET() {
  try {
    return NextResponse.json({ calls: await loadCalls() }, { headers: { 'Cache-Control': 'no-store' } });
  } catch (err) {
    return apiErrorResponse(err);
  }
}

export const GET = guarded({ resource: 'crm', method: 'GET' }, handleGET);
