import { NextResponse } from 'next/server';
import { keyed } from '@/lib/apikeys/gateway';
import { listAccounts } from '@/lib/accounting/chartOfAccounts';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export const GET = keyed('billing:read', async () => NextResponse.json({ accounts: await listAccounts() }));
