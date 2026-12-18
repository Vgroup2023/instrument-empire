import { NextResponse } from 'next/server';
import { keyed } from '@/lib/apikeys/gateway';
import { listExpenses } from '@/lib/accounting/expenses';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export const GET = keyed('billing:read', async () => NextResponse.json({ expenses: await listExpenses() }));
