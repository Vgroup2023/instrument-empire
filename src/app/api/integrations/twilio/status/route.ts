import { asJob } from '@/lib/tenancy/jobs';
import { NextRequest } from 'next/server';
import { ingestCommunication, logActivity } from '@/lib/crm/service';
import { afterInbound } from '@/lib/crm/inbound';
import { isMissed, reportFromTwilio } from '@/lib/calls/twilio';
import { EMPTY_TWIML, readTwilio, xmlResponse } from '@/lib/calls/webhook';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** Twilio reports a finished call here. It is recorded on the contact's history, and a missed incoming call becomes a task to call back. */
async function handlePOST(request: NextRequest) {
  const t = await readTwilio(request);
  if ('status' in t) return t;
  const report = reportFromTwilio(t.params, { dir: t.query.get('dir'), contact: t.query.get('contact'), by: t.query.get('by') });
  if (!report) return xmlResponse(EMPTY_TWIML);
  try {
    const result = await ingestCommunication(report);
    if (!result.duplicate) {
      if (isMissed(report)) {
        await logActivity({ kind: 'task', contactId: result.contact.id, dealId: result.activity.dealId, summary: `Call back ${result.contact.name}`, detail: 'They called and nobody picked up.', dueAt: new Date(Date.now() + 4 * 3_600_000).toISOString(), actor: 'Inbox' });
      }
      await afterInbound(result);
    }
  } catch (err) {
    console.error('calls: could not record a call report', err instanceof Error ? err.message : err);
  }
  return xmlResponse(EMPTY_TWIML);
}

export const POST = asJob(handlePOST);
