'use client';

import { useMemo, useState } from 'react';
import Link from 'next/link';
import { Button } from '@/components/ui/Button';
import { Badge } from '@/components/ui/Badge';
import { Input, Label, Select, Textarea } from '@/components/ui/Field';
import { Modal } from '@/components/ui/Modal';
import { useToast } from '@/components/ui/Toast';
import { crmCall, loadActor } from '@/components/crm/api';
import { SoftphonePanel } from './SoftphonePanel';
import { useSoftphone } from './useSoftphone';
import { callNotice } from '@/lib/calls/twilio-notice';
import { callStats, filterCalls, formatDuration, isMissedCall, needsFollowUp, statusOf, type CallFilter, type CallRow } from '@/lib/calls/log';

const when = (iso: string) => new Date(iso).toLocaleString([], { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
const PHONE_KEY = 'calls-agent-phone';
const readPhone = () => { try { return localStorage.getItem(PHONE_KEY) ?? ''; } catch { return ''; } };
const savePhone = (p: string) => { try { localStorage.setItem(PHONE_KEY, p); } catch { /* storage can be blocked */ } };

export function CallsClient({ initialCalls, callable, voice }: {
  initialCalls: CallRow[]; callable: { id: string; name: string; phone: string; company: string | null }[];
  voice: { configured: boolean; record: boolean; transcribe: boolean; softphone: boolean; forwarding: boolean; baseUrl: string };
}) {
  const { notify } = useToast();
  const phone = useSoftphone();
  const [calls, setCalls] = useState(initialCalls);
  const [filter, setFilter] = useState<CallFilter>(initialCalls.some(needsFollowUp) ? 'follow-up' : 'all');
  const [q, setQ] = useState('');
  const [open, setOpen] = useState<string | null>(null);
  const [dialing, setDialing] = useState<{ id: string; name: string; phone: string } | null>(null);
  const [logging, setLogging] = useState(false);

  const stats = useMemo(() => callStats(calls), [calls]);
  const list = useMemo(() => filterCalls(calls, filter, q), [calls, filter, q]);

  async function refresh() {
    setCalls((await crmCall<{ calls: CallRow[] }>('/api/crm/calls')).calls);
  }
  async function handled(c: CallRow) {
    try {
      await crmCall(`/api/crm/activities/${c.id}`, 'PATCH', { done: true });
      await refresh();
      notify('Marked handled.');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'That did not work.', 'error');
    }
  }
  const tab = (key: CallFilter, label: string, n?: number) => (
    <button key={key} type="button" role="tab" aria-selected={filter === key} onClick={() => setFilter(key)}
      className={`rounded-md px-3 py-1.5 text-sm font-medium ${filter === key ? 'push push-navy bg-royal-gradient text-white' : 'push push-light bg-white text-slate-600 hover:bg-slate-100'}`}>{label}{n ? ` (${n})` : ''}</button>
  );

  return (
    <div className="space-y-4">
      {!voice.configured ? (
        <div className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">
          <strong>Calling from here is not set up.</strong> Your administrator adds the Twilio settings (TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN and TWILIO_FROM, see the guide, Part 16.1). You can still log calls by hand, and calls reported by your phone system appear here.
        </div>
      ) : (
        <div className="rounded-lg border border-slate-200 bg-white p-3 text-xs text-slate-600">
          Point your Twilio number&apos;s <em>a call comes in</em> setting at <code className="break-all">{voice.baseUrl}/api/integrations/twilio/inbound</code> and its status callback at <code className="break-all">{voice.baseUrl}/api/integrations/twilio/status</code>.
          {voice.forwarding ? ' Incoming calls ring your forwarding number.' : ' Incoming calls take a message (set CALLS_FORWARD_TO to ring a phone first).'}
          {voice.record ? ' Recording is on: both people hear a notice.' : ' Recording is off.'}
          {voice.transcribe ? ' Transcripts are on: calls are typed up as they happen and added to the call.' : ' Transcripts are off.'}
          {!voice.softphone ? ' The browser phone is not set up (see the guide, Part 16.1).' : ''}
        </div>
      )}

      {voice.softphone ? <SoftphonePanel phone={phone} notice={callNotice(voice.record, voice.transcribe)} /> : null}

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
        {([['Calls', stats.total], ['Incoming', stats.incoming], ['Outgoing', stats.outgoing], ['Missed', stats.missed], ['Average length', formatDuration(stats.avgSeconds)]] as const).map(([label, v]) => (
          <div key={label} className="rounded-xl2 border border-slate-200 bg-surface p-3"><div className="text-xs text-slate-500">{label}</div><div className="text-xl font-semibold text-slate-900">{v}</div></div>
        ))}
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div role="tablist" aria-label="Call filters" className="inline-flex flex-wrap rounded-lg border border-slate-200 bg-white p-0.5">
          {tab('follow-up', 'Needs a call back', stats.followUp)}{tab('all', 'All')}{tab('missed', 'Missed', stats.missed)}{tab('out', 'Outgoing')}
        </div>
        <div className="flex items-center gap-2">
          <Input aria-label="Search calls" placeholder="Search calls" value={q} onChange={(e) => setQ(e.target.value)} className="w-52" />
          <Button variant="secondary" onClick={() => setLogging(true)}>Log a call</Button>
        </div>
      </div>

      <ul className="divide-y divide-slate-100 rounded-xl2 border border-slate-200 bg-surface" aria-label="Calls">
        {list.length === 0 ? <li className="px-5 py-12 text-center text-sm text-slate-500">{filter === 'follow-up' ? 'No one is waiting for a call back.' : q ? 'No calls match that search.' : 'No calls yet. Calls you make or log, and calls your phone system reports, appear here.'}</li> : null}
        {list.map((c) => {
          const status = statusOf(c.summary);
          return (
            <li key={c.id} className="px-4 py-3">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <button type="button" onClick={() => setOpen(open === c.id ? null : c.id)} className="min-w-0 flex-1 text-left">
                  <span className="flex flex-wrap items-center gap-2">
                    <span aria-hidden>{c.direction === 'in' ? (isMissedCall(c) ? '📵' : '📞') : '📲'}</span>
                    <span className="font-medium text-slate-900">{c.contactName}</span>
                    {c.company ? <span className="text-sm text-slate-500">{c.company}</span> : null}
                    <Badge tone={isMissedCall(c) ? 'danger' : 'neutral'}>{c.direction === 'in' ? 'Incoming' : 'Outgoing'}{status !== 'completed' ? ` · ${status}` : ''}</Badge>
                    {needsFollowUp(c) ? <Badge tone="warning">Needs a call back</Badge> : null}
                  </span>
                  <span className="mt-0.5 block text-xs text-slate-500">{when(c.createdAt)} · {formatDuration(c.durationSeconds)}{c.phone ? ` · ${c.phone}` : ''}{c.detail ? ` · ${c.detail.replace(/\s+/g, ' ').slice(0, 90)}` : ''}</span>
                </button>
                <div className="flex flex-wrap gap-2">
                  {c.contactId && c.phone && voice.softphone ? <Button size="sm" onClick={() => void phone.dial(c.phone!, c.contactName)}>Call here</Button> : null}
                  {c.contactId && c.phone ? <Button size="sm" variant={voice.softphone ? 'secondary' : 'primary'} onClick={() => setDialing({ id: c.contactId!, name: c.contactName, phone: c.phone! })} disabled={!voice.configured}>{voice.softphone ? 'Ring my phone' : 'Call'}</Button> : null}
                  {needsFollowUp(c) ? <Button size="sm" variant="secondary" onClick={() => handled(c)}>Mark handled</Button> : null}
                  <Link prefetch={false} href="/dashboard/crm" className="rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50">Open in CRM</Link>
                </div>
              </div>
              {open === c.id ? <div className="mt-2 whitespace-pre-wrap rounded-lg bg-slate-50 p-3 text-sm text-slate-700">{c.detail ?? 'No notes or transcript were recorded for this call.'}{c.detail?.includes('Recording: ') ? <RecordingLinks text={c.detail} /> : null}</div> : null}
            </li>
          );
        })}
      </ul>

      {dialing ? <DialModal target={dialing} record={voice.record} onClose={() => setDialing(null)} onStarted={() => { setDialing(null); notify('Ringing your phone now. Answer it and we will connect you.'); }} /> : null}
      {logging ? <LogModal callable={callable} onClose={() => setLogging(false)} onSaved={async () => { setLogging(false); await refresh(); notify('Call logged on the contact’s history.'); }} /> : null}
    </div>
  );
}

function RecordingLinks({ text }: { text: string }) {
  const urls = [...text.matchAll(/Recording: (https:\/\/\S+)/g)].map((m) => m[1]!);
  return <span className="mt-2 flex flex-wrap gap-2">{urls.map((u) => <a key={u} href={u} target="_blank" rel="noopener noreferrer" className="text-xs font-medium text-blue-700 underline">Play the recording</a>)}</span>;
}

function DialModal({ target, record, onClose, onStarted }: { target: { id: string; name: string; phone: string }; record: boolean; onClose: () => void; onStarted: () => void }) {
  const [mine, setMine] = useState(readPhone);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  async function go() {
    setBusy(true);
    setError(null);
    try {
      savePhone(mine);
      await crmCall('/api/crm/calls/dial', 'POST', { contactId: target.id, agentPhone: mine, actor: loadActor() });
      onStarted();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'The call could not be started.');
    } finally {
      setBusy(false);
    }
  }
  return (
    <Modal open onClose={onClose} title={`Call ${target.name}`} size="md">
      <div className="space-y-3">
        <p className="text-sm text-slate-600">We ring <strong>your phone</strong> first. When you answer, we connect you to {target.name} ({target.phone}). They see the company number.</p>
        <div><Label htmlFor="my-phone">Your phone number</Label><Input id="my-phone" type="tel" inputMode="tel" value={mine} onChange={(e) => setMine(e.target.value)} placeholder="For example 713 555 0100" /></div>
        {record ? <p className="rounded-lg bg-amber-50 p-2.5 text-xs text-amber-900">Calls are recorded. Both of you hear a notice. Some states require everyone on a call to agree to recording, so do not turn the notice off.</p> : null}
        {error ? <p className="text-sm text-red-600">{error}</p> : null}
        <div className="flex justify-end gap-2"><Button variant="secondary" onClick={onClose} disabled={busy}>Cancel</Button><Button loading={busy} disabled={!mine.trim()} onClick={go}>Call now</Button></div>
      </div>
    </Modal>
  );
}

function LogModal({ callable, onClose, onSaved }: { callable: { id: string; name: string; phone: string; company: string | null }[]; onClose: () => void; onSaved: () => Promise<void> }) {
  const [who, setWho] = useState(callable[0]?.id ?? '');
  const [direction, setDirection] = useState<'out' | 'in'>('out');
  const [outcome, setOutcome] = useState('answered');
  const [minutes, setMinutes] = useState('');
  const [notes, setNotes] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  async function save() {
    setBusy(true);
    setError(null);
    try {
      const label = direction === 'in' ? 'Incoming call' : 'Outgoing call';
      const suffix = outcome === 'answered' ? '' : outcome === 'no-answer' ? ' (no answer)' : ' (voicemail)';
      await crmCall('/api/crm/activities', 'POST', { kind: 'call', contactId: who, direction, summary: `${label}${suffix}`, detail: notes.trim() || undefined, durationSeconds: minutes ? Math.round(Number(minutes) * 60) : undefined, actor: loadActor() });
      await onSaved();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'It could not be saved.');
    } finally {
      setBusy(false);
    }
  }
  return (
    <Modal open onClose={onClose} title="Log a call" size="md">
      {callable.length === 0 ? <p className="text-sm text-slate-600">No contact has a phone number yet. Add one in the CRM first.</p> : (
        <div className="space-y-3">
          <div><Label htmlFor="log-who">Who</Label><Select id="log-who" value={who} onChange={(e) => setWho(e.target.value)}>{callable.map((p) => <option key={p.id} value={p.id}>{p.name}{p.company ? ` (${p.company})` : ''} · {p.phone}</option>)}</Select></div>
          <div className="grid grid-cols-3 gap-3">
            <div><Label htmlFor="log-dir">Direction</Label><Select id="log-dir" value={direction} onChange={(e) => setDirection(e.target.value as 'in' | 'out')}><option value="out">I called them</option><option value="in">They called me</option></Select></div>
            <div><Label htmlFor="log-outcome">Outcome</Label><Select id="log-outcome" value={outcome} onChange={(e) => setOutcome(e.target.value)}><option value="answered">Spoke</option><option value="no-answer">No answer</option><option value="voicemail">Left voicemail</option></Select></div>
            <div><Label htmlFor="log-min">Minutes</Label><Input id="log-min" type="number" min={0} step="0.5" value={minutes} onChange={(e) => setMinutes(e.target.value)} /></div>
          </div>
          <div><Label htmlFor="log-notes">Notes</Label><Textarea id="log-notes" rows={4} value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="What was discussed, and what happens next" /></div>
          {error ? <p className="text-sm text-red-600">{error}</p> : null}
          <div className="flex justify-end gap-2"><Button variant="secondary" onClick={onClose} disabled={busy}>Cancel</Button><Button loading={busy} disabled={!who} onClick={save}>Save</Button></div>
        </div>
      )}
    </Modal>
  );
}
