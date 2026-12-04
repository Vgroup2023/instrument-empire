import { PageHeader } from '@/components/ui/PageHeader';
import { EmptyState } from '@/components/ui/EmptyState';
import { describeError } from '@/lib/errors';
import { agentOverview, listFindings, listRestrictedParties } from '@/lib/agents/queries';
import { DEPARTMENTS, type Department } from '@/lib/agents/types';
import { syncStatus } from '@/lib/refdata/load';
import { llmEnabled } from '@/lib/llm/json';
import { chainCounts } from '@/lib/agents/chainStatus';
import { guidanceFrom } from '@/lib/agents/chain';
import { AgentsPageClient } from '@/components/agents/AgentsPageClient';

export const dynamic = 'force-dynamic';

// More than this is more than anyone reads on one screen, and every row is shipped to the browser.
const FINDINGS_ON_SCREEN = 100;

export default async function AgentsPage({ searchParams }: { searchParams: Promise<{ dept?: string }> }) {
  const { dept } = await searchParams;
  let counts: Awaited<ReturnType<typeof chainCounts>> = {};
  let data: [Awaited<ReturnType<typeof agentOverview>>, Awaited<ReturnType<typeof listFindings>>, Awaited<ReturnType<typeof listRestrictedParties>>, Awaited<ReturnType<typeof syncStatus>>] | null = null;
  let loadError: unknown = null;
  try {
    data = await Promise.all([agentOverview(), listFindings('open', FINDINGS_ON_SCREEN), listRestrictedParties(), syncStatus()]);
    counts = await chainCounts();
  } catch (err) {
    loadError = err;
  }

  if (!data) {
    return (
      <div>
        <PageHeader title="AI agents" description="Six agents watching your trade files and accounts." />
        <EmptyState title="Couldn't load agents" description={describeError(loadError, 'Please try again.')} />
      </div>
    );
  }

  const [overview, findings, restricted, refdata] = data;
  return (
    <AgentsPageClient
      overview={overview}
      findings={findings.map((f) => ({ ...f, createdAt: f.createdAt.toISOString() }))}
      initialDepartment={DEPARTMENTS.some((d) => d.id === dept) ? (dept as Department) : 'all'}
      refdata={refdata}
      claudeOn={llmEnabled()}
      chain={{ counts, guidance: guidanceFrom(counts) }}
      generatedAt={new Date().toISOString()}
      restricted={restricted.map((r) => ({ id: r.id, name: r.name, listName: r.listName }))}
    />
  );
}
