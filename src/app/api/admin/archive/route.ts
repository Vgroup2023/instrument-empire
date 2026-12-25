import { NextRequest, NextResponse } from 'next/server';
import { guarded } from '@/lib/tenancy/guard';
import { getTenantContext } from '@/lib/tenancy/context';
import { audit, clientIp } from '@/lib/tenancy/audit';
import { getDb } from '@/db/client';
import { apiErrorResponse } from '@/lib/apiError';
import { readOptionalJson } from '@/lib/http';
import { createArchive } from '@/lib/retention/service';
import { oneOf } from '@/lib/validation';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * { destination: "download" | "cloud" }. "download" answers with the archive file itself (keep it somewhere safe);
 * "cloud" saves it in the project's private storage and answers with its entry in the archive list.
 */
async function handlePOST(request: NextRequest) {
  try {
    const ctx = await getTenantContext();
    if (!ctx) return NextResponse.json({ error: 'Sign in required.' }, { status: 401 });
    const destination = oneOf((await readOptionalJson(request)).destination ?? 'download', 'Destination', ['download', 'cloud'] as const);
    const { record, bytes } = await createArchive({ organizationId: ctx.organizationId, destination, kind: 'manual', by: ctx.user.name || ctx.user.email || null });
    await audit(getDb(), { organizationId: ctx.organizationId, actorId: ctx.user.id ?? null, action: 'archive.created', targetType: 'archive', targetId: record.id, ipAddress: clientIp(request.headers), metadata: { destination, rows: record.totalRows, sha256: record.sha256 } })
      .catch((e) => console.error(JSON.stringify({ audit: 'write-failed', action: 'archive.created', error: String(e) })));
    if (destination === 'cloud') return NextResponse.json({ archive: record });
    return new NextResponse(new Uint8Array(bytes), {
      headers: {
        'Content-Type': 'application/gzip',
        'Content-Disposition': `attachment; filename="records-archive-${record.createdAt.slice(0, 10)}.ndjson.gz"`,
        'X-Archive-Id': record.id,
        'X-Archive-Sha256': record.sha256,
        'Cache-Control': 'no-store',
      },
    });
  } catch (err) {
    return apiErrorResponse(err);
  }
}

export const POST = guarded({ permission: 'org:settings', method: 'POST' }, handlePOST);
