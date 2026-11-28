import { clientIp } from './audit';
import { getTenantContext } from './context';
import type { ChangeContext } from '@/lib/auth/service';

/** Who is making this change, in which organization, from where. Undefined for a shared-passphrase session (no person to record). */
export async function changeContext(request: Request): Promise<ChangeContext | undefined> {
  const ctx = await getTenantContext();
  if (!ctx || !ctx.user.id) return undefined;
  return { organizationId: ctx.organizationId, actorId: ctx.user.id, ip: clientIp(request.headers) };
}
