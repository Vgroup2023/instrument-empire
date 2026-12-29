import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'node:crypto';

// Bank access tokens are secrets: with one, the provider will hand over a company's balances and transactions. They are
// stored encrypted (AES-256-GCM, a fresh random value for every token) and decrypted only on the server, only to call the
// provider. The key comes from BANK_TOKEN_KEY, or, if that is not set, is derived from SESSION_SECRET (so it works
// without extra set-up, but rotating SESSION_SECRET would then need the banks to be connected again).

function key(): Buffer {
  const secret = process.env.BANK_TOKEN_KEY || process.env.SESSION_SECRET;
  if (!secret) throw new Error('Set BANK_TOKEN_KEY (or SESSION_SECRET) so bank tokens can be stored securely.');
  return createHash('sha256').update(`bank-token-vault:${secret}`).digest();
}

export function sealToken(plain: string): string {
  const iv = randomBytes(12);
  const c = createCipheriv('aes-256-gcm', key(), iv);
  const enc = Buffer.concat([c.update(plain, 'utf8'), c.final()]);
  return ['v1', iv.toString('base64url'), c.getAuthTag().toString('base64url'), enc.toString('base64url')].join('.');
}

export function openToken(sealed: string): string {
  const [v, iv, tag, enc] = sealed.split('.');
  if (v !== 'v1' || !iv || !tag || !enc) throw new Error('Stored bank token is not readable.');
  const d = createDecipheriv('aes-256-gcm', key(), Buffer.from(iv, 'base64url'));
  d.setAuthTag(Buffer.from(tag, 'base64url'));
  return Buffer.concat([d.update(Buffer.from(enc, 'base64url')), d.final()]).toString('utf8');
}
