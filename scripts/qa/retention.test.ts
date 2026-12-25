import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { gunzipSync } from 'node:zlib';
import { parseYears, retainUntil } from '../../src/lib/retention/policy';
import { databaseKind } from '../../src/lib/retention/service';

// The period is seven to ten whole years.
for (const ok of [7, 8, 9, 10, '7', '10']) assert.equal(parseYears(ok), Number(ok));
for (const bad of [6, 11, 0, -7, 7.5, '', '  ', 'seven', null, undefined, NaN, Infinity]) assert.throws(() => parseYears(bad), /7 to 10 whole years/, `refused: ${String(bad)}`);

// "Keep until" is the same date, that many years on; 29 February stays in February.
assert.equal(retainUntil(new Date('2026-12-25T10:00:00Z'), 7), '2033-12-25');
assert.equal(retainUntil(new Date('2026-01-31T23:59:59Z'), 10), '2036-01-31');
assert.equal(retainUntil(new Date('2024-02-29T00:00:00Z'), 7), '2031-02-28');
assert.equal(retainUntil(new Date('2024-02-29T00:00:00Z'), 8), '2032-02-29');

// Where the data lives, in words, never revealing the connection.
assert.equal(databaseKind('postgres://u:p@aws-0-us-east-1.pooler.supabase.com:6543/postgres').kind, 'cloud');
assert.equal(databaseKind('postgres://u:p@db.abcdefghijklmnop.supabase.co:5432/postgres').kind, 'cloud');
assert.equal(databaseKind('postgres://postgres:postgres@localhost:5432/fresh').kind, 'local');
assert.equal(databaseKind('postgres://u:p@127.0.0.1/db').kind, 'local');
assert.equal(databaseKind('postgres://u:p@db.internal.example.com/db').kind, 'server');
assert.doesNotMatch(JSON.stringify(databaseKind('postgres://secretuser:secretpass@localhost/db')), /secret/);

// The database's own message is on the error's cause (the outer message is just the failed query).
const why = (re: RegExp) => (e: unknown) => re.test(`${(e as Error).message} ${(e as { cause?: Error }).cause?.message ?? ''}`);

async function withDb() {
  if (!process.env.DATABASE_URL) { console.log('retention: ok (rules only; set DATABASE_URL for the database checks)'); return; }
  const { sql, like } = await import('drizzle-orm');
  const { getDb } = await import('../../src/db/client');
  const { customers, recordArchives, retentionSettings } = await import('../../src/db/schema');
  const svc = await import('../../src/lib/retention/service');
  const { createCustomer } = await import('../../src/lib/accounting/customers');
  const db = getDb();
  const orgId = (await db.execute<{ id: string }>(sql`select default_org_id() as id`))[0]!.id;
  await db.delete(customers).where(like(customers.displayName, 'QA Retention %'));
  await db.delete(retentionSettings); // start from "nobody has chosen"

  // The period persists, one row per organization, and the database itself refuses anything outside 7 to 10.
  assert.equal(await svc.getRetentionYears(), 7, 'seven years until someone chooses');
  assert.equal(await svc.setRetentionYears(9, 'QA'), 9);
  assert.equal(await svc.setRetentionYears('10', 'QA'), 10);
  assert.equal(await svc.getRetentionYears(), 10);
  assert.equal((await db.select().from(retentionSettings)).length, 1, 'changing it again updates the one row');
  await assert.rejects(() => svc.setRetentionYears(5, 'QA'), /7 to 10/);
  await assert.rejects(() => db.execute(sql`update retention_settings set years = 3`), why(/retention_years_range|check constraint/i), 'the database refuses it too');
  await db.delete(retentionSettings);

  // An archive holds every record, with a manifest and a checksum that matches the bytes.
  await createCustomer({ displayName: 'QA Retention Co', email: 'qa@retention.example' });
  const { record, bytes } = await svc.createArchive({ organizationId: orgId, destination: 'download', kind: 'manual', by: 'QA' });
  assert.equal(createHash('sha256').update(bytes).digest('hex'), record.sha256, 'the checksum is of these exact bytes');
  const lines = gunzipSync(bytes).toString('utf8').trim().split('\n').map((l) => JSON.parse(l) as { manifest?: { format: string; rowCounts: Record<string, number>; retentionYears: number; organizationId: string }; table?: string; row?: Record<string, unknown> });
  const manifest = lines[0]!.manifest!;
  assert.equal(manifest.format, 'globlexai-archive');
  assert.equal(manifest.retentionYears, 7);
  assert.equal(manifest.organizationId, orgId);
  const counted: Record<string, number> = {};
  for (const l of lines.slice(1)) counted[l.table!] = (counted[l.table!] ?? 0) + 1;
  for (const [t, n] of Object.entries(manifest.rowCounts)) assert.equal(counted[t] ?? 0, n, `${t}: the manifest count matches the rows`);
  assert.ok(lines.some((l) => l.table === 'customers' && (l.row as { display_name?: string; displayName?: string }).displayName === 'QA Retention Co'), 'the customer is in it');
  assert.ok('audit_log' in manifest.rowCounts && 'invoices' in manifest.rowCounts && 'pay_runs' in manifest.rowCounts, 'books, payroll and the change history are all in it');
  assert.ok(!('record_archives' in manifest.rowCounts), 'the archive list is not part of an archive');
  assert.ok(!JSON.stringify(lines).includes('password_hash'), 'no account passwords');
  assert.equal(record.location, 'download');
  assert.equal(record.retainUntil.slice(0, 4), String(new Date().getUTCFullYear() + 7));
  assert.equal((await svc.listArchives())[0]!.id, record.id);

  // Cloud storage that is not set up is refused plainly, and leaves no entry.
  if (!process.env.SUPABASE_SERVICE_ROLE_KEY) {
    const before = (await db.select().from(recordArchives)).length;
    await assert.rejects(() => svc.createArchive({ organizationId: orgId, destination: 'cloud', kind: 'manual', by: 'QA' }), /Cloud storage is not set up/);
    assert.equal((await db.select().from(recordArchives)).length, before);
  }

  // Evidence cannot be rewritten: the archive list and the books' change history are append-only.
  await assert.rejects(() => db.execute(sql`update record_archives set bytes = 1`), why(/append-only/));
  await assert.rejects(() => db.execute(sql`delete from record_archives`), why(/append-only/));
  await assert.rejects(() => db.execute(sql`update audit_log set action = 'delete'`), why(/append-only/));
  await assert.rejects(() => db.execute(sql`delete from audit_log`), why(/append-only/));
  await assert.rejects(() => db.execute(sql`truncate audit_log`), why(/append-only/));
  assert.ok((await db.execute<{ n: number }>(sql`select count(*)::int as n from audit_log`))[0]!.n > 0, 'and it is still there');

  await db.delete(customers).where(like(customers.displayName, 'QA Retention %'));
  console.log('retention (database): ok');
}

withDb().then(() => { console.log('retention: ok'); process.exit(0); }).catch((e) => { console.error(e); process.exit(1); });
