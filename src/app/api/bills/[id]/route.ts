import { guarded } from '@/lib/tenancy/guard';
import { NextRequest, NextResponse } from 'next/server';
import { deleteBill, getBill, updateBill, type UpdateBillInput } from '@/lib/accounting/bills';
import { apiErrorResponse } from '@/lib/apiError';
import { readJson } from '@/lib/http';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

async function handleGET(_request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await params;
    const bill = await getBill(id);
    return NextResponse.json({ bill });
  } catch (err) {
    return apiErrorResponse(err);
  }
}

async function handlePATCH(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await params;
    const body = (await readJson(request)) as unknown as Omit<UpdateBillInput, 'id'>;
    const bill = await updateBill({ id, ...body });
    return NextResponse.json({ bill });
  } catch (err) {
    return apiErrorResponse(err);
  }
}

async function handleDELETE(_request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await params;
    await deleteBill(id);
    return NextResponse.json({ ok: true });
  } catch (err) {
    return apiErrorResponse(err);
  }
}

export const GET = guarded({ resource: 'bill', method: 'GET' }, handleGET);
export const PATCH = guarded({ resource: 'bill', method: 'PATCH' }, handlePATCH);
export const DELETE = guarded({ resource: 'bill', method: 'DELETE' }, handleDELETE);
