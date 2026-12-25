import { NextRequest, NextResponse } from 'next/server';
import { guarded } from '@/lib/tenancy/guard';
import { getTenantContext } from '@/lib/tenancy/context';
import { audit, clientIp } from '@/lib/tenancy/audit';
import { getDb } from '@/db/client';
import { apiErrorResponse } from '@/lib/apiError';
import { readJson } from '@/lib/http';
import { storageConfigured } from '@/lib/files/storage';
import { databaseKind, getPolicy, listArchives, oldestRecords, setRetentionYears } from '@/lib/retention/service';
import { MAX_YEARS, MIN_YEARS } from '@/lib/retention/policy';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

async function handleGET() {
  try {
    const [policy, archives, oldest] = await Promise.all([getPolicy(), listArchives(), oldestRecords()]);
    return NextResponse.json({ policy, minYears: MIN_YEARS, maxYears: MAX_YEARS, archives, oldest, database: databaseKind(), cloudStorage: storageConfigured() });
  } catch (err) {
    return apiErrorResponse(err);
  }
}

/** { years: 7 | 8 | 9 | 10 } */
async function handlePUT(request: NextRequest) {
  try {
    const ctx = await getTenantContext();
    if (!ctx) return NextResponse.json({ error: 'Sign in required.' }, { status: 401 });
    const before = (await getPolicy()).years;
    const years = await setRetentionYears((await readJson(request)).years, ctx.user.name || ctx.user.email || null);
    await audit(getDb(), { organizationId: ctx.organizationId, actorId: ctx.user.id ?? null, action: 'retention.changed', targetType: 'retention', ipAddress: clientIp(request.headers), metadata: { from: before, to: years } })
      .catch((e) => console.error(JSON.stringify({ audit: 'write-failed', action: 'retention.changed', error: String(e) })));
    return NextResponse.json({ years });
  } catch (err) {
    return apiErrorResponse(err);
  }
}

export const GET = guarded({ permission: 'org:settings', method: 'GET' }, handleGET);
export const PUT = guarded({ permission: 'org:settings', method: 'PUT' }, handlePUT);
