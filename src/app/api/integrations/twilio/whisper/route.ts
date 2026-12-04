import { asJob } from '@/lib/tenancy/jobs';
import { NextRequest } from 'next/server';
import { callNotice, callSettings, whisperTwiml } from '@/lib/calls/twilio';
import { readTwilio, xmlResponse } from '@/lib/calls/webhook';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** Played to the person being called, before they are connected, when recording is on. */
async function handlePOST(request: NextRequest) {
  const t = await readTwilio(request);
  if ('status' in t) return t;
  return xmlResponse(whisperTwiml(callNotice(callSettings.record, callSettings.transcribe) ?? undefined));
}

export const POST = asJob(handlePOST);
