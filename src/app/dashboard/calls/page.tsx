import { headers } from 'next/headers';
import { PageHeader } from '@/components/ui/PageHeader';
import { EmptyState } from '@/components/ui/EmptyState';
import { describeError } from '@/lib/errors';
import { callSettings } from '@/lib/calls/twilio';
import { loadCallable, loadCalls } from '@/lib/calls/load';
import { CallsClient } from '@/components/calls/CallsClient';

export const dynamic = 'force-dynamic';

export default async function CallsPage() {
  let data: { calls: Awaited<ReturnType<typeof loadCalls>>; callable: Awaited<ReturnType<typeof loadCallable>> } | null = null;
  let loadError: unknown = null;
  try {
    const [calls, callable] = await Promise.all([loadCalls(), loadCallable()]);
    data = { calls, callable };
  } catch (err) {
    loadError = err;
  }
  const h = await headers();
  const base = (process.env.APP_BASE_URL ?? `${h.get('x-forwarded-proto') ?? 'https'}://${h.get('host') ?? ''}`).replace(/\/$/, '');
  return (
    <div>
      <PageHeader title="Calls" description="Every call with customers and leads, with who needs a call back. Call from here, log a call you made, and keep it all on the contact's history." />
      {data ? (
        <CallsClient initialCalls={data.calls} callable={data.callable} voice={{ configured: callSettings.configured, record: callSettings.record, transcribe: callSettings.transcribe, softphone: callSettings.softphone, forwarding: Boolean(callSettings.forwardTo), baseUrl: base }} />
      ) : (
        <EmptyState title="Couldn't load calls" description={describeError(loadError, 'Please try again.')} />
      )}
    </div>
  );
}
