'use client';

import { useCallback, useEffect, useReducer, useRef } from 'react';
import type { Call, Device } from '@twilio/voice-sdk';
import { crmCall, loadActor } from '@/components/crm/api';
import { initialPhone, phoneReducer } from '@/lib/calls/phone';

// The browser phone: Twilio's Voice SDK, started only when someone opens the phone (so the page loads without it).
// The microphone is asked for when the first call starts, not before.

interface Token { token: string; identity: string; ttlSeconds: number }

export function useSoftphone() {
  const [state, dispatch] = useReducer(phoneReducer, initialPhone);
  const device = useRef<Device | null>(null);
  const call = useRef<Call | null>(null);
  const alive = useRef(true);

  useEffect(() => { alive.current = true; return () => { alive.current = false; device.current?.destroy(); device.current = null; }; }, []);

  const attach = useCallback((c: Call) => {
    call.current = c;
    c.on('ringing', () => dispatch({ type: 'ringing' }));
    c.on('accept', () => dispatch({ type: 'accepted', at: Date.now() }));
    const done = () => { call.current = null; dispatch({ type: 'ended' }); };
    c.on('disconnect', done); c.on('cancel', done); c.on('reject', done);
    c.on('error', (e: { message?: string }) => { call.current = null; dispatch({ type: 'failed', message: e.message ?? 'The call failed.' }); });
  }, []);

  const start = useCallback(async () => {
    if (device.current) return;
    try {
      const { token } = await crmCall<Token>('/api/crm/calls/token');
      const { Device: Dev } = await import('@twilio/voice-sdk');
      const d = new Dev(token, { closeProtection: true, codecPreferences: ['opus', 'pcmu'] as never });
      d.on('error', (e: { message?: string }) => { if (alive.current) dispatch({ type: 'failed', message: e.message ?? 'The phone had a problem.' }); });
      d.on('incoming', (c: Call) => {
        // One call at a time: a second caller is turned away and rings elsewhere.
        if (call.current) { c.reject(); return; }
        dispatch({ type: 'incoming', peer: c.parameters.From?.replace(/^client:/, '') || 'Unknown caller' });
        attach(c);
      });
      d.on('tokenWillExpire', async () => { try { d.updateToken((await crmCall<Token>('/api/crm/calls/token')).token); } catch { /* the phone stops working at expiry; reopening it fixes that */ } });
      device.current = d;
      dispatch({ type: 'ready' });
    } catch (e) {
      dispatch({ type: 'failed', message: e instanceof Error ? e.message : 'The phone could not start.' });
    }
  }, [attach]);

  const dial = useCallback(async (number: string, label: string) => {
    await start();
    const d = device.current;
    if (!d) return;
    dispatch({ type: 'dial', peer: label || number });
    try {
      attach(await d.connect({ params: { To: number, by: loadActor() } }));
    } catch (e) {
      dispatch({ type: 'failed', message: e instanceof Error ? e.message : 'The call could not be placed.' });
    }
  }, [start, attach]);

  const setTakingCalls = useCallback(async (on: boolean) => {
    await start();
    const d = device.current;
    if (!d) return;
    try {
      if (on) await d.register(); else await d.unregister();
      dispatch({ type: 'taking-calls', on });
    } catch (e) {
      dispatch({ type: 'failed', message: e instanceof Error ? e.message : 'The phone could not be set to take calls.' });
    }
  }, [start]);

  return {
    state, start, dial, setTakingCalls,
    answer: () => call.current?.accept(),
    decline: () => { call.current?.reject(); },
    hangup: () => { call.current?.disconnect(); },
    toggleMute: () => { const c = call.current; if (!c) return; const next = !c.isMuted(); c.mute(next); dispatch({ type: 'mute', muted: next }); },
    sendDigit: (d: string) => call.current?.sendDigits(d),
  };
}
