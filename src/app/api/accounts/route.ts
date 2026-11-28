import { guarded } from '@/lib/tenancy/guard';
import { NextRequest, NextResponse } from 'next/server';
import { createAccount, listAccounts, type CreateAccountInput } from '@/lib/accounting/chartOfAccounts';
import { apiErrorResponse } from '@/lib/apiError';
import { readJson } from '@/lib/http';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

async function handleGET() {
  try {
    const accounts = await listAccounts();
    return NextResponse.json({ accounts });
  } catch (err) {
    return apiErrorResponse(err);
  }
}

async function handlePOST(request: NextRequest) {
  try {
    const body = (await readJson(request)) as unknown as CreateAccountInput;
    if (!body.name || !body.accountType || !body.accountSubType) {
      return NextResponse.json(
        { error: 'A name, account type, and category are required.' },
        { status: 400 },
      );
    }
    const account = await createAccount(body);
    return NextResponse.json({ account });
  } catch (err) {
    return apiErrorResponse(err);
  }
}

export const GET = guarded({ resource: 'account', method: 'GET' }, handleGET);
export const POST = guarded({ resource: 'account', method: 'POST' }, handlePOST);
