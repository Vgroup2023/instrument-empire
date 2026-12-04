import { NextRequest, NextResponse } from 'next/server';
import { apiErrorResponse } from '@/lib/apiError';
import { readJson } from '@/lib/http';
import { asRecord, oneOf } from '@/lib/validation';
import { listChannels, openDeal, openDirect } from '@/lib/chat/service';
import { chatUser } from '@/lib/chat/user';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** The conversations this person can see, with the unread count and the latest message of each. */
export async function GET() {
  try {
    const me = await chatUser();
    return NextResponse.json({ channels: await listChannels(me), me: me ? { id: me.id, name: me.name, role: me.role } : null }, { headers: { 'Cache-Control': 'no-store' } });
  } catch (err) {
    return apiErrorResponse(err);
  }
}

/** { kind: "direct", userId } or { kind: "deal", dealId }: opens (or finds) that conversation. */
export async function POST(request: NextRequest) {
  try {
    const me = await chatUser();
    const body = asRecord(await readJson(request), 'The request');
    const kind = oneOf(body.kind, 'Kind', ['direct', 'deal'] as const);
    const channel = kind === 'direct' ? await openDirect(me, String(body.userId ?? '')) : await openDeal(me, String(body.dealId ?? ''));
    return NextResponse.json({ channel });
  } catch (err) {
    return apiErrorResponse(err);
  }
}
