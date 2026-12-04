import { guarded } from '@/lib/tenancy/guard';
import { NextResponse } from 'next/server';
import { apiErrorResponse } from '@/lib/apiError';
import { ConflictError } from '@/lib/validation';
import { twilio } from '@/lib/crm/comms';
import { callSettings, createVoiceToken } from '@/lib/calls/twilio';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** A short-lived key for the browser phone. It can place calls through the TwiML app and take incoming ones; the secret never leaves the server. */
async function handleGET() {
  try {
    if (!callSettings.softphone) throw new ConflictError('The browser phone is not set up. Your administrator adds TWILIO_API_KEY_SID, TWILIO_API_KEY_SECRET and TWILIO_TWIML_APP_SID.');
    const token = createVoiceToken({ accountSid: twilio.sid, apiKeySid: callSettings.apiKeySid, apiKeySecret: callSettings.apiKeySecret, appSid: callSettings.appSid, identity: callSettings.browserIdentity, ttlSeconds: 3600 });
    return NextResponse.json({ token, identity: callSettings.browserIdentity, ttlSeconds: 3600 }, { headers: { 'Cache-Control': 'no-store' } });
  } catch (err) {
    return apiErrorResponse(err);
  }
}

export const GET = guarded({ resource: 'crm', method: 'GET' }, handleGET);
