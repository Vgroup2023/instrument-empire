import { guarded } from '@/lib/tenancy/guard';
import { NextRequest, NextResponse } from 'next/server';
import { apiErrorResponse } from '@/lib/apiError';
import { readJson } from '@/lib/http';
import { deleteTaxReturn, getTaxReturn, updateTaxReturn } from '@/lib/tax/service';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

async function handleGET(_request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    return NextResponse.json({ taxReturn: await getTaxReturn((await params).id) });
  } catch (err) {
    return apiErrorResponse(err);
  }
}

async function handlePUT(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    return NextResponse.json({ taxReturn: await updateTaxReturn((await params).id, await readJson(request)) });
  } catch (err) {
    return apiErrorResponse(err);
  }
}

async function handleDELETE(_request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    await deleteTaxReturn((await params).id);
    return NextResponse.json({ ok: true });
  } catch (err) {
    return apiErrorResponse(err);
  }
}

export const GET = guarded({ resource: 'tax', method: 'GET' }, handleGET);
export const PUT = guarded({ resource: 'tax', method: 'PUT' }, handlePUT);
export const DELETE = guarded({ resource: 'tax', method: 'DELETE' }, handleDELETE);
