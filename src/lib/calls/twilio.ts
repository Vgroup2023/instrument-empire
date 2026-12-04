import { createHmac, timingSafeEqual } from 'crypto';
import { twilio } from '@/lib/crm/comms';

// Phone calls through Twilio Voice. Pure helpers (signature check, the instructions Twilio is sent back, how a call report becomes a
// CRM entry) live here so they can be tested without a phone; startCall is the one function that talks to Twilio.

export const callSettings = {
  get configured() { return twilio.isConfigured; },
  /** Where incoming calls ring. Without it, callers are asked to leave a message. */
  get forwardTo() { return (process.env.CALLS_FORWARD_TO ?? '').trim(); },
  /** Recording is off unless the host turns it on; when it is on, both people are told. */
  get record() { return process.env.CALLS_RECORD === 'on'; },
};

/** Twilio signs every request: base64 HMAC-SHA1 of the full URL followed by each posted field (sorted by name) as name then value. */
export function twilioSignature(url: string, params: Record<string, string>, authToken: string): string {
  const data = url + Object.keys(params).sort().map((k) => k + params[k]).join('');
  return createHmac('sha1', authToken).update(data).digest('base64');
}

export function verifyTwilioSignature(url: string, params: Record<string, string>, signature: string | null, authToken: string): boolean {
  if (!authToken || !signature) return false;
  const a = Buffer.from(twilioSignature(url, params, authToken));
  const b = Buffer.from(signature);
  return a.length === b.length && timingSafeEqual(a, b);
}

const xml = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&apos;');
const wrap = (inner: string) => `<?xml version="1.0" encoding="UTF-8"?><Response>${inner}</Response>`;

/** Digits with a leading plus, the form Twilio needs. A ten-digit number is taken as a US or Canadian number. */
export function toE164(raw: string | null | undefined): string | null {
  const s = (raw ?? '').trim();
  const digits = s.replace(/\D/g, '');
  if (digits.length < 8 || digits.length > 15) return null;
  if (s.startsWith('+')) return `+${digits}`;
  if (digits.length === 10) return `+1${digits}`;
  if (digits.length === 11 && digits.startsWith('1')) return `+${digits}`;
  return null;
}

/** Connects the person who clicked to the contact. When recording is on, the contact hears a notice before they are connected. */
export function bridgeTwiml(o: { to: string; callerId: string; record: boolean; whisperUrl: string; statusUrl: string }): string {
  const number = o.record ? `<Number url="${xml(o.whisperUrl)}">${xml(o.to)}</Number>` : `<Number>${xml(o.to)}</Number>`;
  return wrap(`${o.record ? '<Say>This call may be recorded. Connecting you now.</Say>' : '<Say>Connecting you now.</Say>'}<Dial callerId="${xml(o.callerId)}"${o.record ? ' record="record-from-answer-dual"' : ''} action="${xml(o.statusUrl)}">${number}</Dial>`);
}

export function whisperTwiml(): string {
  return wrap('<Say>This call is being recorded.</Say>');
}

/** What happens to an incoming call: ring the forwarding number, or take a message. */
export function inboundTwiml(o: { forwardTo: string; record: boolean; actionUrl: string; recordingUrl: string }): string {
  const notice = o.record ? '<Say>This call may be recorded.</Say>' : '';
  if (o.forwardTo) return wrap(`${notice}<Dial timeout="20"${o.record ? ' record="record-from-answer-dual"' : ''} action="${xml(o.actionUrl)}"><Number>${xml(o.forwardTo)}</Number></Dial><Say>Sorry we missed you. Please leave a message after the tone.</Say><Record maxLength="120" playBeep="true" recordingStatusCallback="${xml(o.recordingUrl)}"/>`);
  return wrap(`${notice}<Say>Thank you for calling. Please leave a message after the tone.</Say><Record maxLength="120" playBeep="true" recordingStatusCallback="${xml(o.recordingUrl)}"/>`);
}

export const TERMINAL = new Set(['completed', 'busy', 'no-answer', 'failed', 'canceled']);

export interface CallReport {
  channel: 'call';
  direction: 'in' | 'out';
  from?: string;
  to?: string;
  status: string;
  durationSeconds?: number;
  body?: string;
  externalId: string;
  name?: string;
}

/**
 * Turns Twilio's report of a finished call into what the CRM records. Calls started with click-to-call carry the contact's
 * number and who made the call in the address Twilio calls back (dir=out), because the report itself names the caller's phone.
 */
export function reportFromTwilio(p: Record<string, string>, q: { dir?: string | null; contact?: string | null; by?: string | null }): CallReport | null {
  const status = (p.DialCallStatus || p.CallStatus || '').toLowerCase();
  const sid = p.CallSid;
  if (!sid || !TERMINAL.has(status)) return null;
  const secs = Number(p.DialCallDuration || p.CallDuration);
  const base = { channel: 'call' as const, status, durationSeconds: Number.isFinite(secs) ? secs : undefined, externalId: `twilio:${sid}`, body: p.RecordingUrl ? `Recording: ${p.RecordingUrl}.mp3` : undefined };
  if (q.dir === 'out') return { ...base, direction: 'out', to: q.contact ?? undefined };
  return { ...base, direction: 'in', from: p.From };
}

export const isMissed = (r: { direction: string; status: string; durationSeconds?: number }) => r.direction === 'in' && (r.status !== 'completed' || !r.durationSeconds);

/** Asks Twilio to ring the person's own phone first and, when they answer, connect them to the contact. Returns the call's id. */
export async function startCall(o: { agentPhone: string; bridgeUrl: string; statusUrl: string }): Promise<{ ok: true; sid: string } | { ok: false; reason: string }> {
  if (!twilio.isConfigured) return { ok: false, reason: 'Calling is not set up. Add TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN and TWILIO_FROM in the environment.' };
  try {
    const res = await fetch(`https://api.twilio.com/2010-04-01/Accounts/${encodeURIComponent(twilio.sid)}/Calls.json`, {
      method: 'POST',
      headers: { Authorization: `Basic ${Buffer.from(`${twilio.sid}:${twilio.token}`).toString('base64')}`, 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ To: o.agentPhone, From: twilio.from, Url: o.bridgeUrl, StatusCallback: o.statusUrl, StatusCallbackEvent: 'completed' }),
      signal: AbortSignal.timeout(8000),
    });
    const data = (await res.json().catch(() => ({}))) as { sid?: string; message?: string };
    if (!res.ok || !data.sid) return { ok: false, reason: data.message ?? `Twilio refused the call (${res.status}).` };
    return { ok: true, sid: data.sid };
  } catch (err) {
    return { ok: false, reason: err instanceof Error ? err.message : 'The call could not be started.' };
  }
}
