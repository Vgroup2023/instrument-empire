import { redirect } from 'next/navigation';
import { PageHeader } from '@/components/ui/PageHeader';
import { EmptyState } from '@/components/ui/EmptyState';
import { getCurrentUser } from '@/lib/auth/current';
import { listTasks } from '@/lib/team/tasks';
import { unifiedInbox } from '@/lib/inbox/unified';
import { describeError } from '@/lib/errors';
import { InboxClient } from '@/components/team/InboxClient';

export const dynamic = 'force-dynamic';

export default async function InboxPage() {
  const me = await getCurrentUser();
  if (!me) redirect('/login?next=/dashboard/inbox');
  let initial: Awaited<ReturnType<typeof listTasks>> | null = null;
  let everything: Awaited<ReturnType<typeof unifiedInbox>> = [];
  let loadError: unknown = null;
  try {
    [initial, everything] = await Promise.all([listTasks(me, 'inbox'), unifiedInbox(me)]);
  } catch (err) {
    loadError = err;
  }
  return (
    <div>
      <PageHeader title="Team inbox" description="Everything waiting on you from across the app: tasks, customer messages, drafts to approve, urgent agent findings and quotes to review, most urgent first." />
      {initial ? <InboxClient initial={initial} everything={everything} readOnly={me.role === 'viewer'} /> : <EmptyState title="Couldn't load the inbox" description={describeError(loadError, 'Please try again.')} />}
    </div>
  );
}
