import { guarded } from '@/lib/tenancy/guard';
import { NextRequest, NextResponse } from 'next/server';
import { createTransfer, listTransfers, listTransfersPage, type CreateTransferInput } from '@/lib/accounting/transfers';
import { parsePaging } from '@/lib/paging';
import { apiErrorResponse } from '@/lib/apiError';
import { readJson } from '@/lib/http';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

async function handleGET(request: NextRequest) {
  try {
    const paging = parsePaging(request.nextUrl.searchParams);
    if (paging) {
      const { items, total } = await listTransfersPage(paging.limit, paging.offset);
      return NextResponse.json({ transfers: items, total });
    }
    const transfers = await listTransfers();
    return NextResponse.json({ transfers });
  } catch (err) {
    return apiErrorResponse(err);
  }
}

async function handlePOST(request: NextRequest) {
  try {
    const body = (await readJson(request)) as unknown as CreateTransferInput;
    const transfer = await createTransfer(body);
    return NextResponse.json({ transfer });
  } catch (err) {
    return apiErrorResponse(err);
  }
}

export const GET = guarded({ resource: 'transfer', method: 'GET' }, handleGET);
export const POST = guarded({ resource: 'transfer', method: 'POST' }, handlePOST);
