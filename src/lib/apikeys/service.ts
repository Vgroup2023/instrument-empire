import { createHash, randomBytes } from 'crypto';
import { and, desc, eq, isNull } from 'drizzle-orm';
import { getDb } from '@/db/client';
import { apiKeys } from '@/db/schema';
import { runAsSystem } from '@/lib/tenancy/scope';
import { NotFoundError, ValidationError, text } from '@/lib/validation';

// Keys let another system (the ACE platform) use the books. A key belongs to one organization and carries scopes.
// Only its SHA-256 hash is stored: the key is long and random, so a plain hash is enough and lookups stay fast.

export const KEY_SCOPES = ['billing:read', 'billing:write'] as const;
export type KeyScope = (typeof KEY_SCOPES)[number];
const PREFIX = 'gx_live_';

export const hashKey = (key: string) => createHash('sha256').update(key).digest('hex');

export interface ApiKeyInfo {
  id: string;
  name: string;
  prefix: string;
  scopes: string[];
  lastUsedAt: string | null;
  revokedAt: string | null;
  createdAt: string;
}
const info = (r: typeof apiKeys.$inferSelect): ApiKeyInfo => ({
  id: r.id, name: r.name, prefix: r.prefix, scopes: r.scopes,
  lastUsedAt: r.lastUsedAt?.toISOString() ?? null, revokedAt: r.revokedAt?.toISOString() ?? null, createdAt: r.createdAt.toISOString(),
});

export async function listKeys(orgId: string): Promise<ApiKeyInfo[]> {
  const rows = await runAsSystem(() => getDb().select().from(apiKeys).where(eq(apiKeys.orgId, orgId)).orderBy(desc(apiKeys.createdAt)));
  return rows.map(info);
}

/** Makes a key. The full key is in the result once and is never stored. */
export async function createKey(orgId: string, createdBy: string | null, input: { name: unknown; scopes?: unknown }): Promise<{ key: string; info: ApiKeyInfo }> {
  const name = text(input.name, 'Key name', { max: 80 });
  const wanted = Array.isArray(input.scopes) && input.scopes.length ? input.scopes : ['billing:read'];
  if (!wanted.every((s): s is KeyScope => (KEY_SCOPES as readonly unknown[]).includes(s))) throw new ValidationError('Unknown key permission.');
  // Writing implies reading.
  const scopes = Array.from(new Set(wanted.includes('billing:write') ? ['billing:read', 'billing:write'] : wanted));
  const key = PREFIX + randomBytes(32).toString('base64url');
  const [row] = await runAsSystem(() =>
    getDb().insert(apiKeys).values({ orgId, name, prefix: key.slice(0, PREFIX.length + 6), keyHash: hashKey(key), scopes, createdBy }).returning(),
  );
  return { key, info: info(row!) };
}

export async function revokeKey(orgId: string, id: string): Promise<void> {
  const rows = await runAsSystem(() =>
    getDb().update(apiKeys).set({ revokedAt: new Date() }).where(and(eq(apiKeys.id, id), eq(apiKeys.orgId, orgId), isNull(apiKeys.revokedAt))).returning({ id: apiKeys.id }),
  );
  if (!rows.length) throw new NotFoundError('That key was not found.');
}

export interface KeyAuth { keyId: string; orgId: string; name: string; scopes: string[] }

/** The key behind a request's Authorization header, or null if it is missing, unknown or revoked. */
export async function authenticateKey(header: string | null): Promise<KeyAuth | null> {
  const m = /^Bearer\s+(gx_live_[A-Za-z0-9_-]{20,100})$/.exec(header ?? '');
  if (!m) return null;
  const [row] = await runAsSystem(() => getDb().select().from(apiKeys).where(and(eq(apiKeys.keyHash, hashKey(m[1]!)), isNull(apiKeys.revokedAt))).limit(1));
  if (!row) return null;
  // Remember the last use at most once a minute, so a busy integration is not a write on every call.
  if (!row.lastUsedAt || Date.now() - row.lastUsedAt.getTime() > 60_000) {
    void runAsSystem(() => getDb().update(apiKeys).set({ lastUsedAt: new Date() }).where(eq(apiKeys.id, row.id))).catch(() => {});
  }
  return { keyId: row.id, orgId: row.orgId, name: row.name, scopes: row.scopes };
}
