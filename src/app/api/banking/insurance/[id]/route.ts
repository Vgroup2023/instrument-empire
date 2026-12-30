import { guarded } from '@/lib/tenancy/guard';
import { NextRequest, NextResponse } from 'next/server';
import { apiErrorResponse } from '@/lib/apiError';
import { readJson } from '@/lib/http';
import { deletePolicy, updatePolicy } from '@/lib/banking/registers';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

async function handlePATCH(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    return NextResponse.json({ policy: await updatePolicy((await params).id, await readJson(request)) });
  } catch (err) {
    return apiErrorResponse(err);
  }
}

async function handleDELETE(_request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    await deletePolicy((await params).id);
    return NextResponse.json({ ok: true });
  } catch (err) {
    return apiErrorResponse(err);
  }
}

export const PATCH = guarded({ resource: 'banking', method: 'PATCH' }, handlePATCH);
export const DELETE = guarded({ resource: 'banking', method: 'DELETE' }, handleDELETE);
