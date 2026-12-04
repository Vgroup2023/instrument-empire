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

  const { loadCalls } = await import('../../src/lib/calls/load');
  assert.ok((await loadCalls()).filter((x) => x.contactId === c!.id).length >= 3);
  await db.delete(crmContacts).where(like(crmContacts.name, 'QA Calls%'));
  console.log('calls (database): ok');
}
main().catch((e) => { console.error(e); process.exit(1); });
