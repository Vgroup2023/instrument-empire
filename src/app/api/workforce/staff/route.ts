import { guarded } from '@/lib/tenancy/guard';
import { NextResponse } from 'next/server';
import { listStaff } from '@/lib/workforce/service';
import { apiErrorResponse } from '@/lib/apiError';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

async function handleGET() {
  try {
    return NextResponse.json({ staff: await listStaff() });
  } catch (err) {
    return apiErrorResponse(err);
  }
}

export const GET = guarded({ resource: 'time', method: 'GET' }, handleGET);
