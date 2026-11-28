import { NextResponse } from 'next/server';
import { getTenantContext, type TenantContext } from './context';
import { can, type Permission, type Resource } from './permissions';
import { audit, clientIp } from './audit';
import { getDb } from '@/db/client';

// Wraps a route handler so access is decided by can(), not by a role name or a URL prefix. Three modes, set by the
// TENANCY_MODE environment variable:
//   off     (default) the handler runs as before; the sign-in gate stays the only check.
//   shadow  the handler runs as before, but if can() would have refused, a line is logged so mismatches show up before enforcing.
//   enforce a refusal from can() is a 403 and nobody without a membership gets in.

export type TenancyMode = 'off' | 'shadow' | 'enforce';
export const tenancyMode = (env: NodeJS.ProcessEnv = process.env): TenancyMode => (env.TENANCY_MODE === 'shadow' || env.TENANCY_MODE === 'enforce' ? env.TENANCY_MODE : 'off');

type Method = 'GET' | 'HEAD' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
export type GuardSpec =
  | {
      resource: Resource;
      method: Method;
      /** Overrides the action implied by the method, e.g. 'approve'. */
      action?: 'read' | 'write' | 'delete' | 'approve';
    }
  // Organization-level capabilities (inviting people, SSO, audit trail, settings) name the permission directly.
  | { permission: Permission; method: Method };

export const actionFor = (method: Method): 'read' | 'write' | 'delete' => (method === 'GET' || method === 'HEAD' ? 'read' : method === 'DELETE' ? 'delete' : 'write');
export const permissionFor = (spec: GuardSpec): Permission => ('permission' in spec ? spec.permission : (`${spec.resource}:${spec.action ?? actionFor(spec.method)}` as Permission));

/** Pure: what to do with this request. */
export function decide(mode: TenancyMode, ctx: TenantContext | null, permission: Permission): 'run' | 'run-and-log' | 'unauthenticated' | 'forbidden' {
  if (mode === 'off') return 'run';
  const ok = !!ctx && can(ctx.membership, permission, { organizationId: ctx.organizationId });
  if (ok) return 'run';
  if (mode === 'shadow') return 'run-and-log';
  return ctx ? 'forbidden' : 'unauthenticated';
}

export function guarded<A extends unknown[]>(spec: GuardSpec, handler: (...args: A) => Promise<Response> | Response): (...args: A) => Promise<Response> {
  const permission = permissionFor(spec);
  return async (...args: A) => {
    const mode = tenancyMode();
    if (mode === 'off') return handler(...args);
    let ctx: TenantContext | null = null;
    try {
      ctx = await getTenantContext();
    } catch (err) {
      // If the membership lookup itself fails, enforcing would lock everyone out; shadow mode just carries on.
      if (mode === 'enforce') return NextResponse.json({ error: 'Could not check your access. Try again.' }, { status: 503 });
      console.warn(JSON.stringify({ tenancy: 'shadow-error', permission, error: err instanceof Error ? err.message : String(err) }));
      return handler(...args);
    }
    const verdict = decide(mode, ctx, permission);
    if (verdict === 'unauthenticated') return NextResponse.json({ error: 'Sign in required.' }, { status: 401 });
    if (verdict === 'forbidden') return NextResponse.json({ error: 'Your account does not have access to this.' }, { status: 403 });
    if (verdict === 'run-and-log') console.warn(JSON.stringify({ tenancy: 'shadow-mismatch', permission, user: ctx?.user.id ?? null, organization: ctx?.organizationId ?? null, orgRole: ctx?.membership.orgRole ?? null }));
    const response = await handler(...args);
    // Every successful deletion is recorded: who, in which organization, which record type and address. This is a
    // request-level record written right after the change (the member routes write theirs inside the change itself).
    if (spec.method === 'DELETE' && 'resource' in spec && response.ok && ctx) {
      const request = args[0] as Request | undefined;
      const path = request?.url ? new URL(request.url).pathname : undefined;
      const target = path?.split('/').filter(Boolean).pop();
      await audit(getDb(), { organizationId: ctx.organizationId, actorId: ctx.user.id, action: `${spec.resource}.deleted`, targetType: spec.resource, targetId: target ?? null, ipAddress: request?.headers ? clientIp(request.headers) : null, metadata: { path } }).catch((err) => console.warn(JSON.stringify({ tenancy: 'audit-error', error: err instanceof Error ? err.message : String(err) })));
    }
    return response;
  };
}
