import { guarded } from '@/lib/tenancy/guard';
import { NextResponse } from 'next/server';
import { listPayProfiles } from '@/lib/payroll/service';
import { apiErrorResponse } from '@/lib/apiError';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

async function handleGET() {
  try {
    return NextResponse.json({ profiles: await listPayProfiles() });
  } catch (err) {
    return apiErrorResponse(err);
  }
}

export const GET = guarded({ resource: 'payroll', method: 'GET' }, handleGET);
