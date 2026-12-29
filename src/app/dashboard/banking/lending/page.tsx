import { PageHeader } from '@/components/ui/PageHeader';
import { EmptyState } from '@/components/ui/EmptyState';
import { describeError } from '@/lib/errors';
import { listLoans } from '@/lib/banking/registers';
import { LendingClient } from '@/components/banking/LendingClient';

export const dynamic = 'force-dynamic';

export default async function LendingPage() {
  let loans: Awaited<ReturnType<typeof listLoans>> | null = null;
  let loadError: unknown = null;
  try {
    loans = await listLoans();
  } catch (err) {
    loadError = err;
  }
  if (!loans) {
    return (
      <div>
        <PageHeader title="Lending" />
        <EmptyState title="Couldn't load your loans" description={describeError(loadError, 'Please try again.')} />
      </div>
    );
  }
  return <LendingClient loans={loans} />;
}
