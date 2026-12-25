import { NextRequest, NextResponse } from 'next/server';
import { guarded } from '@/lib/tenancy/guard';
import { getTenantContext } from '@/lib/tenancy/context';
import { createKey, listKeys } from '@/lib/apikeys/service';
import { apiErrorResponse } from '@/lib/apiError';
import { readJson } from '@/lib/http';
import { audit, clientIp } from '@/lib/tenancy/audit';
import { getDb } from '@/db/client';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

async function handleGET() {
  try {
    const ctx = await getTenantContext();
    if (!ctx) return NextResponse.json({ error: 'Sign in required.' }, { status: 401 });
    return NextResponse.json({ keys: await listKeys(ctx.organizationId) });
  } catch (err) {
    return apiErrorResponse(err);
  }
}

/** { name, scopes? }: makes a key. The key itself is in this response only. */
async function handlePOST(request: NextRequest) {
  try {
    const ctx = await getTenantContext();
    if (!ctx) return NextResponse.json({ error: 'Sign in required.' }, { status: 401 });
    const body = await readJson(request);
    const made = await createKey(ctx.organizationId, ctx.user.id ?? null, { name: body.name, scopes: body.scopes });
    // The key itself is never written down: only its name, prefix and permissions.
    await audit(getDb(), { organizationId: ctx.organizationId, actorId: ctx.user.id ?? null, action: 'api_key.created', targetType: 'api_key', targetId: made.info.id, ipAddress: clientIp(request.headers), metadata: { name: made.info.name, prefix: made.info.prefix, scopes: made.info.scopes } }).catch((e) => console.error(JSON.stringify({ audit: 'write-failed', action: 'api_key.created', error: String(e) })));
    return NextResponse.json({ key: made.key, info: made.info }, { headers: { 'Cache-Control': 'no-store' } });
  } catch (err) {
    return apiErrorResponse(err);
  }
}

export const GET = guarded({ permission: 'integration:manage', method: 'GET' }, handleGET);
export const POST = guarded({ permission: 'integration:manage', method: 'POST' }, handlePOST);
