import { NextRequest, NextResponse } from 'next/server';
import { issueLink } from '@/lib/auth/service';
import { getCurrentUser } from '@/lib/auth/current';
import { sendInviteEmail, inviteLink } from '@/lib/auth/invite';
import { apiErrorResponse } from '@/lib/apiError';
import { guarded } from '@/lib/tenancy/guard';
import { changeContext } from '@/lib/tenancy/change';
import { audit } from '@/lib/tenancy/audit';
import { getDb } from '@/db/client';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** A fresh invitation or password-reset link for a person. */
async function handlePOST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const me = await getCurrentUser();
    if (!me || me.legacy) return NextResponse.json({ error: me ? 'Create your own owner account first.' : 'Unauthorized' }, { status: me ? 409 : 401 });
    const { id } = await params;
    const r = await issueLink(me, id);
    const link = inviteLink(request, r.token);
    const change = await changeContext(request);
    if (change) await audit(getDb(), { organizationId: change.organizationId, actorId: change.actorId, action: r.kind === 'invite' ? 'invite.link_issued' : 'member.password_reset_link_issued', targetType: 'user', targetId: id, ipAddress: change.ip, metadata: { email: r.user.email } });
    const emailed = await sendInviteEmail(r.user.email, r.user.name, me.name, link, r.kind);
    return NextResponse.json({ link, emailed, kind: r.kind, expiresAt: r.expiresAt });
  } catch (err) {
    return apiErrorResponse(err);
  }
}

export const POST = guarded({ permission: 'member:invite', method: 'POST' }, handlePOST);
