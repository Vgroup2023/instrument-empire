// The browser phone's states, as plain rules so they can be tested without a microphone or a phone line.

export type PhonePhase = 'off' | 'idle' | 'dialing' | 'ringing' | 'in-call' | 'incoming' | 'error';

export interface PhoneState {
  phase: PhonePhase;
  /** Who is on the line or ringing: a name or a number. */
  peer: string;
  muted: boolean;
  /** This browser is registered to ring when someone calls in. */
  takingCalls: boolean;
  startedAt: number | null;
  error: string | null;
}

export type PhoneEvent =
  | { type: 'ready' }
  | { type: 'failed'; message: string }
  | { type: 'dial'; peer: string }
  | { type: 'ringing' }
  | { type: 'accepted'; at: number }
  | { type: 'incoming'; peer: string }
  | { type: 'ended' }
  | { type: 'mute'; muted: boolean }
  | { type: 'taking-calls'; on: boolean };

export const initialPhone: PhoneState = { phase: 'off', peer: '', muted: false, takingCalls: false, startedAt: null, error: null };

export function phoneReducer(s: PhoneState, e: PhoneEvent): PhoneState {
  switch (e.type) {
    case 'ready': return s.phase === 'off' || s.phase === 'error' ? { ...s, phase: 'idle', error: null } : s;
    case 'failed': return { ...initialPhone, takingCalls: false, phase: 'error', error: e.message };
    case 'dial': return s.phase === 'idle' ? { ...s, phase: 'dialing', peer: e.peer, muted: false, startedAt: null, error: null } : s;
    case 'ringing': return s.phase === 'dialing' ? { ...s, phase: 'ringing' } : s;
    case 'accepted': return s.phase === 'dialing' || s.phase === 'ringing' || s.phase === 'incoming' ? { ...s, phase: 'in-call', startedAt: e.at } : s;
    // A second call while one is going on is turned away by the page; the state keeps the one in progress.
    case 'incoming': return s.phase === 'idle' ? { ...s, phase: 'incoming', peer: e.peer, muted: false, startedAt: null } : s;
    case 'ended': return s.phase === 'off' || s.phase === 'error' ? s : { ...s, phase: 'idle', peer: '', muted: false, startedAt: null };
    case 'mute': return s.phase === 'in-call' ? { ...s, muted: e.muted } : s;
    case 'taking-calls': return s.phase === 'off' || s.phase === 'error' ? s : { ...s, takingCalls: e.on };
  }
}

/** "1:05" for a call that has run 65 seconds. */
export function clock(ms: number): string {
  const s = Math.max(0, Math.floor(ms / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

export const busy = (s: PhoneState) => s.phase === 'dialing' || s.phase === 'ringing' || s.phase === 'in-call' || s.phase === 'incoming';
