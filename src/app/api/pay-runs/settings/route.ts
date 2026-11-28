import { guarded } from '@/lib/tenancy/guard';
import { NextRequest, NextResponse } from 'next/server';
import { getPaySettings, savePaySettings } from '@/lib/payroll/service';
import { apiErrorResponse } from '@/lib/apiError';
import { readJson } from '@/lib/http';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

async function handleGET() {
  try {
    return NextResponse.json({ settings: await getPaySettings() });
  } catch (err) {
    return apiErrorResponse(err);
  }
}

async function handlePUT(request: NextRequest) {
  try {
    return NextResponse.json({ settings: await savePaySettings(await readJson(request)) });
  } catch (err) {
    return apiErrorResponse(err);
  }
}

export const GET = guarded({ resource: 'payroll', method: 'GET' }, handleGET);
export const PUT = guarded({ resource: 'payroll', method: 'PUT' }, handlePUT);
