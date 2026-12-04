'use client';

import { useEffect, useState } from 'react';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Field';
import { busy, clock, type PhoneState } from '@/lib/calls/phone';

const KEYS = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '*', '0', '#'];

/** The phone on the Calls page: a number box, the call in progress with mute and a keypad, and a switch to take incoming calls here. */
export function SoftphonePanel({ phone, notice }: {
  phone: { state: PhoneState; start: () => Promise<void>; dial: (n: string, l: string) => Promise<void>; setTakingCalls: (on: boolean) => Promise<void>; answer: () => void; decline: () => void; hangup: () => void; toggleMute: () => void; sendDigit: (d: string) => void };
  notice: string | null;
}) {
  const s = phone.state;
  const [number, setNumber] = useState('');
  const [keypad, setKeypad] = useState(false);
  const [now, setNow] = useState(0);
  useEffect(() => {
    if (s.phase !== 'in-call') return;
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, [s.phase]);

  return (
    <section aria-label="Browser phone" className="rounded-xl2 border border-slate-200 bg-surface p-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-sm font-semibold text-slate-900">Phone in your browser</h2>
        {s.phase !== 'off' && s.phase !== 'error' ? (
          <label className="flex items-center gap-2 text-xs text-slate-600">
            <input type="checkbox" checked={s.takingCalls} onChange={(e) => void phone.setTakingCalls(e.target.checked)} disabled={busy(s)} />
            Take incoming calls here
          </label>
        ) : null}
      </div>

      {s.phase === 'off' ? (
        <div className="mt-2 flex flex-wrap items-center gap-3">
          <p className="text-sm text-slate-600">Call from this computer with a headset or its microphone. Your browser asks to use the microphone the first time.</p>
          <Button onClick={() => void phone.start()}>Open the phone</Button>
        </div>
      ) : null}
      {s.phase === 'error' ? (
        <div className="mt-2 flex flex-wrap items-center gap-3"><p role="alert" className="text-sm text-red-700">{s.error}</p><Button variant="secondary" onClick={() => void phone.start()}>Try again</Button></div>
      ) : null}

      {s.phase === 'idle' ? (
        <div className="mt-3 flex flex-wrap items-end gap-2">
          <div className="min-w-[14rem] flex-1"><Input aria-label="Number to call" type="tel" inputMode="tel" placeholder="Number, for example 713 555 0100" value={number} onChange={(e) => setNumber(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter' && number.trim()) void phone.dial(number.trim(), number.trim()); }} /></div>
          <Button disabled={!number.trim()} onClick={() => void phone.dial(number.trim(), number.trim())}>Call</Button>
        </div>
      ) : null}

      {s.phase === 'incoming' ? (
        <div className="mt-3 flex flex-wrap items-center justify-between gap-3 rounded-lg bg-emerald-50 p-3" role="alert">
          <span className="text-sm font-medium text-emerald-900">Incoming call from {s.peer}</span>
          <span className="flex gap-2"><Button onClick={phone.answer}>Answer</Button><Button variant="secondary" onClick={phone.decline}>Decline</Button></span>
        </div>
      ) : null}

      {s.phase === 'dialing' || s.phase === 'ringing' || s.phase === 'in-call' ? (
        <div className="mt-3 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <span className="text-sm text-slate-800"><strong>{s.peer}</strong> · {s.phase === 'in-call' ? `On the call ${clock(now - (s.startedAt ?? now))}` : s.phase === 'ringing' ? 'Ringing…' : 'Calling…'}</span>
            <span className="flex flex-wrap gap-2">
              {s.phase === 'in-call' ? <><Button variant="secondary" onClick={phone.toggleMute}>{s.muted ? 'Unmute' : 'Mute'}</Button><Button variant="secondary" onClick={() => setKeypad((k) => !k)}>Keypad</Button></> : null}
              <Button variant="danger" onClick={phone.hangup}>Hang up</Button>
            </span>
          </div>
          {notice ? <p className="text-xs text-amber-800">{notice} The other person hears a notice before they are connected.</p> : null}
          {keypad && s.phase === 'in-call' ? <div className="grid max-w-[12rem] grid-cols-3 gap-1.5">{KEYS.map((k) => <button key={k} type="button" onClick={() => phone.sendDigit(k)} className="rounded-lg border border-slate-300 bg-white py-2 text-sm font-medium hover:bg-slate-50">{k}</button>)}</div> : null}
        </div>
      ) : null}
    </section>
  );
}
