import { PageHeader } from '@/components/ui/PageHeader';
import { EmptyState } from '@/components/ui/EmptyState';
import { describeError } from '@/lib/errors';
import { getBankingOverview } from '@/lib/banking/service';
import { listPaymentAccounts } from '@/lib/accounting/chartOfAccounts';
import { ConnectedAccountsClient } from '@/components/banking/ConnectedAccountsClient';

export const dynamic = 'force-dynamic';

export default async function ConnectedAccountsPage() {
  let data: Awaited<ReturnType<typeof load>> | null = null;
  let loadError: unknown = null;
  try {
    data = await load();
  } catch (err) {
    loadError = err;
  }
  if (!data) {
    return (
      <div>
        <PageHeader title="Connected accounts" description="Your company's bank and credit card accounts." />
        <EmptyState title="Couldn't load your accounts" description={describeError(loadError, 'Please try again.')} />
      </div>
    );
  }
  return <ConnectedAccountsClient overview={data.overview} ledger={data.ledger} />;
}

async function load() {
  const [overview, ledger] = await Promise.all([getBankingOverview(), listPaymentAccounts()]);
  return { overview, ledger };
}
