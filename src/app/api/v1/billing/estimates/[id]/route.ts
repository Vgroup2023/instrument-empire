import { NextRequest, NextResponse } from 'next/server';
import { keyed } from '@/lib/apikeys/gateway';
import { getEstimate } from '@/lib/accounting/estimates';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export const GET = keyed('billing:read', async (_r: NextRequest, { params }: { params: Promise<{ id: string }> }) => NextResponse.json({ estimate: await getEstimate((await params).id) }));
