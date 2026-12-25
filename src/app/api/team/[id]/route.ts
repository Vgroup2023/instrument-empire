import { NextRequest, NextResponse } from 'next/server';
import { getUser, removeInvitation, removeMember, updateUser } from '@/lib/auth/service';
import { getCurrentUser } from '@/lib/auth/current';
import { apiErrorResponse } from '@/lib/apiError';
import { readJson } from '@/lib/http';
import { guarded } from '@/lib/tenancy/guard';
import { changeContext } from '@/lib/tenancy/change';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** { name?, role?, departments?, status?: "active" | "disabled" }. */
async function handlePATCH(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const me = await getCurrentUser();
    if (!me || me.legacy) return NextResponse.json({ error: me ? 'Create your own owner account first.' : 'Unauthorized' }, { status: me ? 409 : 401 });
    const { id } = await params;
    return NextResponse.json({ user: await updateUser(me, id, await readJson(request), await changeContext(request)) });
  } catch (err) {
    return apiErrorResponse(err);
  }
}

/**
 * Cancels an invitation nobody accepted, or (for anyone else) removes the person from this organization for good.
 * Optional body for a removal: { reassignTo } hands their open tasks to someone else.
 */
async function handleDELETE(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const me = await getCurrentUser();
    if (!me || me.legacy) return NextResponse.json({ error: me ? 'Create your own owner account first.' : 'Unauthorized' }, { status: me ? 409 : 401 });
    const { id } = await params;
    const ctx = await changeContext(request);
    const person = await getUser(id);
    if (person?.status === 'invited') {
      await removeInvitation(me, id, ctx);
      return NextResponse.json({ ok: true });
    }
    const body = request.headers.get('content-length') === '0' || !request.headers.get('content-type') ? {} : await readJson(request).catch(() => ({}));
    if (!ctx) return NextResponse.json({ error: 'Sign in to an organization first.' }, { status: 409 });
    return NextResponse.json({ ok: true, ...(await removeMember(me, id, body, ctx)) });
  } catch (err) {
    return apiErrorResponse(err);
  }
}

export const PATCH = guarded({ permission: 'member:role_change', method: 'PATCH' }, handlePATCH);
export const DELETE = guarded({ permission: 'member:remove', method: 'DELETE' }, handleDELETE);
