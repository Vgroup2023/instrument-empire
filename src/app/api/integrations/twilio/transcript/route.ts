import { asJob } from '@/lib/tenancy/jobs';
import { NextRequest } from 'next/server';
import { eq, sql } from 'drizzle-orm';
import { getDb } from '@/db/client';
import { crmActivities } from '@/db/schema';
import { ingestCommunication, loadInboundResult } from '@/lib/crm/service';
import { afterInbound } from '@/lib/crm/inbound';
import { parseTranscriptEvent, transcriptLine } from '@/lib/calls/twilio';
import { EMPTY_TWIML, readTwilio, xmlResponse } from '@/lib/calls/webhook';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * Twilio's real-time transcription reports what each side says as the call goes on. Each finished sentence is added to the call's
 * notes on the contact's history, under "Transcript:". When the call ends, a call that came in is read like any other message.
 */
async function handlePOST(request: NextRequest) {
  const t = await readTwilio(request);
  if ('status' in t) return t;
  const e = parseTranscriptEvent(t.params);
  if (!e) return xmlResponse(EMPTY_TWIML);
  const direction = t.query.get('dir') === 'out' ? 'out' : 'in';
  const externalId = `twilio:${e.callSid}`;
  try {
    const db = getDb();
    if (e.event === 'content' && e.final && e.text) {
      const line = transcriptLine(direction, e);
      let updated = await appendLine(externalId, line);
      if (!updated) {
        // The words can arrive before Twilio reports the call itself, so the call is recorded now and completed by its report.
        await ingestCommunication({ channel: 'call', direction, from: direction === 'in' ? t.query.get('from') : undefined, to: direction === 'out' ? t.query.get('contact') : undefined, status: 'in progress', externalId });
        updated = await appendLine(externalId, line);
      }
    } else if (e.event === 'stopped') {
      const [a] = await db.select({ id: crmActivities.id, direction: crmActivities.direction }).from(crmActivities).where(eq(crmActivities.externalId, externalId));
      if (a && a.direction === 'in') {
        const r = await loadInboundResult(a.id);
        if (r) await afterInbound(r);
      }
    }
  } catch (err) {
    console.error('calls: could not add to a transcript', err instanceof Error ? err.message : err);
  }
  return xmlResponse(EMPTY_TWIML);
}

async function appendLine(externalId: string, line: string): Promise<boolean> {
  const rows = await getDb().update(crmActivities)
    .set({ detail: sql`case when coalesce(${crmActivities.detail}, '') like '%Transcript:%' then ${crmActivities.detail} || E'\n' || ${line}
                            when coalesce(${crmActivities.detail}, '') = '' then 'Transcript:' || E'\n' || ${line}
                            else ${crmActivities.detail} || E'\n\n' || 'Transcript:' || E'\n' || ${line} end`, updatedAt: new Date() })
    .where(eq(crmActivities.externalId, externalId)).returning({ id: crmActivities.id });
  return rows.length > 0;
}

export const POST = asJob(handlePOST);
