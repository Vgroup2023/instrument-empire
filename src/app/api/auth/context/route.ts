import { NextRequest, NextResponse } from 'next/server';
import { inArray } from 'drizzle-orm';
import { getDb } from '@/db/client';
import { teams } from '@/db/schema';
import { apiErrorResponse } from '@/lib/apiError';
import { readJson } from '@/lib/http';
import { asRecord, ValidationError } from '@/lib/validation';
import { ACTIVE_ORG_COOKIE, ACTIVE_TEAM_COOKIE, getTenantContext, listOrganizations, loadMembership } from '@/lib/tenancy/context';
import { audit, clientIp } from '@/lib/tenancy/audit';
import { runAsSystem } from '@/lib/tenancy/scope';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const COOKIE = { httpOnly: true, sameSite: 'lax' as const, path: '/', maxAge: 60 * 60 * 24 * 365 };

/** The organizations and teams this person can work in, and which one they are working in now. */
export async function GET() {
  try {
    const ctx = await getTenantContext();
    if (!ctx) return NextResponse.json({ error: 'Sign in required.' }, { status: 401 });
    // Looking up which organizations a person belongs to is done as a lookup: it must see all of theirs, not only the current one.
    const orgs = ctx.user.id ? await runAsSystem(() => listOrganizations(ctx.user.id!)) : [];
    const ids = ctx.membership.teams.map((t) => t.teamId);
    const names = ids.length ? await getDb().select({ id: teams.id, name: teams.name }).from(teams).where(inArray(teams.id, ids)) : [];
    const orgName = orgs.find((o) => o.id === ctx.organizationId)?.name ?? null;
    return NextResponse.json({
      organizations: orgs.map((o) => ({ id: o.id, name: o.name, role: o.role })),
      active: { organizationId: ctx.organizationId, organizationName: orgName, teamId: ctx.activeTeamId },
      teams: ctx.membership.teams.map((t) => ({ id: t.teamId, name: names.find((n) => n.id === t.teamId)?.name ?? 'Team', role: t.role })),
    });
  } catch (err) {
    return apiErrorResponse(err);
  }
}

/**
 * { organizationId?, teamId? } switches the working context. Both are checked against the person's own memberships on
 * every call, so a forged value does nothing: you can only switch into an organization (and team) you really belong to.
 * teamId null or "" means all of your teams.
 */
export async function POST(request: NextRequest) {
  try {
    const ctx = await getTenantContext();
    if (!ctx) return NextResponse.json({ error: 'Sign in required.' }, { status: 401 });
    if (!ctx.user.id) return NextResponse.json({ error: 'Sign in with your own account to switch.' }, { status: 409 });
    const raw = asRecord(await readJson(request), 'The switch');
    const orgId = raw.organizationId === undefined ? ctx.organizationId : String(raw.organizationId);
    const membership = orgId === ctx.organizationId ? ctx.membership : await runAsSystem(() => loadMembership(ctx.user.id!, orgId));
    if (!membership || membership.status !== 'active') return NextResponse.json({ error: 'You do not belong to that organization.' }, { status: 403 });
    let teamId: string | null = null;
    if (raw.teamId !== undefined && raw.teamId !== null && raw.teamId !== '') {
      teamId = String(raw.teamId);
      if (!membership.teams.some((t) => t.teamId === teamId)) throw new ValidationError('You are not on that team.');
    }
    const res = NextResponse.json({ ok: true, organizationId: orgId, teamId });
    res.cookies.set(ACTIVE_ORG_COOKIE, orgId, { ...COOKIE, secure: process.env.NODE_ENV === 'production' });
    res.cookies.set(ACTIVE_TEAM_COOKIE, teamId ?? '', { ...COOKIE, secure: process.env.NODE_ENV === 'production', maxAge: teamId ? COOKIE.maxAge : 0 });
    if (orgId !== ctx.organizationId || teamId !== ctx.activeTeamId) {
      // Recorded in the organization being entered, as a lookup, because the request is still scoped to the old one.
      await runAsSystem(() => audit(getDb(), { organizationId: orgId, actorId: ctx.user.id, action: 'session.context_switched', targetType: 'organization', targetId: orgId, ipAddress: clientIp(request.headers), metadata: { fromOrganization: ctx.organizationId, teamId } })).catch(() => {});
    }
    return res;
  } catch (err) {
    return apiErrorResponse(err);
  }
}
