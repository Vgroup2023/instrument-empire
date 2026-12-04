import { asJob } from '@/lib/tenancy/jobs';
import { NextRequest } from 'next/server';
import { and, eq, gt, isNull, like } from 'drizzle-orm';
import { getDb } from '@/db/client';
import { crmActivities } from '@/db/schema';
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
    if (result.duplicate) {
      // The call was first recorded by its transcript or recording; now its outcome and length are known.
      const label = `${report.direction === 'in' ? 'Incoming' : 'Outgoing'} call${report.status !== 'completed' ? ` (${report.status.replace(/-/g, ' ')})` : ''}`;
      await getDb().update(crmActivities).set({ summary: label, ...(report.durationSeconds !== undefined ? { durationSeconds: Math.round(report.durationSeconds) } : {}), updatedAt: new Date() }).where(eq(crmActivities.externalId, report.externalId));
      // A missed call whose voicemail arrived first still needs its call-back task, once.
      if (isMissed(report)) {
        const since = new Date(Date.now() - 24 * 3_600_000);
        const open = await getDb().select({ id: crmActivities.id }).from(crmActivities)
          .where(and(eq(crmActivities.contactId, result.contact.id), eq(crmActivities.kind, 'task'), isNull(crmActivities.doneAt), gt(crmActivities.createdAt, since), like(crmActivities.summary, 'Call back%'))).limit(1);
        if (!open.length) await logActivity({ kind: 'task', contactId: result.contact.id, dealId: result.activity.dealId, summary: `Call back ${result.contact.name}`, detail: 'They called and nobody picked up.', dueAt: new Date(Date.now() + 4 * 3_600_000).toISOString(), actor: 'Inbox' });
      }
    } else {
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
