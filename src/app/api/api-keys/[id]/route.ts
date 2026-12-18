import { NextRequest, NextResponse } from 'next/server';
import { guarded } from '@/lib/tenancy/guard';
import { getTenantContext } from '@/lib/tenancy/context';
import { revokeKey } from '@/lib/apikeys/service';
import { apiErrorResponse } from '@/lib/apiError';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

async function handleDELETE(_request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const ctx = await getTenantContext();
    if (!ctx) return NextResponse.json({ error: 'Sign in required.' }, { status: 401 });
    await revokeKey(ctx.organizationId, (await params).id);
    return NextResponse.json({ ok: true });
  } catch (err) {
    return apiErrorResponse(err);
  }
}

export const DELETE = guarded({ permission: 'integration:manage', method: 'DELETE' }, handleDELETE);
