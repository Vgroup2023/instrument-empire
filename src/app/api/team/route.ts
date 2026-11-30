import { NextRequest, NextResponse } from 'next/server';
import { inviteUser, listUsers } from '@/lib/auth/service';
import { getCurrentUser } from '@/lib/auth/current';

import { sendInviteEmail, inviteLink } from '@/lib/auth/invite';
import { apiErrorResponse } from '@/lib/apiError';
import { readJson } from '@/lib/http';
import { guarded } from '@/lib/tenancy/guard';
import { changeContext } from '@/lib/tenancy/change';
import { getTenantContext } from '@/lib/tenancy/context';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

async function handleGET() {
  try {
    const me = await getCurrentUser();
    if (!me) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    const all = await listUsers((await getTenantContext())?.organizationId);
    // A department manager sees only people in their own departments.
    const visible = me.role === 'manager' ? all.filter((u) => u.departments.some((d) => me.departments.includes(d))) : all;
    return NextResponse.json({ users: visible });
  } catch (err) {
    return apiErrorResponse(err);
  }
}

/** { name, email, role, departments }: adds a person and returns their invitation link (and emails it when email is set up). */
async function handlePOST(request: NextRequest) {
  try {
    const me = await getCurrentUser();
    if (!me) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    if (me.legacy) return NextResponse.json({ error: 'Create your own owner account first (the box at the top of this page), then add people.' }, { status: 409 });
    const result = await inviteUser({ ...me, name: me.name }, await readJson(request), await changeContext(request));
    if (result.kind === 'added') return NextResponse.json({ user: result.user, added: true });
    const link = inviteLink(request, result.token);
    const emailed = await sendInviteEmail(result.user.email, result.user.name, me.name, link, result.kind);
    return NextResponse.json({ user: result.user, link, emailed, expiresAt: result.expiresAt });
  } catch (err) {
    return apiErrorResponse(err);
  }
}

export const GET = guarded({ permission: 'member:read', method: 'GET' }, handleGET);
export const POST = guarded({ permission: 'member:invite', method: 'POST' }, handlePOST);
