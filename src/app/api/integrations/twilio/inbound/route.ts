import { asJob } from '@/lib/tenancy/jobs';
import { NextRequest } from 'next/server';
import { callSettings, inboundTwiml } from '@/lib/calls/twilio';
import { readTwilio, xmlResponse } from '@/lib/calls/webhook';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** Point the Twilio number's "a call comes in" setting here. It rings CALLS_FORWARD_TO, or takes a message if that is not set or nobody answers. */
async function handlePOST(request: NextRequest) {
  const t = await readTwilio(request);
  if ('status' in t) return t;
  return xmlResponse(inboundTwiml({ forwardTo: callSettings.forwardTo, record: callSettings.record, actionUrl: `${t.base}/api/integrations/twilio/status?dir=in`, recordingUrl: `${t.base}/api/integrations/twilio/recording` }));
}

export const POST = asJob(handlePOST);
