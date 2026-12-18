import { NextResponse } from 'next/server';
import { keyed } from '@/lib/apikeys/gateway';
import { getApAgingSummary, getArAgingSummary, getProfitAndLoss } from '@/lib/accounting/reports';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** The billing overview: profit and loss for the year so far, and what is owed to and by the business. */
export const GET = keyed('billing:read', async () => {
  const [profitAndLoss, receivable, payable] = await Promise.all([getProfitAndLoss('this-year'), getArAgingSummary(), getApAgingSummary()]);
  return NextResponse.json({ profitAndLoss, receivable, payable });
});
