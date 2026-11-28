import { guarded } from '@/lib/tenancy/guard';
import { NextRequest, NextResponse } from 'next/server';
import { sendToContact } from '@/lib/crm/service';
import { apiErrorResponse } from '@/lib/apiError';
import { readJsonAsUser } from '@/lib/crm/signedBody';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** Sends an email or text to a contact right now and records it on their history. */
async function handlePOST(request: NextRequest) {
  try {
    return NextResponse.json({ activity: await sendToContact(await readJsonAsUser(request)) });
  } catch (err) {
    return apiErrorResponse(err);
  }
}

export const POST = guarded({ resource: 'crm', method: 'POST' }, handlePOST);
