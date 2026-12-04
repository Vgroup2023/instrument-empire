import { asJob } from '@/lib/tenancy/jobs';
import { NextRequest } from 'next/server';
import { callSettings, inboundTwiml } from '@/lib/calls/twilio';
import { readTwilio, xmlResponse } from '@/lib/calls/webhook';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** Point the Twilio number's "a call comes in" setting here. It rings CALLS_FORWARD_TO and any browser phone taking calls, or takes a message if there is nobody to ring or nobody answers. */
async function handlePOST(request: NextRequest) {
  const t = await readTwilio(request);
  if ('status' in t) return t;
  const q = new URLSearchParams({ dir: 'in', from: t.params.From ?? '' });
  return xmlResponse(inboundTwiml({
    forwardTo: callSettings.forwardTo, record: callSettings.record, transcribe: callSettings.transcribe, language: callSettings.language,
    // Browsers that are set to take calls ring too; with none registered, this adds nothing.
    browserIdentity: callSettings.softphone ? callSettings.browserIdentity : undefined,
    actionUrl: `${t.base}/api/integrations/twilio/status?dir=in`, recordingUrl: `${t.base}/api/integrations/twilio/recording`, transcriptUrl: `${t.base}/api/integrations/twilio/transcript?${q}`,
  }));
}

export const POST = asJob(handlePOST);
