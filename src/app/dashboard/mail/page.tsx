import { headers } from 'next/headers';
import { PageHeader } from '@/components/ui/PageHeader';
import { EmptyState } from '@/components/ui/EmptyState';
import { describeError } from '@/lib/errors';
import { connectionStatus } from '@/lib/crm/comms';
import { loadDrafts, loadRecipients, loadThreads } from '@/lib/mail/load';
import { MailClient } from '@/components/mail/MailClient';

export const dynamic = 'force-dynamic';

export default async function MailPage() {
  let data: { threads: Awaited<ReturnType<typeof loadThreads>>; drafts: Awaited<ReturnType<typeof loadDrafts>>; recipients: Awaited<ReturnType<typeof loadRecipients>> } | null = null;
  let loadError: unknown = null;
  try {
    const [threads, drafts, recipients] = await Promise.all([loadThreads(), loadDrafts(), loadRecipients()]);
    data = { threads, drafts, recipients };
  } catch (err) {
    loadError = err;
  }
  const h = await headers();
  const base = process.env.APP_BASE_URL ?? `${h.get('x-forwarded-proto') ?? 'https'}://${h.get('host') ?? ''}`;
  const status = connectionStatus(base.replace(/\/$/, ''));
  return (
    <div>
      <PageHeader title="Mail" description="Every email to and from your customers and leads, grouped into conversations. Read, reply, and keep it all on the contact's history." />
      {data ? (
        <MailClient initialThreads={data.threads} initialDrafts={data.drafts} recipients={data.recipients} sending={status.emailOut} receiving={status.receivingKeySet} baseUrl={status.baseUrl} />
      ) : (
        <EmptyState title="Couldn't load mail" description={describeError(loadError, 'Please try again.')} />
      )}
    </div>
  );
}
