import { guarded } from '@/lib/tenancy/guard';
import { NextRequest, NextResponse } from 'next/server';
import { getAccount, updateAccount, type UpdateAccountInput } from '@/lib/accounting/chartOfAccounts';
import { apiErrorResponse } from '@/lib/apiError';
import { readJson } from '@/lib/http';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

async function handleGET(_request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await params;
    const account = await getAccount(id);
    return NextResponse.json({ account });
  } catch (err) {
    return apiErrorResponse(err);
  }
}

async function handlePATCH(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await params;
    const body = (await readJson(request)) as unknown as Omit<UpdateAccountInput, 'id'>;
    if (!body.syncToken) {
      return NextResponse.json({ error: 'A syncToken is required to update an account.' }, { status: 400 });
    }
    const account = await updateAccount({ id, ...body });
    return NextResponse.json({ account });
  } catch (err) {
    return apiErrorResponse(err);
  }
}

export const GET = guarded({ resource: 'account', method: 'GET' }, handleGET);
export const PATCH = guarded({ resource: 'account', method: 'PATCH' }, handlePATCH);
