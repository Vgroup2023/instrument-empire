import { asJob } from '@/lib/tenancy/jobs';
import { NextRequest } from 'next/server';
import { eq, sql } from 'drizzle-orm';
import { getDb } from '@/db/client';
import { crmActivities } from '@/db/schema';
import { ingestCommunication } from '@/lib/crm/service';
import { afterInbound } from '@/lib/crm/inbound';
import { EMPTY_TWIML, readTwilio, xmlResponse } from '@/lib/calls/webhook';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** A recording or voicemail is ready. It is added to the call on the contact's history (or, for a voicemail, the call is recorded now). */
async function handlePOST(request: NextRequest) {
  const t = await readTwilio(request);
  if ('status' in t) return t;
  const sid = t.params.CallSid;
  const url = t.params.RecordingUrl;
  if (!sid || !url) return xmlResponse(EMPTY_TWIML);
  const note = `Recording: ${url}.mp3`;
  try {
    const db = getDb();
    const updated = await db.update(crmActivities)
      .set({ detail: sql`case when ${crmActivities.detail} is null or ${crmActivities.detail} = '' then ${note} else ${crmActivities.detail} || E'\n' || ${note} end`, updatedAt: new Date() })
      .where(eq(crmActivities.externalId, `twilio:${sid}`)).returning({ id: crmActivities.id });
    if (!updated.length && t.params.From) {
      const secs = Number(t.params.RecordingDuration);
      const result = await ingestCommunication({ channel: 'call', direction: 'in', from: t.params.From, status: 'completed', durationSeconds: Number.isFinite(secs) ? secs : undefined, body: `Voicemail. ${note}`, externalId: `twilio:${sid}` });
      if (!result.duplicate) await afterInbound(result);
    }
  } catch (err) {
    console.error('calls: could not attach a recording', err instanceof Error ? err.message : err);
  }
  return xmlResponse(EMPTY_TWIML);
}

export const POST = asJob(handlePOST);
