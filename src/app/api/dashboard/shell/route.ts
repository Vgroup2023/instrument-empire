import { NextResponse } from 'next/server';
import { getTenantContext } from '@/lib/tenancy/context';
import { countOpen } from '@/lib/team/tasks';
import { alertCounts } from '@/lib/dashboard/alertCounts';
import { describeContext } from '@/lib/tenancy/shellContext';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * Everything the top bar needs, in one request: the bell counts, the open team tasks and where the person is working.
 * It replaces three separate requests that each had to wake the server and look the person up again.
 * Any part that fails comes back empty rather than as an error: no number is better than a broken bar.
 */
export async function GET() {
  try {
    const ctx = await getTenantContext();
    if (!ctx) return NextResponse.json({ error: 'Sign in required.' }, { status: 401 });
    const [alerts, team, context] = await Promise.all([
      alertCounts(),
      countOpen(ctx.user).catch(() => 0),
      describeContext(ctx).catch(() => null),
    ]);
    return NextResponse.json({ urgent: alerts.urgent, waiting: alerts.waiting, team, context }, { headers: { 'Cache-Control': 'no-store' } });
  } catch {
    return NextResponse.json({ urgent: 0, waiting: 0, team: 0, context: null });
  }
}
