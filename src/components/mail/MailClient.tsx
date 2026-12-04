'use client';

import { useMemo, useState } from 'react';
import Link from 'next/link';
import { Button } from '@/components/ui/Button';
import { Badge } from '@/components/ui/Badge';
import { Input, Label, Select, Textarea } from '@/components/ui/Field';
import { Modal } from '@/components/ui/Modal';
import { useToast } from '@/components/ui/Toast';
import { crmCall } from '@/components/crm/api';
import { filterThreads, folderCounts, type Folder, type MailThread } from '@/lib/mail/threads';
import type { MailDraft } from '@/lib/mail/load';

type View = Folder | 'drafts';
const when = (iso: string) => {
  const d = new Date(iso);
  const same = d.toDateString() === new Date().toDateString();
  return same ? d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }) : d.toLocaleDateString([], { month: 'short', day: 'numeric' });
};

export function MailClient({ initialThreads, initialDrafts, recipients, sending, receiving, baseUrl }: {
  initialThreads: MailThread[]; initialDrafts: MailDraft[]; recipients: { id: string; name: string; email: string; company: string | null }[];
  sending: boolean; receiving: boolean; baseUrl: string;
}) {
  const { notify } = useToast();
  const [threads, setThreads] = useState(initialThreads);
  const [drafts, setDrafts] = useState(initialDrafts);
  const [view, setView] = useState<View>(initialThreads.some((t) => t.needsReply) ? 'needs-reply' : 'all');
  const [q, setQ] = useState('');
  const [selected, setSelected] = useState<string | null>(null);
  const [reply, setReply] = useState('');
  const [busy, setBusy] = useState(false);
  const [composing, setComposing] = useState(false);

  const counts = useMemo(() => folderCounts(threads), [threads]);
  const list = useMemo(() => (view === 'drafts' ? [] : filterThreads(threads, view, q)), [threads, view, q]);
  const open = threads.find((t) => t.key === selected) ?? null;

  async function refresh() {
    const r = await crmCall<{ threads: MailThread[]; drafts: MailDraft[] }>('/api/crm/mail');
    setThreads(r.threads);
    setDrafts(r.drafts);
  }
  async function guard(fn: () => Promise<void>, ok: string) {
    setBusy(true);
    try {
      await fn();
      await refresh();
      notify(ok);
    } catch (err) {
      notify(err instanceof Error ? err.message : 'That did not work.', 'error');
    } finally {
      setBusy(false);
    }
  }
  const sendReply = (t: MailThread) => guard(async () => {
    if (!t.contactId) throw new Error('This sender is not a contact yet. Add them in the CRM first.');
    await crmCall('/api/crm/send', 'POST', { contactId: t.contactId, dealId: t.dealId, channel: 'email', subject: /^re:/i.test(t.subject) ? t.subject : `Re: ${t.subject}`, body: reply });
    setReply('');
  }, 'Reply sent and added to the contact’s history.');
  const markHandled = (t: MailThread) => guard(async () => {
    for (const m of t.messages.filter((x) => x.direction === 'in' && !x.handled)) await crmCall(`/api/crm/activities/${m.id}`, 'PATCH', { done: true });
  }, 'Marked as handled.');

  const tab = (key: View, label: string, n?: number) => (
    <button key={key} type="button" role="tab" aria-selected={view === key} onClick={() => { setView(key); setSelected(null); }}
      className={`rounded-md px-3 py-1.5 text-sm font-medium ${view === key ? 'push push-navy bg-royal-gradient text-white' : 'push push-light bg-white text-slate-600 hover:bg-slate-100'}`}>
      {label}{n ? ` (${n})` : ''}
    </button>
  );

  return (
    <div className="space-y-4">
      {!sending || !receiving ? (
        <div className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">
          {!sending ? <p><strong>Sending is not set up.</strong> Replies cannot be emailed until your administrator adds the SMTP settings (Settings, then the guide, Part 16.1).</p> : null}
          {!receiving ? <p className={!sending ? 'mt-1' : ''}><strong>Receiving is not set up.</strong> To bring email in, point your mail forwarder or inbound-email service at <code className="break-all">{baseUrl}/api/integrations/crm/email</code> with the integration key (INTEGRATION_KEY). Until then this mailbox shows email sent from here and anything logged by hand.</p> : null}
        </div>
      ) : null}

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div role="tablist" aria-label="Mail folders" className="inline-flex flex-wrap rounded-lg border border-slate-200 bg-white p-0.5">
          {tab('needs-reply', 'Needs reply', counts['needs-reply'])}
          {tab('all', 'All', counts.all)}
          {tab('sent', 'Sent', counts.sent)}
          {tab('drafts', 'Drafts to approve', drafts.length)}
        </div>
        <div className="flex items-center gap-2">
          {view !== 'drafts' ? <Input aria-label="Search mail" placeholder="Search mail" value={q} onChange={(e) => setQ(e.target.value)} className="w-56" /> : null}
          <Button onClick={() => setComposing(true)} disabled={!sending}>New email</Button>
        </div>
      </div>

      {view === 'drafts' ? (
        <DraftsList drafts={drafts} onDone={async (m) => { await refresh(); notify(m); }} />
      ) : (
        <div className="grid gap-4 lg:grid-cols-[22rem_1fr]">
          <ul className="max-h-[70vh] divide-y divide-slate-100 overflow-y-auto rounded-xl2 border border-slate-200 bg-surface" aria-label="Conversations">
            {list.length === 0 ? <li className="px-4 py-10 text-center text-sm text-slate-500">{view === 'needs-reply' ? 'Nothing needs a reply.' : q ? 'No mail matches that search.' : 'No email yet. Email you send from here, and email forwarded to the CRM, appears here.'}</li> : null}
            {list.map((t) => (
              <li key={t.key}>
                <button type="button" onClick={() => { setSelected(t.key); setReply(''); }} className={`block w-full px-4 py-3 text-left hover:bg-slate-50 ${selected === t.key ? 'bg-blue-50' : ''}`}>
                  <span className="flex items-center justify-between gap-2">
                    <span className={`truncate text-sm ${t.needsReply ? 'font-semibold text-slate-900' : 'text-slate-700'}`}>{t.contactName}</span>
                    <span className="shrink-0 text-xs text-slate-500">{when(t.lastAt)}</span>
                  </span>
                  <span className="block truncate text-sm text-slate-800">{t.subject}</span>
                  <span className="flex items-center gap-2"><span className="block truncate text-xs text-slate-500">{t.lastDirection === 'out' ? 'You: ' : ''}{t.preview}</span>{t.needsReply ? <Badge tone="warning">Reply</Badge> : null}</span>
                </button>
              </li>
            ))}
          </ul>

          <div className="min-w-0 rounded-xl2 border border-slate-200 bg-surface">
            {!open ? <p className="px-5 py-16 text-center text-sm text-slate-500">Select a conversation to read it.</p> : (
              <div className="p-4">
                <div className="flex flex-wrap items-start justify-between gap-2 border-b border-slate-100 pb-3">
                  <div className="min-w-0">
                    <h2 className="text-base font-semibold text-slate-900">{open.subject}</h2>
                    <p className="text-sm text-slate-600">{open.contactName}{open.contactEmail ? ` <${open.contactEmail}>` : ''}{open.company ? ` · ${open.company}` : ''}</p>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <Link prefetch={false} href="/dashboard/crm" className="rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50">Open in CRM</Link>
                    {open.dealId ? <Link prefetch={false} href={`/dashboard/crm/deals/${open.dealId}/document`} className="rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50">Proposal or quote</Link> : null}
                    {open.unhandled > 0 ? <Button size="sm" variant="secondary" loading={busy} onClick={() => markHandled(open)}>Mark handled</Button> : null}
                  </div>
                </div>
                <ol className="mt-3 space-y-3">
                  {open.messages.map((m) => (
                    <li key={m.id} className={`rounded-lg border p-3 ${m.direction === 'out' ? 'ml-6 border-blue-100 bg-blue-50/50' : 'mr-6 border-slate-200 bg-white'}`}>
                      <div className="flex items-center justify-between gap-2 text-xs text-slate-500">
                        <span className="font-medium text-slate-700">{m.direction === 'out' ? `${m.actor} (sent)` : open.contactName}</span>
                        <span>{new Date(m.at).toLocaleString()}</span>
                      </div>
                      <p className="mt-1 whitespace-pre-wrap text-sm text-slate-800">{m.body || m.subject}</p>
                    </li>
                  ))}
                </ol>
                <div className="mt-4 border-t border-slate-100 pt-3">
                  <Label htmlFor="mail-reply">Reply</Label>
                  <Textarea id="mail-reply" rows={5} value={reply} onChange={(e) => setReply(e.target.value)} placeholder={sending ? `Reply to ${open.contactName}` : 'Sending is not set up'} disabled={!sending} />
                  <div className="mt-2 flex justify-end"><Button loading={busy} disabled={!sending || !reply.trim()} onClick={() => sendReply(open)}>Send reply</Button></div>
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {composing ? <Compose recipients={recipients} onClose={() => setComposing(false)} onSent={async () => { setComposing(false); await refresh(); notify('Email sent and added to the contact’s history.'); setView('sent'); setSelected(null); }} /> : null}
    </div>
  );
}

function DraftsList({ drafts, onDone }: { drafts: MailDraft[]; onDone: (message: string) => Promise<void> }) {
  const { notify } = useToast();
  const [edits, setEdits] = useState<Record<string, { subject: string; body: string }>>({});
  const [busy, setBusy] = useState<string | null>(null);
  if (!drafts.length) return <p className="rounded-xl2 border border-slate-200 bg-surface px-5 py-12 text-center text-sm text-slate-500">No drafts are waiting. The Follow-up agent writes drafts for people you have not been in touch with; nothing is sent until you approve it.</p>;
  async function act(d: MailDraft, action: 'send' | 'dismiss') {
    setBusy(d.id);
    try {
      const e = edits[d.id];
      await crmCall(`/api/crm/drafts/${d.id}`, 'PATCH', { action, ...(e ? { subject: e.subject, body: e.body } : {}) });
      await onDone(action === 'send' ? 'Draft sent.' : 'Draft dismissed.');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'That did not work.', 'error');
    } finally {
      setBusy(null);
    }
  }
  return (
    <ul className="space-y-3">
      {drafts.map((d) => {
        const e = edits[d.id] ?? { subject: d.subject ?? '', body: d.body };
        return (
          <li key={d.id} className="rounded-xl2 border border-slate-200 bg-surface p-4">
            <p className="text-sm font-medium text-slate-900">To {d.contactName}{d.contactEmail ? ` <${d.contactEmail}>` : ''}</p>
            {d.reason ? <p className="text-xs text-slate-500">{d.reason}</p> : null}
            <div className="mt-2 space-y-2">
              <Input aria-label="Subject" value={e.subject} onChange={(ev) => setEdits((s) => ({ ...s, [d.id]: { ...e, subject: ev.target.value } }))} />
              <Textarea aria-label="Message" rows={5} value={e.body} onChange={(ev) => setEdits((s) => ({ ...s, [d.id]: { ...e, body: ev.target.value } }))} />
            </div>
            <div className="mt-2 flex justify-end gap-2">
              <Button variant="ghost" disabled={busy === d.id} onClick={() => act(d, 'dismiss')}>Dismiss</Button>
              <Button loading={busy === d.id} onClick={() => act(d, 'send')}>Send</Button>
            </div>
          </li>
        );
      })}
    </ul>
  );
}

function Compose({ recipients, onClose, onSent }: { recipients: { id: string; name: string; email: string; company: string | null }[]; onClose: () => void; onSent: () => Promise<void> }) {
  const [to, setTo] = useState(recipients[0]?.id ?? '');
  const [subject, setSubject] = useState('');
  const [body, setBody] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  async function send() {
    setBusy(true);
    setError(null);
    try {
      await crmCall('/api/crm/send', 'POST', { contactId: to, channel: 'email', subject, body });
      await onSent();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'It could not be sent.');
    } finally {
      setBusy(false);
    }
  }
  return (
    <Modal open onClose={onClose} title="New email" size="lg">
      {recipients.length === 0 ? <p className="text-sm text-slate-600">No contact has an email address yet. Add one in the CRM first.</p> : (
        <div className="space-y-3">
          <div><Label htmlFor="mail-to">To</Label><Select id="mail-to" value={to} onChange={(e) => setTo(e.target.value)}>{recipients.map((r) => <option key={r.id} value={r.id}>{r.name}{r.company ? ` (${r.company})` : ''} · {r.email}</option>)}</Select></div>
          <div><Label htmlFor="mail-subject">Subject</Label><Input id="mail-subject" value={subject} onChange={(e) => setSubject(e.target.value)} maxLength={300} /></div>
          <div><Label htmlFor="mail-body">Message</Label><Textarea id="mail-body" rows={8} value={body} onChange={(e) => setBody(e.target.value)} /></div>
          {error ? <p className="text-sm text-red-600">{error}</p> : null}
          <div className="flex justify-end gap-2"><Button variant="secondary" onClick={onClose} disabled={busy}>Cancel</Button><Button loading={busy} disabled={!subject.trim() || !body.trim()} onClick={send}>Send</Button></div>
        </div>
      )}
    </Modal>
  );
}
