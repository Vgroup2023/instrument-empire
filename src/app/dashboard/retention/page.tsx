import { redirect } from 'next/navigation';
import { PageHeader } from '@/components/ui/PageHeader';
import { getCurrentUser } from '@/lib/auth/current';
import { isOwnerOrAdmin } from '@/lib/auth/permissions';
import { storageConfigured } from '@/lib/files/storage';
import { databaseKind, getPolicy, listArchives, oldestRecords } from '@/lib/retention/service';
import { MAX_YEARS, MIN_YEARS } from '@/lib/retention/policy';
import { RetentionClient } from '@/components/retention/RetentionClient';
import { EmptyState } from '@/components/ui/EmptyState';
import { describeError } from '@/lib/errors';

export const dynamic = 'force-dynamic';

export default async function RetentionPage() {
  const me = await getCurrentUser();
  if (!me) redirect('/login?next=/dashboard/retention');
  if (!isOwnerOrAdmin(me)) redirect('/dashboard?denied=1');
  let data: Awaited<ReturnType<typeof load>> | null = null;
  let loadError: unknown = null;
  try {
    data = await load();
  } catch (err) {
    loadError = err;
  }
  if (!data) return <EmptyState title="Couldn't load records & retention" description={describeError(loadError, 'Please try again.')} />;
  return (
    <div>
      <PageHeader title="Records & retention" description="Keep your records for 7 to 10 years. Choose the period, see where your data lives, and keep a complete, checksummed copy of everything in cloud storage or on your own computer." />
      <RetentionClient initial={{ ...data, database: databaseKind(), cloudStorage: storageConfigured(), minYears: MIN_YEARS, maxYears: MAX_YEARS }} />
    </div>
  );
}

async function load() {
  const [policy, archives, oldest] = await Promise.all([getPolicy(), listArchives(), oldestRecords()]);
  return { policy, archives, oldest };
}
