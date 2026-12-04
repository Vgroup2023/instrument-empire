import { PageHeader } from '@/components/ui/PageHeader';
import { EmptyState } from '@/components/ui/EmptyState';
import { describeError } from '@/lib/errors';
import { listChannels } from '@/lib/chat/service';
import { chatUser } from '@/lib/chat/user';
import { ChatClient } from '@/components/chat/ChatClient';

export const dynamic = 'force-dynamic';

export default async function ChatPage({ searchParams }: { searchParams: Promise<{ deal?: string; channel?: string }> }) {
  const { deal, channel } = await searchParams;
  const me = await chatUser();
  let channels: Awaited<ReturnType<typeof listChannels>> | null = null;
  let loadError: unknown = null;
  try {
    channels = await listChannels(me);
  } catch (err) {
    loadError = err;
  }
  return (
    <div>
      <PageHeader title="Chat" description="Talk to your team without leaving the work: everyone, your department, a deal, or one colleague. Messages stay in the application." />
      {channels && me ? (
        <ChatClient initialChannels={channels} me={{ id: me.id!, name: me.name, canWrite: me.role !== 'viewer' }} openDeal={deal ?? null} openChannel={channel ?? null} />
      ) : (
        <EmptyState title="Chat is not available" description={describeError(loadError, 'Sign in with your own account to use chat.')} />
      )}
    </div>
  );
}
