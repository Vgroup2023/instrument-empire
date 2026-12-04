import { NextResponse } from 'next/server';
import { getCurrentUser } from '@/lib/auth/current';
import { unifiedInbox } from '@/lib/inbox/unified';
import { apiErrorResponse } from '@/lib/apiError';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** Everything waiting on this person from every part of the app (see lib/inbox/unified.ts). Only the parts they may open appear. */
export async function GET() {
  try {
    const me = await getCurrentUser();
    if (!me) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    return NextResponse.json({ items: await unifiedInbox(me) }, { headers: { 'Cache-Control': 'no-store' } });
  } catch (err) {
    return apiErrorResponse(err);
  }
}
