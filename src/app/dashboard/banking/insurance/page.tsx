import { PageHeader } from '@/components/ui/PageHeader';
import { EmptyState } from '@/components/ui/EmptyState';
import { describeError } from '@/lib/errors';
import { listPolicies } from '@/lib/banking/registers';
import { InsuranceClient } from '@/components/banking/InsuranceClient';

export const dynamic = 'force-dynamic';

export default async function InsurancePage() {
  let policies: Awaited<ReturnType<typeof listPolicies>> | null = null;
  let loadError: unknown = null;
  try {
    policies = await listPolicies();
  } catch (err) {
    loadError = err;
  }
  if (!policies) {
    return (
      <div>
        <PageHeader title="Insurance" />
        <EmptyState title="Couldn't load the insurance register" description={describeError(loadError, 'Please try again.')} />
      </div>
    );
  }
  return <InsuranceClient policies={policies} />;
}
