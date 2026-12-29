import { guarded } from '@/lib/tenancy/guard';
import { NextRequest, NextResponse } from 'next/server';
import { apiErrorResponse } from '@/lib/apiError';
import { readJson } from '@/lib/http';
import { updateBankAccount } from '@/lib/banking/service';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

async function handlePATCH(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    await updateBankAccount((await params).id, await readJson(request));
    return NextResponse.json({ ok: true });
  } catch (err) {
    return apiErrorResponse(err);
  }
}

export const PATCH = guarded({ resource: 'banking', method: 'PATCH' }, handlePATCH);
