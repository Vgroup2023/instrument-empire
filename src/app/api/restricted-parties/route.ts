import { guarded } from '@/lib/tenancy/guard';
import { NextRequest, NextResponse } from 'next/server';
import { eq } from 'drizzle-orm';
import { getDb } from '@/db/client';
import { restrictedParties } from '@/db/schema';
import { apiErrorResponse } from '@/lib/apiError';
import { readJson } from '@/lib/http';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** Bulk add: one party name per line. */
async function handlePOST(request: NextRequest) {
  try {
    const body = (await readJson(request)) as unknown as { names?: string; listName?: string };
    const names = [...new Set((body.names ?? '').split('\n').map((n) => n.trim()).filter(Boolean))];
    if (!names.length) return NextResponse.json({ error: 'Enter at least one name.' }, { status: 400 });
    await getDb()
      .insert(restrictedParties)
      .values(names.map((name) => ({ name, listName: body.listName?.trim() || 'Internal' })));
    return NextResponse.json({ added: names.length });
  } catch (err) {
    return apiErrorResponse(err);
  }
}

async function handleDELETE(request: NextRequest) {
  try {
    const id = new URL(request.url).searchParams.get('id');
    if (!id) return NextResponse.json({ error: 'id is required.' }, { status: 400 });
    await getDb().delete(restrictedParties).where(eq(restrictedParties.id, id));
    return NextResponse.json({ ok: true });
  } catch (err) {
    return apiErrorResponse(err);
  }
}

export const POST = guarded({ resource: 'shipment', method: 'POST' }, handlePOST);
export const DELETE = guarded({ resource: 'shipment', method: 'DELETE' }, handleDELETE);
