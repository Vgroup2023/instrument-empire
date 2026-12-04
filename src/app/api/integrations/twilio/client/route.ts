import { asJob } from '@/lib/tenancy/jobs';
import { NextRequest } from 'next/server';
import { twilio } from '@/lib/crm/comms';
import { callSettings, clientTwiml, toE164 } from '@/lib/calls/twilio';
import { readTwilio, xmlResponse } from '@/lib/calls/webhook';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** The TwiML app's voice address: a call placed from the browser phone arrives here with the number to dial, and is connected to it. */
async function handlePOST(request: NextRequest) {
  const t = await readTwilio(request);
  if ('status' in t) return t;
  const to = toE164(t.params.To);
  if (!to) return xmlResponse('<?xml version="1.0" encoding="UTF-8"?><Response><Say>That number could not be called.</Say></Response>');
  const q = new URLSearchParams({ dir: 'out', contact: to, by: t.params.by ?? '' });
  return xmlResponse(clientTwiml({
    to, callerId: twilio.from, record: callSettings.record, transcribe: callSettings.transcribe, language: callSettings.language,
    whisperUrl: `${t.base}/api/integrations/twilio/whisper`, statusUrl: `${t.base}/api/integrations/twilio/status?${q}`, transcriptUrl: `${t.base}/api/integrations/twilio/transcript?${q}`,
  }));
}

export const POST = asJob(handlePOST);
