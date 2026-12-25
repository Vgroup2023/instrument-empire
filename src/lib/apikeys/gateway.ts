import { NextRequest, NextResponse } from 'next/server';
import { authenticateKey, type KeyScope } from './service';
import { runAsOrganization } from '@/lib/tenancy/scope';
import { runAsActor } from '@/lib/tenancy/actor';
import { apiErrorResponse } from '@/lib/apiError';

// Wraps a /api/v1 route: the caller proves who it is with a key (Authorization: Bearer gx_live_...), not a sign-in.
// The handler then runs as that key's organization, so row-level security shows only that organization's books.

// A small in-memory limit per key (this resets on a restart, like the sign-in limit): 120 calls a minute.
const hits = new Map<string, { n: number; at: number }>();
const LIMIT = 120;
function limited(keyId: string): boolean {
  const now = Date.now();
  const h = hits.get(keyId);
  if (!h || now - h.at > 60_000) { hits.set(keyId, { n: 1, at: now }); if (hits.size > 2000) hits.clear(); return false; }
  h.n += 1;
  return h.n > LIMIT;
}

export function keyed<A extends unknown[]>(scope: KeyScope, handler: (request: NextRequest, ...rest: A) => Promise<Response> | Response) {
  return async (request: NextRequest, ...rest: A): Promise<Response> => {
    let auth;
    try {
      auth = await authenticateKey(request.headers.get('authorization'));
    } catch {
      return NextResponse.json({ error: 'Could not check the key. Try again.' }, { status: 503 });
    }
    if (!auth) return NextResponse.json({ error: 'A valid API key is required.' }, { status: 401, headers: { 'WWW-Authenticate': 'Bearer' } });
    if (!auth.scopes.includes(scope)) return NextResponse.json({ error: `This key does not have the ${scope} permission.` }, { status: 403 });
    if (limited(auth.keyId)) return NextResponse.json({ error: 'Too many requests. Try again in a minute.' }, { status: 429, headers: { 'Retry-After': '60' } });
    try {
      // Every change the key makes is recorded in the audit trail under the key's name.
      return await runAsOrganization(auth.orgId, () => runAsActor({ id: null, label: `API key: ${auth.name}` }, () => handler(request, ...rest)));
    } catch (err) {
      return apiErrorResponse(err);
    }
  };
}
