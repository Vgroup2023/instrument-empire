import { createHash } from 'node:crypto';
import { gzipSync } from 'node:zlib';
import { getTableName, is } from 'drizzle-orm';
import { PgTable } from 'drizzle-orm/pg-core';
import { getDb } from '@/db/client';
import * as schema from '@/db/schema';
import { TENANT_TABLES } from '@/lib/tenancy/tables';

// A complete copy of the organization's records at one moment, as a single compressed file of one JSON line per row. It
// holds every table that belongs to the organization (the books, customers and vendors, CRM, orders and shipments,
// payroll, time records, and both change histories) exactly as stored, so it can be read by anything that reads JSON and
// restored if ever needed. It leaves out the other organizations (they are not visible to this one), account passwords
// (those are not company records), and the contents of files kept in object storage (their names and storage keys are
// included; the files themselves stay in the storage bucket). A checksum is returned so a later copy can be proven unchanged.

const MAX_ROWS_PER_TABLE = 1_000_000;
// The archive list itself is not part of an archive: it would describe itself.
const SKIP = new Set(['record_archives']);
// Secrets that are not company records are never written into an archive (a downloaded file travels). The row is kept; only the secret is replaced.
const REDACT: Record<string, Record<string, string>> = { bank_connections: { accessTokenEnc: '[not archived]' } };

const tablesByName = new Map<string, PgTable>();
for (const value of Object.values(schema)) if (is(value, PgTable)) tablesByName.set(getTableName(value), value);

export interface BuiltArchive {
  bytes: Buffer;
  sha256: string;
  rowCounts: Record<string, number>;
  totalRows: number;
}

export async function buildArchive(meta: { organizationId: string; retentionYears: number; createdAt?: Date }): Promise<BuiltArchive> {
  const db = getDb();
  const names = Object.keys(TENANT_TABLES).filter((n) => !SKIP.has(n)).sort();
  const rowCounts: Record<string, number> = {};
  const lines: string[] = [];
  const body: string[] = [];
  for (const name of names) {
    const table = tablesByName.get(name);
    if (!table) throw new Error(`The archive does not know the table "${name}".`);
    const rows = await db.select().from(table).limit(MAX_ROWS_PER_TABLE + 1);
    if (rows.length > MAX_ROWS_PER_TABLE) throw new Error(`"${name}" has more than ${MAX_ROWS_PER_TABLE} rows, which is more than one archive can hold. Contact support.`);
    rowCounts[name] = rows.length;
    const redact = REDACT[name];
    for (const row of rows) body.push(JSON.stringify({ table: name, row: redact ? { ...row, ...redact } : row }));
  }
  lines.push(JSON.stringify({ manifest: { format: 'globlexai-archive', version: 1, organizationId: meta.organizationId, createdAt: (meta.createdAt ?? new Date()).toISOString(), retentionYears: meta.retentionYears, rowCounts } }));
  const bytes = gzipSync(Buffer.from([...lines, ...body].join('\n') + '\n', 'utf8'), { level: 9 });
  const totalRows = Object.values(rowCounts).reduce((a, b) => a + b, 0);
  return { bytes, sha256: createHash('sha256').update(bytes).digest('hex'), rowCounts, totalRows };
}
