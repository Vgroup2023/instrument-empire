import { guarded } from '@/lib/tenancy/guard';
import { NextRequest, NextResponse } from 'next/server';
import { deleteExpense, getExpense, updateExpense, type UpdateExpenseInput } from '@/lib/accounting/expenses';
import { apiErrorResponse } from '@/lib/apiError';
import { readJson } from '@/lib/http';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

async function handleGET(_request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await params;
    const expense = await getExpense(id);
    return NextResponse.json({ expense });
  } catch (err) {
    return apiErrorResponse(err);
  }
}

async function handlePATCH(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await params;
    const body = (await readJson(request)) as unknown as Omit<UpdateExpenseInput, 'id'>;
    const expense = await updateExpense({ id, ...body });
    return NextResponse.json({ expense });
  } catch (err) {
    return apiErrorResponse(err);
  }
}

async function handleDELETE(_request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await params;
    await deleteExpense(id);
    return NextResponse.json({ ok: true });
  } catch (err) {
    return apiErrorResponse(err);
  }
}

export const GET = guarded({ resource: 'expense', method: 'GET' }, handleGET);
export const PATCH = guarded({ resource: 'expense', method: 'PATCH' }, handlePATCH);
export const DELETE = guarded({ resource: 'expense', method: 'DELETE' }, handleDELETE);
