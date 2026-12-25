import { NextRequest, NextResponse } from 'next/server';
import { timingSafeEqual } from 'node:crypto';
import { asc, eq } from 'drizzle-orm';
import { getDb } from '@/db/client';
import { organizations } from '@/db/schema';
import { runAsOrganization, runAsSystem } from '@/lib/tenancy/scope';
import { storageConfigured } from '@/lib/files/storage';
import { createArchive, latestArchiveAt } from '@/lib/retention/service';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const MIN_GAP_DAYS = 25;
const same = (a: string, b: string) => { const x = Buffer.from(a), y = Buffer.from(b); return x.length === y.length && timingSafeEqual(x, y); };

/**
 * Called once a month by the scheduler (see .github/workflows/archive-monthly.yml) with "Authorization: Bearer $CRON_SECRET".
 * Saves a full archive of each active organization's records to cloud storage, unless one was taken in the last
 * 25 days. Unlike the other scheduled calls it refuses to run at all without a CRON_SECRET: it writes data.
 */
export async function POST(request: NextRequest) {
  const secret = process.env.CRON_SECRET;
  if (!secret) return NextResponse.json({ error: 'CRON_SECRET is not set on the server.' }, { status: 503 });
  if (!same(request.headers.get('authorization')?.replace('Bearer ', '') ?? '', secret)) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  if (!storageConfigured()) return NextResponse.json({ error: 'Cloud storage is not set up (SUPABASE_SERVICE_ROLE_KEY).', archived: [] }, { status: 503 });

  const orgs = await runAsSystem(() => getDb().select({ id: organizations.id }).from(organizations).where(eq(organizations.status, 'active')).orderBy(asc(organizations.createdAt)));
  const results: { organizationId: string; status: 'archived' | 'skipped' | 'failed'; detail?: string }[] = [];
  for (const org of orgs) {
    try {
      const outcome = await runAsOrganization(org.id, async () => {
        const last = await latestArchiveAt();
        if (last && Date.now() - last.getTime() < MIN_GAP_DAYS * 86_400_000) return 'skipped' as const;
        await createArchive({ organizationId: org.id, destination: 'cloud', kind: 'scheduled', by: 'Monthly schedule' });
        return 'archived' as const;
      });
      results.push({ organizationId: org.id, status: outcome });
    } catch (err) {
      console.error(JSON.stringify({ archive: 'scheduled-failed', organizationId: org.id, error: err instanceof Error ? err.message : String(err) }));
      results.push({ organizationId: org.id, status: 'failed', detail: err instanceof Error ? err.message : 'failed' });
    }
  }
  const failed = results.some((r) => r.status === 'failed');
  return NextResponse.json({ results }, { status: failed ? 500 : 200 });
}
