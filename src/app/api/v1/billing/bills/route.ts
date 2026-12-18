import { NextResponse } from 'next/server';
import { keyed } from '@/lib/apikeys/gateway';
import { listBills } from '@/lib/accounting/bills';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export const GET = keyed('billing:read', async () => NextResponse.json({ bills: await listBills() }));
