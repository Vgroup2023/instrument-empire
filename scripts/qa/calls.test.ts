import assert from 'node:assert/strict';

// Settings must be in place before the modules read them.
process.env.TWILIO_ACCOUNT_SID = 'ACtest';
process.env.TWILIO_AUTH_TOKEN = 'test-token';
process.env.TWILIO_FROM = '+17135550100';
process.env.APP_BASE_URL = 'https://erp.example.com';

async function main() {
  const tw = await import('../../src/lib/calls/twilio');
  const log = await import('../../src/lib/calls/log');

  // Signature: the same inputs sign the same way; any change to the URL, a field or the token fails.
  const url = 'https://erp.example.com/api/integrations/twilio/status?dir=in';
  const params = { CallSid: 'CA1', From: '+15551230000', CallStatus: 'completed' };
  const sig = tw.twilioSignature(url, params, 'test-token');
  assert.ok(tw.verifyTwilioSignature(url, params, sig, 'test-token'));
  assert.ok(!tw.verifyTwilioSignature(url + '&x=1', params, sig, 'test-token'), 'a changed URL fails');
  assert.ok(!tw.verifyTwilioSignature(url, { ...params, From: '+1999' }, sig, 'test-token'), 'a changed field fails');
  assert.ok(!tw.verifyTwilioSignature(url, params, sig, 'other-token'), 'another token fails');
  assert.ok(!tw.verifyTwilioSignature(url, params, null, 'test-token'), 'no signature fails');
  // Field order does not matter (Twilio sorts by name).
  assert.equal(tw.twilioSignature(url, { b: '2', a: '1' }, 't'), tw.twilioSignature(url, { a: '1', b: '2' }, 't'));

  assert.equal(tw.toE164('713 555 0100'), '+17135550100');
  assert.equal(tw.toE164('1 (713) 555-0100'), '+17135550100');
  assert.equal(tw.toE164('+44 20 7946 0958'), '+442079460958');
  assert.equal(tw.toE164('555'), null);
  assert.equal(tw.toE164(''), null);

  // Instructions sent back to Twilio: the recording notice appears only when recording is on, and text is escaped.
  const on = tw.bridgeTwiml({ to: '+15551230000', callerId: '+17135550100', record: true, whisperUrl: 'https://x/w', statusUrl: 'https://x/s?a=1&b=2' });
  const off = tw.bridgeTwiml({ to: '+15551230000', callerId: '+17135550100', record: false, whisperUrl: 'https://x/w', statusUrl: 'https://x/s' });
  assert.ok(on.includes('may be recorded') && on.includes('record="record-from-answer-dual"') && on.includes('<Number url="https://x/w">'));
  assert.ok(!off.includes('recorded') && !off.includes('record='));
  assert.ok(on.includes('a=1&amp;b=2'), 'ampersands are escaped');
  assert.ok(tw.inboundTwiml({ forwardTo: '+15559990000', record: false, actionUrl: 'a', recordingUrl: 'r' }).includes('<Number>+15559990000</Number>'));
  assert.ok(!tw.inboundTwiml({ forwardTo: '', record: false, actionUrl: 'a', recordingUrl: 'r' }).includes('<Dial'), 'with no forwarding number the caller leaves a message');
  assert.ok(tw.whisperTwiml().includes('being recorded'));

  // A call report becomes a CRM entry. Only finished calls count; click-to-call is read from the callback address.
  assert.equal(tw.reportFromTwilio({ CallSid: 'CA1', CallStatus: 'ringing' }, {}), null);
  assert.equal(tw.reportFromTwilio({ CallStatus: 'completed' }, {}), null, 'no call id, no entry');
  const inbound = tw.reportFromTwilio({ CallSid: 'CA2', CallStatus: 'no-answer', From: '+15551230000', CallDuration: '0' }, { dir: 'in' })!;
  assert.deepEqual([inbound.direction, inbound.from, inbound.status, inbound.externalId], ['in', '+15551230000', 'no-answer', 'twilio:CA2']);
  assert.ok(tw.isMissed(inbound));
  const out = tw.reportFromTwilio({ CallSid: 'CA3', CallStatus: 'completed', From: '+17135550100', To: '+15557770000', CallDuration: '125', RecordingUrl: 'https://api.twilio.com/rec/RE1' }, { dir: 'out', contact: '+15551230000', by: 'Sam' })!;
  assert.deepEqual([out.direction, out.to, out.durationSeconds], ['out', '+15551230000', 125], 'the contact is the one named in the callback address, not the caller’s phone');
  assert.ok(out.body!.endsWith('RE1.mp3'));
  assert.ok(!tw.isMissed(out));
  assert.equal(tw.reportFromTwilio({ CallSid: 'CA4', CallStatus: 'completed', DialCallStatus: 'busy', From: '+1555' }, { dir: 'in' })!.status, 'busy', 'the dial result wins when there is one');

  // The call log.
  const row = (id: string, over: Partial<import('../../src/lib/calls/log').CallRow>) => ({ id, contactId: 'c', contactName: 'Dana', phone: '555', company: null, dealId: null, direction: 'in' as const, summary: 'Incoming call', detail: null, durationSeconds: 120, createdAt: '2026-12-01T10:00:00Z', handled: false, actor: 'x', ...over });
  const calls = [
    row('answered', {}), row('missed', { summary: 'Incoming call (no answer)', durationSeconds: null }), row('done', { handled: true }),
    row('out', { direction: 'out', handled: true, durationSeconds: 60 }), row('vm', { summary: 'Incoming call (voicemail)', detail: 'Please call about the order' }),
  ];
  assert.equal(log.statusOf('Incoming call (no answer)'), 'no answer');
  assert.equal(log.statusOf('Outgoing call'), 'completed');
  assert.deepEqual(log.filterCalls(calls, 'follow-up').map((c) => c.id), ['answered', 'missed', 'vm']);
  assert.deepEqual(log.filterCalls(calls, 'missed').map((c) => c.id), ['missed', 'vm']);
  assert.deepEqual(log.filterCalls(calls, 'out').map((c) => c.id), ['out']);
  assert.deepEqual(log.filterCalls(calls, 'all', 'about the order').map((c) => c.id), ['vm'], 'search reads the notes');
  const stats = log.callStats(calls);
  assert.deepEqual([stats.total, stats.incoming, stats.outgoing, stats.missed, stats.followUp, stats.avgSeconds], [5, 4, 1, 2, 3, 105]);
  assert.equal(log.formatDuration(125), '2m 05s');
  assert.equal(log.formatDuration(null), '–');


  // ---- the browser phone and transcripts ----
  const { createHmac } = await import('crypto');
  const phone = await import('../../src/lib/calls/phone');
  const token = tw.createVoiceToken({ accountSid: 'ACtest', apiKeySid: 'SKkey', apiKeySecret: 'shh', appSid: 'APapp', identity: 'office', ttlSeconds: 600, nowMs: 1_800_000_000_000 });
  const [h, p, sg] = token.split('.');
  assert.equal(sg, createHmac('sha256', 'shh').update(`${h}.${p}`).digest('base64url'), 'the token is signed with the API key secret');
  const claims = JSON.parse(Buffer.from(p!, 'base64url').toString());
  assert.deepEqual([claims.iss, claims.sub, claims.exp - claims.nbf, claims.grants.identity, claims.grants.voice.outgoing.application_sid, claims.grants.voice.incoming.allow], ['SKkey', 'ACtest', 600, 'office', 'APapp', true]);
  assert.equal(JSON.parse(Buffer.from(h!, 'base64url').toString()).cty, 'twilio-fpa;v=1');
  assert.ok(!token.includes('shh'), 'the secret is never in the token');

  assert.equal(tw.callNotice(false, false), null);
  assert.match(tw.callNotice(true, false)!, /recorded\.$/);
  assert.match(tw.callNotice(false, true)!, /transcribed\.$/);
  assert.match(tw.callNotice(true, true)!, /recorded and transcribed/);
  const tx = tw.clientTwiml({ to: '+15551230000', callerId: '+17135550100', record: false, transcribe: true, whisperUrl: 'https://x/w', statusUrl: 'https://x/s?a=1&b=2', transcriptUrl: 'https://x/t?a=1&b=2', language: 'es-US' });
  assert.ok(tx.includes('<Start><Transcription') && tx.includes('languageCode="es-US"') && tx.includes('track="both_tracks"') && tx.includes('t?a=1&amp;b=2'));
  assert.ok(tx.includes('<Number url="https://x/w">'), 'transcribing counts as something the other person must be told about');
  assert.ok(!tx.includes('<Say>') && !tx.includes('record='), 'the browser caller hears no greeting; recording stays off');
  assert.ok(!tw.clientTwiml({ to: '+1555', callerId: '+1', record: false, whisperUrl: 'w', statusUrl: 's' }).includes('Transcription'), 'no transcription unless asked');
  assert.ok(tw.bridgeTwiml({ to: '+1555', callerId: '+1', record: false, transcribe: true, whisperUrl: 'w', statusUrl: 's', transcriptUrl: 't' }).includes('may be transcribed'));
  const ring = tw.inboundTwiml({ forwardTo: '+15559990000', record: false, browserIdentity: 'office', actionUrl: 'a', recordingUrl: 'r' });
  assert.ok(ring.includes('<Number>+15559990000</Number><Client>office</Client>'), 'a phone and the browsers taking calls ring together');
  assert.ok(tw.inboundTwiml({ forwardTo: '', record: false, browserIdentity: 'office', actionUrl: 'a', recordingUrl: 'r' }).includes('<Client>office</Client>'), 'browsers alone are enough');
  assert.ok(!tw.inboundTwiml({ forwardTo: '', record: false, actionUrl: 'a', recordingUrl: 'r' }).includes('<Dial'), 'nobody to ring: take a message');

  // Transcript events from Twilio.
  assert.equal(tw.parseTranscriptEvent({ TranscriptionEvent: 'transcription-started', CallSid: 'CA9' })!.event, 'started');
  const ev = tw.parseTranscriptEvent({ TranscriptionEvent: 'transcription-content', CallSid: 'CA9', Track: 'inbound_track', Final: 'true', TranscriptionData: JSON.stringify({ transcript: ' Hello there ', confidence: 0.9 }) })!;
  assert.deepEqual([ev.event, ev.text, ev.track, ev.final], ['content', 'Hello there', 'inbound_track', true]);
  assert.equal(tw.parseTranscriptEvent({ TranscriptionEvent: 'transcription-content', CallSid: 'CA9', Final: 'false', TranscriptionData: '{"transcript":"he"}' })!.final, false);
  assert.equal(tw.parseTranscriptEvent({ TranscriptionEvent: 'transcription-content', CallSid: 'CA9', TranscriptionData: 'not json' })!.text, '');
  assert.equal(tw.parseTranscriptEvent({ TranscriptionEvent: 'something-else', CallSid: 'CA9' }), null);
  assert.equal(tw.parseTranscriptEvent({ TranscriptionEvent: 'transcription-stopped' }), null, 'no call id, no event');
  assert.deepEqual([tw.speakerFor('out', 'inbound_track'), tw.speakerFor('out', 'outbound_track'), tw.speakerFor('in', 'inbound_track'), tw.speakerFor('in', 'outbound_track')], ['Us', 'Them', 'Them', 'Us']);
  assert.equal(tw.transcriptLine('in', { track: 'inbound_track', text: 'Is the order ready?' }), 'Them: Is the order ready?');

  // The phone's states.
  const run = (...es: Parameters<typeof phone.phoneReducer>[1][]) => es.reduce(phone.phoneReducer, phone.initialPhone);
  assert.equal(run({ type: 'dial', peer: 'x' }).phase, 'off', 'cannot dial before the phone is open');
  assert.equal(run({ type: 'ready' }).phase, 'idle');
  const talking = run({ type: 'ready' }, { type: 'dial', peer: 'Dana' }, { type: 'ringing' }, { type: 'accepted', at: 5 });
  assert.deepEqual([talking.phase, talking.peer, talking.startedAt], ['in-call', 'Dana', 5]);
  assert.equal(phone.phoneReducer(talking, { type: 'mute', muted: true }).muted, true);
  assert.equal(phone.phoneReducer(phone.phoneReducer(talking, { type: 'mute', muted: true }), { type: 'ended' }).muted, false, 'a new call starts unmuted');
  assert.equal(phone.phoneReducer(talking, { type: 'incoming', peer: 'Pat' }).peer, 'Dana', 'a second caller does not replace the call in progress');
  const incoming = run({ type: 'ready' }, { type: 'incoming', peer: 'Pat' });
  assert.equal(incoming.phase, 'incoming');
  assert.equal(phone.phoneReducer(incoming, { type: 'accepted', at: 9 }).phase, 'in-call');
  assert.equal(phone.phoneReducer(incoming, { type: 'ended' }).phase, 'idle', 'declined or missed goes back to idle');
  assert.equal(run({ type: 'ready' }, { type: 'taking-calls', on: true }, { type: 'dial', peer: 'x' }, { type: 'ended' }).takingCalls, true, 'taking calls survives a call');
  const failed = run({ type: 'ready' }, { type: 'dial', peer: 'x' }, { type: 'failed', message: 'Microphone blocked' });
  assert.deepEqual([failed.phase, failed.error, phone.busy(failed)], ['error', 'Microphone blocked', false]);
  assert.equal(phone.phoneReducer(failed, { type: 'ready' }).phase, 'idle', 'trying again recovers');
  assert.equal(phone.clock(65_000), '1:05');
  assert.ok(phone.busy(talking) && !phone.busy(phone.initialPhone));

  // Settings: the browser phone needs all three of its settings.
  assert.equal(tw.callSettings.softphone, false);
  process.env.TWILIO_API_KEY_SID = 'SKkey'; process.env.TWILIO_API_KEY_SECRET = 'shh'; process.env.TWILIO_TWIML_APP_SID = 'APapp';
  assert.equal(tw.callSettings.softphone, true);
  process.env.CALLS_BROWSER_IDENTITY = 'front desk!';
  assert.equal(tw.callSettings.browserIdentity, 'frontdesk', 'the name is made safe for Twilio');
  delete process.env.CALLS_BROWSER_IDENTITY;

  if (process.env.DATABASE_URL) await withDb(tw);
  console.log('calls: ok');
  process.exit(0);
}

async function withDb(tw: typeof import('../../src/lib/calls/twilio')) {
  const { NextRequest } = await import('next/server');
  const { getDb } = await import('../../src/db/client');
  const { crmContacts, crmActivities } = await import('../../src/db/schema');
  const { eq, like } = await import('drizzle-orm');
  const { POST: status } = await import('../../src/app/api/integrations/twilio/status/route');
  const { POST: recording } = await import('../../src/app/api/integrations/twilio/recording/route');
  const { POST: bridge } = await import('../../src/app/api/integrations/twilio/bridge/route');
  const db = getDb();
  await db.delete(crmContacts).where(like(crmContacts.name, 'QA Calls%'));
  const [c] = await db.insert(crmContacts).values({ name: 'QA Calls Person', phone: '(555) 123-0000' }).returning();

  const call = (route: typeof status, path: string, params: Record<string, string>, sign = true) => {
    const url = `https://erp.example.com${path}`;
    return route(new NextRequest(`http://localhost${path}`, { method: 'POST', body: new URLSearchParams(params), headers: { 'content-type': 'application/x-www-form-urlencoded', ...(sign ? { 'x-twilio-signature': tw.twilioSignature(url, params, 'test-token') } : {}) } }));
  };

  // Not from Twilio: refused, and nothing recorded.
  assert.equal((await call(status, '/api/integrations/twilio/status?dir=in', { CallSid: 'CAqa1', CallStatus: 'no-answer', From: '5551230000' }, false)).status, 401);

  // A missed incoming call is recorded on the matching contact and makes a call-back task, once.
  const missed = { CallSid: 'CAqa1', CallStatus: 'no-answer', From: '+15551230000', CallDuration: '0' };
  assert.equal((await call(status, '/api/integrations/twilio/status?dir=in', missed)).status, 200);
  assert.equal((await call(status, '/api/integrations/twilio/status?dir=in', missed)).status, 200, 'a repeated report is harmless');
  const acts = await db.select().from(crmActivities).where(eq(crmActivities.contactId, c!.id));
  const calls = acts.filter((a) => a.kind === 'call');
  assert.equal(calls.length, 1, 'the same call is recorded once');
  assert.equal(calls[0]!.direction, 'in');
  assert.match(calls[0]!.summary, /no answer/);
  assert.equal(acts.filter((a) => a.kind === 'task' && a.summary.startsWith('Call back')).length, 1, 'one task to call back');

  // A click-to-call report is filed as outgoing on the contact named in the callback address.
  await call(status, '/api/integrations/twilio/status?dir=out&contact=%2B15551230000&by=Sam', { CallSid: 'CAqa2', CallStatus: 'completed', From: '+17135550100', To: '+15557770000', CallDuration: '90' });
  const out = (await db.select().from(crmActivities).where(eq(crmActivities.externalId, 'twilio:CAqa2')))[0]!;
  assert.equal(out.direction, 'out');
  assert.equal(out.contactId, c!.id);
  assert.equal(out.durationSeconds, 90);

  // A recording is attached to the call it belongs to.
  await call(recording, '/api/integrations/twilio/recording', { CallSid: 'CAqa2', RecordingUrl: 'https://api.twilio.com/rec/REqa', RecordingDuration: '90' });
  const withRec = (await db.select().from(crmActivities).where(eq(crmActivities.externalId, 'twilio:CAqa2')))[0]!;
  assert.match(withRec.detail ?? '', /REqa\.mp3/);

  // A voicemail with no earlier report becomes a call of its own.
  await call(recording, '/api/integrations/twilio/recording', { CallSid: 'CAqa3', From: '+15551230000', RecordingUrl: 'https://api.twilio.com/rec/REvm', RecordingDuration: '20' });
  const vm = (await db.select().from(crmActivities).where(eq(crmActivities.externalId, 'twilio:CAqa3')))[0]!;
  assert.match(vm.detail ?? '', /Voicemail/);

  // The bridge answers Twilio with instructions to connect the contact, and refuses anyone else.
  const ok = await call(bridge, '/api/integrations/twilio/bridge?to=%2B15551230000&by=Sam', { CallSid: 'CAqa4' });
  assert.equal(ok.status, 200);
  assert.match(await ok.text(), /<Number>\+15551230000<\/Number>/);
  assert.equal((await call(bridge, '/api/integrations/twilio/bridge?to=%2B15551230000', { CallSid: 'CAqa4' }, false)).status, 401);


  // ---- transcripts and the browser phone, through the real routes ----
  const { POST: transcript } = await import('../../src/app/api/integrations/twilio/transcript/route');
  const { POST: client } = await import('../../src/app/api/integrations/twilio/client/route');
  const content = (sid: string, track: string, text: string, final = 'true') => ({ TranscriptionEvent: 'transcription-content', CallSid: sid, Track: track, Final: final, TranscriptionData: JSON.stringify({ transcript: text }) });
  const T = '/api/integrations/twilio/transcript?dir=in&from=%2B15551230000';
  // Words can arrive before the call report: the call is recorded by its first sentence, and the report completes it.
  await call(transcript, T, content('CAqa5', 'inbound_track', 'Hi, is my order ready?'));
  await call(transcript, T, content('CAqa5', 'outbound_track', 'Yes, it ships today.'));
  await call(transcript, T, content('CAqa5', 'inbound_track', 'partial words', 'false'));
  await call(transcript, T, { TranscriptionEvent: 'transcription-started', CallSid: 'CAqa5' });
  const rows5 = await db.select().from(crmActivities).where(eq(crmActivities.externalId, 'twilio:CAqa5'));
  assert.equal(rows5.length, 1, 'one call, however many sentences');
  assert.equal(rows5[0]!.contactId, c!.id, 'matched to the contact by the caller\u2019s number');
  assert.equal(rows5[0]!.detail, 'Transcript:\nThem: Hi, is my order ready?\nUs: Yes, it ships today.', 'finished sentences only, in order, labelled');
  await call(status, '/api/integrations/twilio/status?dir=in', { CallSid: 'CAqa5', CallStatus: 'completed', From: '+15551230000', CallDuration: '75' });
  const done5 = (await db.select().from(crmActivities).where(eq(crmActivities.externalId, 'twilio:CAqa5')))[0]!;
  assert.deepEqual([done5.summary, done5.durationSeconds], ['Incoming call', 75], 'the report completes the call');
  assert.match(done5.detail ?? '', /^Transcript:/, 'and keeps its transcript');

  // A call we placed is labelled the other way round, and the transcript goes on the contact it was for.
  const O = '/api/integrations/twilio/transcript?dir=out&contact=%2B15551230000&by=Sam';
  await call(transcript, O, content('CAqa6', 'inbound_track', 'Hello, this is Sam.'));
  await call(transcript, O, content('CAqa6', 'outbound_track', 'Hi Sam.'));
  const out6 = (await db.select().from(crmActivities).where(eq(crmActivities.externalId, 'twilio:CAqa6')))[0]!;
  assert.equal(out6.direction, 'out');
  assert.equal(out6.contactId, c!.id);
  assert.equal(out6.detail, 'Transcript:\nUs: Hello, this is Sam.\nThem: Hi Sam.');
  assert.equal((await call(transcript, T, content('CAqa7', 'inbound_track', 'x'), false)).status, 401, 'only Twilio may add to a transcript');

  // A call placed from the browser is connected to the number it sent, and refused without a good one.
  const placed = await call(client, '/api/integrations/twilio/client', { CallSid: 'CAqa8', To: '(555) 123-0000', by: 'Sam' });
  assert.match(await placed.text(), /<Number>\+15551230000<\/Number>/);
  assert.match(await (await call(client, '/api/integrations/twilio/client', { CallSid: 'CAqa9', To: 'abc' })).text(), /could not be called/);
  assert.equal((await call(client, '/api/integrations/twilio/client', { CallSid: 'CAqa8', To: '5551230000' }, false)).status, 401);

  const { loadCalls } = await import('../../src/lib/calls/load');
  assert.ok((await loadCalls()).filter((x) => x.contactId === c!.id).length >= 3);
  await db.delete(crmContacts).where(like(crmContacts.name, 'QA Calls%'));
  console.log('calls (database): ok');
}
main().catch((e) => { console.error(e); process.exit(1); });
