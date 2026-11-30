import { NextRequest, NextResponse } from 'next/server';
import { verifyPayload } from '@/lib/crypto';
import { legacyAllowed } from '@/lib/auth/current';
import { getUser } from '@/lib/auth/service';
import { listOrganizations, loadMembership } from '@/lib/tenancy/context';
import { principalFromMembership } from '@/lib/tenancy/members';
import { runAsSystem } from '@/lib/tenancy/scope';
import type { SessionClaims } from '@/lib/session';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * Called by the sign-in gate (src/proxy.ts) to confirm a session is still good: the account is active, the session
 * version still matches, and what role and departments the person has right now. It checks the cookie's own signature,
 * so it tells nothing to anyone who does not already hold a valid session.
 */
export async function GET(request: NextRequest) {
  const none = NextResponse.json({ valid: false }, { headers: { 'Cache-Control': 'no-store' } });
  const token = request.headers.get('x-session-token') ?? undefined;
  const secret = process.env.SESSION_SECRET;
  if (!token || !secret) return none;
  const claims = await verifyPayload<SessionClaims>(token, secret);
  if (!claims?.ok || (claims.exp !== undefined && claims.exp < Date.now())) return none;
  try {
    if (claims.uid) {
      const u = await runAsSystem(() => getUser(claims.uid!));
      if (!u || u.status !== 'active' || u.sessionVersion !== claims.sv) return none;
      // The role and departments are the ones the person holds in the organization they are working in right now (the gate
      // passes along which one that is). A cookie naming an organization they do not belong to is ignored.
      const wanted = request.headers.get('x-active-org') ?? '';
      const mine = await runAsSystem(() => listOrganizations(u.id));
      const org = mine.find((o) => o.id === wanted) ?? mine[0];
      const membership = org ? await runAsSystem(() => loadMembership(u.id, org.id)) : null;
      if (!membership || membership.status !== 'active') return none;
      const p = principalFromMembership(membership);
      return NextResponse.json({ valid: true, role: p.role, depts: p.departments }, { headers: { 'Cache-Control': 'no-store' } });
    }
    const { allowed, anyUsers } = await legacyAllowed();
    return allowed ? NextResponse.json({ valid: true, role: anyUsers ? 'admin' : 'owner', depts: [] }, { headers: { 'Cache-Control': 'no-store' } }) : none;
  } catch {
    // The database could not be reached: say so, and the gate falls back to what the signed cookie itself says.
    return NextResponse.json({ valid: null }, { status: 503, headers: { 'Cache-Control': 'no-store' } });
  }
}
