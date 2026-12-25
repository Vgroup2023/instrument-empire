import { desc, eq, min, sql } from 'drizzle-orm';
import { getDb } from '@/db/client';
import { bills, expenses, invoices, journalEntries, recordArchives, retentionSettings } from '@/db/schema';
import { ValidationError } from '@/lib/validation';
import { archiveDownloadUrl, putArchive, storageConfigured } from '@/lib/files/storage';
import { buildArchive } from './archive';
import { DEFAULT_YEARS, parseYears, retainUntil } from './policy';

export interface ArchiveRecord {
  id: string;
  kind: 'manual' | 'scheduled';
  location: 'download' | 'cloud';
  bytes: number;
  sha256: string;
  rowCounts: Record<string, number>;
  totalRows: number;
  createdBy: string | null;
  retainUntil: string;
  createdAt: string;
}

type Row = typeof recordArchives.$inferSelect;
const toRecord = (r: Row): ArchiveRecord => {
  const rowCounts = (r.rowCounts ?? {}) as Record<string, number>;
  return {
    id: r.id, kind: r.kind === 'scheduled' ? 'scheduled' : 'manual', location: r.location === 'cloud' ? 'cloud' : 'download', bytes: r.bytes, sha256: r.sha256,
    rowCounts, totalRows: Object.values(rowCounts).reduce((a, b) => a + b, 0), createdBy: r.createdBy, retainUntil: r.retainUntil, createdAt: r.createdAt.toISOString(),
  };
};

export async function getRetentionYears(): Promise<number> {
  const [row] = await getDb().select({ years: retentionSettings.years }).from(retentionSettings).limit(1);
  return row?.years ?? DEFAULT_YEARS;
}

export async function getPolicy(): Promise<{ years: number; updatedBy: string | null; updatedAt: string | null }> {
  const [row] = await getDb().select().from(retentionSettings).limit(1);
  return { years: row?.years ?? DEFAULT_YEARS, updatedBy: row?.updatedBy ?? null, updatedAt: row?.updatedAt.toISOString() ?? null };
}

/** Sets the retention period (7 to 10 whole years). */
export async function setRetentionYears(value: unknown, by: string | null): Promise<number> {
  const years = parseYears(value);
  await getDb()
    .insert(retentionSettings)
    .values({ years, updatedBy: by })
    .onConflictDoUpdate({ target: retentionSettings.organizationId, set: { years, updatedBy: by, updatedAt: new Date() } });
  return years;
}

export async function listArchives(limit = 50): Promise<ArchiveRecord[]> {
  return (await getDb().select().from(recordArchives).orderBy(desc(recordArchives.createdAt)).limit(limit)).map(toRecord);
}

export async function latestArchiveAt(): Promise<Date | null> {
  const [row] = await getDb().select({ at: sql<Date | null>`max(${recordArchives.createdAt})` }).from(recordArchives);
  return row?.at ? new Date(row.at) : null;
}

export interface CreatedArchive { record: ArchiveRecord; bytes: Buffer }

/**
 * Takes a full archive of the organization's records. 'download' hands the file back to the caller to keep; 'cloud'
 * saves it in the project's private storage and records where. Either way a permanent entry is made in the archive list.
 */
export async function createArchive(opts: { organizationId: string; destination: 'download' | 'cloud'; kind: 'manual' | 'scheduled'; by: string | null }): Promise<CreatedArchive> {
  if (opts.destination === 'cloud' && !storageConfigured()) {
    throw new ValidationError('Cloud storage is not set up. Add the project\'s SUPABASE_SERVICE_ROLE_KEY to the server settings, or download the archive instead.');
  }
  const years = await getRetentionYears();
  const now = new Date();
  const built = await buildArchive({ organizationId: opts.organizationId, retentionYears: years, createdAt: now });
  let objectKey: string | null = null;
  if (opts.destination === 'cloud') {
    objectKey = `${opts.organizationId}/${now.toISOString().replace(/[:.]/g, '-')}-${built.sha256.slice(0, 12)}.ndjson.gz`;
    await putArchive(objectKey, built.bytes);
  }
  const [row] = await getDb()
    .insert(recordArchives)
    .values({ kind: opts.kind, location: opts.destination, objectKey, bytes: built.bytes.length, sha256: built.sha256, rowCounts: built.rowCounts, createdBy: opts.by, retainUntil: retainUntil(now, years) })
    .returning();
  return { record: toRecord(row!), bytes: built.bytes };
}

/** A short-lived address for a cloud archive, or null if this archive was handed over as a download. */
export async function cloudDownloadUrl(id: string): Promise<{ url: string } | null> {
  const [row] = await getDb().select().from(recordArchives).where(eq(recordArchives.id, id));
  if (!row || row.location !== 'cloud' || !row.objectKey) return null;
  return { url: await archiveDownloadUrl(row.objectKey, `records-archive-${row.createdAt.toISOString().slice(0, 10)}.ndjson.gz`) };
}

/** The date of the oldest record of each main kind, to show how far back the books go. */
export async function oldestRecords(): Promise<{ label: string; date: string | null }[]> {
  const db = getDb();
  const oldest = async (label: string, run: () => Promise<{ d: string | null }[]>) => ({ label, date: (await run().catch(() => [{ d: null }]))[0]?.d ?? null });
  return Promise.all([
    oldest('Invoices', () => db.select({ d: min(invoices.txnDate) }).from(invoices)),
    oldest('Bills', () => db.select({ d: min(bills.txnDate) }).from(bills)),
    oldest('Expenses', () => db.select({ d: min(expenses.txnDate) }).from(expenses)),
    oldest('Journal entries', () => db.select({ d: min(journalEntries.txnDate) }).from(journalEntries)),
  ]);
}

/** Where the data lives, in words, without revealing any connection detail. */
export function databaseKind(url = process.env.DATABASE_URL): { kind: 'cloud' | 'local' | 'server'; label: string } {
  try {
    const host = new URL(url ?? '').hostname.toLowerCase();
    if (/(^|\.)supabase\.(co|com)$/.test(host) || host.includes('pooler.supabase')) return { kind: 'cloud', label: 'Cloud database (Supabase)' };
    if (host === 'localhost' || host === '127.0.0.1' || host === '::1' || host === '[::1]' || host.endsWith('.local')) return { kind: 'local', label: 'Local database on this machine' };
    return { kind: 'server', label: 'Your own database server' };
  } catch {
    return { kind: 'server', label: 'Database' };
  }
}
