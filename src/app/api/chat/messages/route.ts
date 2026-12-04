import { NextRequest, NextResponse } from 'next/server';
import { apiErrorResponse } from '@/lib/apiError';
import { readJson } from '@/lib/http';
import { asRecord, uuid } from '@/lib/validation';
import { listMessages, postMessage } from '@/lib/chat/service';
import { chatUser } from '@/lib/chat/user';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** ?channel=<id>[&after=<time>]: the latest messages, or only what changed after a moment. */
export async function GET(request: NextRequest) {
  try {
    const channel = uuid(request.nextUrl.searchParams.get('channel'), 'Conversation');
    const messages = await listMessages(await chatUser(), channel, { after: request.nextUrl.searchParams.get('after') });
    return NextResponse.json({ messages, now: new Date().toISOString() }, { headers: { 'Cache-Control': 'no-store' } });
  } catch (err) {
    return apiErrorResponse(err);
  }
}

/** { channelId, body }: writes a message. */
export async function POST(request: NextRequest) {
  try {
    const raw = asRecord(await readJson(request), 'The message');
    return NextResponse.json({ message: await postMessage(await chatUser(), uuid(raw.channelId, 'Conversation'), raw.body) });
  } catch (err) {
    return apiErrorResponse(err);
  }
}
