import { NextRequest, NextResponse } from 'next/server';
import { guarded } from '@/lib/tenancy/guard';
import { getTenantContext } from '@/lib/tenancy/context';
import { revokeKey } from '@/lib/apikeys/service';
import { apiErrorResponse } from '@/lib/apiError';
import { audit, clientIp } from '@/lib/tenancy/audit';
import { getDb } from '@/db/client';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

async function handleDELETE(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const ctx = await getTenantContext();
    if (!ctx) return NextResponse.json({ error: 'Sign in required.' }, { status: 401 });
    const { id } = await params;
    await revokeKey(ctx.organizationId, id);
    await audit(getDb(), { organizationId: ctx.organizationId, actorId: ctx.user.id ?? null, action: 'api_key.revoked', targetType: 'api_key', targetId: id, ipAddress: clientIp(request.headers) }).catch((e) => console.error(JSON.stringify({ audit: 'write-failed', action: 'api_key.revoked', error: String(e) })));
    return NextResponse.json({ ok: true });
  } catch (err) {
    return apiErrorResponse(err);
  }
}

export const DELETE = guarded({ permission: 'integration:manage', method: 'DELETE' }, handleDELETE);
