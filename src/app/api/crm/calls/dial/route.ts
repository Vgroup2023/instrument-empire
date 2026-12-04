import { guarded } from '@/lib/tenancy/guard';
import { NextRequest, NextResponse } from 'next/server';
import { eq } from 'drizzle-orm';
import { getDb } from '@/db/client';
import { crmContacts } from '@/db/schema';
import { apiErrorResponse } from '@/lib/apiError';
import { asRecord, ConflictError, NotFoundError, uuid, ValidationError } from '@/lib/validation';
import { readJsonAsUser } from '@/lib/crm/signedBody';
import { startCall, toE164 } from '@/lib/calls/twilio';
import { publicBase } from '@/lib/calls/webhook';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * { contactId, agentPhone }: rings the person's own phone and, when they answer, connects them to the contact. The finished
 * call is recorded on the contact's history when Twilio reports it.
 */
async function handlePOST(request: NextRequest) {
  try {
    const raw = asRecord(await readJsonAsUser(request), 'The call');
    const contactId = uuid(raw.contactId, 'Contact');
    const agent = toE164(typeof raw.agentPhone === 'string' ? raw.agentPhone : '');
    if (!agent) throw new ValidationError('Enter your own phone number, with the area code, so we can ring you first.');
    const [contact] = await getDb().select().from(crmContacts).where(eq(crmContacts.id, contactId));
    if (!contact) throw new NotFoundError('Contact not found.');
    if (contact.doNotContact) throw new ConflictError(`${contact.name} asked not to be contacted.`);
    const to = toE164(contact.phone);
    if (!to) throw new ValidationError(`${contact.name} has no phone number we can call.`);
    const by = typeof raw.actor === 'string' ? raw.actor : '';
    const base = publicBase(request);
    const q = new URLSearchParams({ dir: 'out', contact: to, by });
    const res = await startCall({ agentPhone: agent, bridgeUrl: `${base}/api/integrations/twilio/bridge?${new URLSearchParams({ to, by })}`, statusUrl: `${base}/api/integrations/twilio/status?${q}` });
    if (!res.ok) throw new ConflictError(res.reason);
    return NextResponse.json({ ok: true, callId: res.sid });
  } catch (err) {
    return apiErrorResponse(err);
  }
}

export const POST = guarded({ resource: 'crm', method: 'POST' }, handlePOST);
