import { NextRequest, NextResponse } from 'next/server';
import { apiErrorResponse } from '@/lib/apiError';
import { readJson } from '@/lib/http';
import { asRecord, uuid } from '@/lib/validation';
import { markRead } from '@/lib/chat/service';
import { chatUser } from '@/lib/chat/user';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** { channelId }: marks the conversation read for this person. */
export async function POST(request: NextRequest) {
  try {
    await markRead(await chatUser(), uuid(asRecord(await readJson(request), 'The request').channelId, 'Conversation'));
    return NextResponse.json({ ok: true });
  } catch (err) {
    return apiErrorResponse(err);
  }
}
