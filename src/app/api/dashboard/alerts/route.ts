import { NextResponse } from 'next/server';
import { alertCounts } from '@/lib/dashboard/alertCounts';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** What the top bar's bells count: urgent agent findings, and work waiting on a person. Never an error: no number is better than a broken bar. */
export async function GET() {
  return NextResponse.json(await alertCounts());
}
