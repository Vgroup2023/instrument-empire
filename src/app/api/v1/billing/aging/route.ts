import { NextResponse } from 'next/server';
import { keyed } from '@/lib/apikeys/gateway';
import { getApAgingSummary, getArAgingSummary } from '@/lib/accounting/reports';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export const GET = keyed('billing:read', async () => {
  const [receivable, payable] = await Promise.all([getArAgingSummary(), getApAgingSummary()]);
  return NextResponse.json({ receivable, payable });
});
