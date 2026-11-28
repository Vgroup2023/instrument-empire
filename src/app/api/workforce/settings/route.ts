import { guarded } from '@/lib/tenancy/guard';
import { NextRequest, NextResponse } from 'next/server';
import { getSettings, saveSettings } from '@/lib/workforce/service';
import { apiErrorResponse } from '@/lib/apiError';
import { readJson } from '@/lib/http';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

async function handleGET() {
  try {
    return NextResponse.json({ settings: await getSettings() });
  } catch (err) {
    return apiErrorResponse(err);
  }
}

async function handlePUT(request: NextRequest) {
  try {
    return NextResponse.json({ settings: await saveSettings(await readJson(request)) });
  } catch (err) {
    return apiErrorResponse(err);
  }
}

export const GET = guarded({ resource: 'time', method: 'GET' }, handleGET);
export const PUT = guarded({ resource: 'time', method: 'PUT' }, handlePUT);
