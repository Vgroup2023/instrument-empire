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
  /** Turn what is said into text as the call happens (Twilio real-time transcription). Both people are told. */
  get transcribe() { return process.env.CALLS_TRANSCRIBE === 'on'; },
  get language() { return (process.env.CALLS_LANGUAGE ?? 'en-US').trim() || 'en-US'; },
  /** The in-browser phone: a Twilio API key and a TwiML app that points calls at /api/integrations/twilio/client. */
  get apiKeySid() { return (process.env.TWILIO_API_KEY_SID ?? '').trim(); },
  get apiKeySecret() { return (process.env.TWILIO_API_KEY_SECRET ?? '').trim(); },
  get appSid() { return (process.env.TWILIO_TWIML_APP_SID ?? '').trim(); },
  /** Browsers that are set to take calls all register under this name, so an incoming call rings every one of them. */
  get browserIdentity() { return (process.env.CALLS_BROWSER_IDENTITY ?? 'office').trim().replace(/[^A-Za-z0-9_-]/g, '') || 'office'; },
  get softphone() { return twilio.isConfigured && Boolean(this.apiKeySid && this.apiKeySecret && this.appSid); },
};

export { callNotice } from './twilio-notice';
import { callNotice } from './twilio-notice';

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

const transcriptionStart = (url: string, language: string) => `<Start><Transcription statusCallbackUrl="${xml(url)}" statusCallbackMethod="POST" track="both_tracks" partialResults="false" languageCode="${xml(language)}"/></Start>`;

interface DialOptions {
  to: string;
  callerId: string;
  record: boolean;
  transcribe?: boolean;
  whisperUrl: string;
  statusUrl: string;
  transcriptUrl?: string;
  language?: string;
}

function dialBody(o: DialOptions): string {
  const notified = Boolean(callNotice(o.record, Boolean(o.transcribe)));
  const number = notified ? `<Number url="${xml(o.whisperUrl)}">${xml(o.to)}</Number>` : `<Number>${xml(o.to)}</Number>`;
  const start = o.transcribe && o.transcriptUrl ? transcriptionStart(o.transcriptUrl, o.language ?? 'en-US') : '';
  return `${start}<Dial callerId="${xml(o.callerId)}"${o.record ? ' record="record-from-answer-dual"' : ''} action="${xml(o.statusUrl)}">${number}</Dial>`;
}

/** Connects the person who clicked "Call" (on their own phone) to the contact. The contact hears a notice before they are connected when anything is recorded or transcribed. */
export function bridgeTwiml(o: DialOptions): string {
  const notice = callNotice(o.record, Boolean(o.transcribe));
  return wrap(`<Say>${notice ? `${xml(notice)} Connecting you now.` : 'Connecting you now.'}</Say>${dialBody(o)}`);
}

/** The same, for a call placed from the browser phone: there is no spoken greeting, because the person is already on the line. */
export function clientTwiml(o: DialOptions): string {
  return wrap(dialBody(o));
}

export function whisperTwiml(notice = 'This call is being recorded.'): string {
  return wrap(`<Say>${xml(notice)}</Say>`);
}

/** What happens to an incoming call: ring the forwarding number and any browser phones that are taking calls, or take a message. */
export function inboundTwiml(o: { forwardTo: string; record: boolean; transcribe?: boolean; browserIdentity?: string; actionUrl: string; recordingUrl: string; transcriptUrl?: string; language?: string }): string {
  const text = callNotice(o.record, Boolean(o.transcribe));
  const notice = text ? `<Say>${xml(text)}</Say>` : '';
  const rings = `${o.forwardTo ? `<Number>${xml(o.forwardTo)}</Number>` : ''}${o.browserIdentity ? `<Client>${xml(o.browserIdentity)}</Client>` : ''}`;
  const message = `<Say>Sorry we missed you. Please leave a message after the tone.</Say><Record maxLength="120" playBeep="true" recordingStatusCallback="${xml(o.recordingUrl)}"/>`;
  if (rings) {
    const start = o.transcribe && o.transcriptUrl ? transcriptionStart(o.transcriptUrl, o.language ?? 'en-US') : '';
    return wrap(`${notice}${start}<Dial timeout="20"${o.record ? ' record="record-from-answer-dual"' : ''} action="${xml(o.actionUrl)}">${rings}</Dial>${message}`);
  }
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

// ---------------------------------------------------------------------------------------------- the in-browser phone and transcripts

const b64 = (b: Buffer | string) => Buffer.from(b).toString('base64url');

/** A Twilio access token (a signed JWT) that lets one browser place calls through the TwiML app and, if asked, receive them. */
export function createVoiceToken(o: { accountSid: string; apiKeySid: string; apiKeySecret: string; appSid: string; identity: string; ttlSeconds?: number; nowMs?: number }): string {
  const now = Math.floor((o.nowMs ?? Date.now()) / 1000);
  const header = { typ: 'JWT', alg: 'HS256', cty: 'twilio-fpa;v=1' };
  const payload = {
    jti: `${o.apiKeySid}-${now}`, iss: o.apiKeySid, sub: o.accountSid, nbf: now, exp: now + (o.ttlSeconds ?? 3600),
    grants: { identity: o.identity, voice: { incoming: { allow: true }, outgoing: { application_sid: o.appSid } } },
  };
  const body = `${b64(JSON.stringify(header))}.${b64(JSON.stringify(payload))}`;
  return `${body}.${createHmac('sha256', o.apiKeySecret).update(body).digest('base64url')}`;
}

export interface TranscriptEvent {
  event: 'started' | 'content' | 'stopped' | 'error';
  callSid: string;
  track: string;
  final: boolean;
  text: string;
}

/** Reads one of Twilio's real-time transcription callbacks. Returns null for anything that is not one. */
export function parseTranscriptEvent(p: Record<string, string>): TranscriptEvent | null {
  const kind = (p.TranscriptionEvent ?? '').toLowerCase();
  const event = kind === 'transcription-started' ? 'started' : kind === 'transcription-content' ? 'content' : kind === 'transcription-stopped' ? 'stopped' : kind === 'transcription-error' ? 'error' : null;
  if (!event || !p.CallSid) return null;
  let text = '';
  if (event === 'content') {
    try {
      const data = JSON.parse(p.TranscriptionData ?? '{}') as { transcript?: unknown };
      text = typeof data.transcript === 'string' ? data.transcript.trim() : '';
    } catch {
      text = '';
    }
  }
  return { event, callSid: p.CallSid, track: (p.Track ?? '').toLowerCase(), final: (p.Final ?? 'true').toLowerCase() !== 'false', text };
}

/**
 * Who is speaking. On a call we place (from a phone or the browser), the inbound track is our person and the outbound track is the contact;
 * on a call that came in, the inbound track is the caller and the outbound track is whoever answered.
 */
export function speakerFor(direction: 'in' | 'out', track: string): 'Us' | 'Them' {
  const inbound = track.startsWith('inbound');
  return direction === 'out' ? (inbound ? 'Us' : 'Them') : (inbound ? 'Them' : 'Us');
}

export const transcriptLine = (direction: 'in' | 'out', e: Pick<TranscriptEvent, 'track' | 'text'>) => `${speakerFor(direction, e.track)}: ${e.text}`;
