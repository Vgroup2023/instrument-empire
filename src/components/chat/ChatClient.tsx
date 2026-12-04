'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { Button } from '@/components/ui/Button';
import { Badge } from '@/components/ui/Badge';
import { Modal } from '@/components/ui/Modal';
import { Select, Label, Textarea } from '@/components/ui/Field';
import { useToast } from '@/components/ui/Toast';
import { crmCall } from '@/components/crm/api';
import type { ChannelListItem } from '@/lib/chat/rules';

interface Msg { id: string; channelId: string; authorId: string | null; authorName: string; body: string; createdAt: string; editedAt: string | null; deleted: boolean }
const hhmm = (iso: string) => new Date(iso).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
const dayLabel = (iso: string) => { const d = new Date(iso); return d.toDateString() === new Date().toDateString() ? 'Today' : d.toLocaleDateString([], { weekday: 'short', month: 'short', day: 'numeric' }); };
const POLL_MS = 4000;
const LIST_MS = 20000;

export function ChatClient({ initialChannels, me, openDeal, openChannel }: { initialChannels: ChannelListItem[]; me: { id: string; name: string; canWrite: boolean }; openDeal: string | null; openChannel: string | null }) {
  const { notify } = useToast();
  const [channels, setChannels] = useState(initialChannels);
  const [active, setActive] = useState<string | null>(openChannel && initialChannels.some((c) => c.id === openChannel) ? openChannel : (initialChannels[0]?.id ?? null));
  const [messages, setMessages] = useState<Msg[]>([]);
  const [text, setText] = useState('');
  const [sending, setSending] = useState(false);
  const [editing, setEditing] = useState<{ id: string; body: string } | null>(null);
  const [picking, setPicking] = useState(false);
  const since = useRef<string | null>(null);
  const scroller = useRef<HTMLDivElement>(null);
  const stick = useRef(true);

  const refreshChannels = useCallback(async () => {
    try { setChannels((await crmCall<{ channels: ChannelListItem[] }>('/api/chat/channels')).channels); } catch { /* the list refreshes again shortly */ }
  }, []);
  const markRead = useCallback((id: string) => { void crmCall('/api/chat/read', 'POST', { channelId: id }).then(refreshChannels).catch(() => {}); }, [refreshChannels]);

  // A deal's "Discuss" link opens (or creates) that deal's conversation.
  useEffect(() => {
    if (!openDeal) return;
    crmCall<{ channel: ChannelListItem }>('/api/chat/channels', 'POST', { kind: 'deal', dealId: openDeal })
      .then(async (r) => { await refreshChannels(); setActive(r.channel.id); })
      .catch((e) => notify(e instanceof Error ? e.message : 'That deal could not be opened.', 'error'));
  }, [openDeal, refreshChannels, notify]);

  // Load the conversation when it is opened, then ask for what is new every few seconds while this tab is showing.
  useEffect(() => {
    if (!active) return;
    let alive = true;
    since.current = null;
    stick.current = true;
    const merge = (incoming: Msg[]) => setMessages((cur) => {
      const byId = new Map(cur.map((m) => [m.id, m]));
      for (const m of incoming) byId.set(m.id, m);
      return [...byId.values()].sort((a, b) => a.createdAt.localeCompare(b.createdAt));
    });
    const load = async () => {
      try {
        const q = since.current ? `&after=${encodeURIComponent(since.current)}` : '';
        const r = await crmCall<{ messages: Msg[]; now: string }>(`/api/chat/messages?channel=${active}${q}`);
        if (!alive) return;
        const first = since.current === null;
        since.current = r.now;
        if (first) setMessages(r.messages); else if (r.messages.length) merge(r.messages);
        if (first || r.messages.some((m) => m.authorId !== me.id)) markRead(active);
      } catch { /* try again on the next tick */ }
    };
    void load();
    const t = setInterval(() => { if (document.visibilityState === 'visible') void load(); }, POLL_MS);
    return () => { alive = false; clearInterval(t); };
  }, [active, me.id, markRead]);

  useEffect(() => { const t = setInterval(() => { if (document.visibilityState === 'visible') void refreshChannels(); }, LIST_MS); return () => clearInterval(t); }, [refreshChannels]);
  useEffect(() => { if (stick.current && scroller.current) scroller.current.scrollTop = scroller.current.scrollHeight; }, [messages]);

  async function send() {
    if (!active || !text.trim()) return;
    setSending(true);
    try {
      const r = await crmCall<{ message: Msg }>('/api/chat/messages', 'POST', { channelId: active, body: text });
      setText('');
      stick.current = true;
      setMessages((cur) => (cur.some((m) => m.id === r.message.id) ? cur : [...cur, r.message]));
      void refreshChannels();
    } catch (e) {
      notify(e instanceof Error ? e.message : 'The message was not sent.', 'error');
    } finally {
      setSending(false);
    }
  }
  async function saveEdit() {
    if (!editing) return;
    try {
      const r = await crmCall<{ message: Msg }>(`/api/chat/messages/${editing.id}`, 'PATCH', { body: editing.body });
      setMessages((cur) => cur.map((m) => (m.id === r.message.id ? r.message : m)));
      setEditing(null);
    } catch (e) { notify(e instanceof Error ? e.message : 'The edit was not saved.', 'error'); }
  }
  async function remove(m: Msg) {
    if (!window.confirm('Delete this message?')) return;
    try {
      const r = await crmCall<{ message: Msg }>(`/api/chat/messages/${m.id}`, 'DELETE');
      setMessages((cur) => cur.map((x) => (x.id === r.message.id ? r.message : x)));
    } catch (e) { notify(e instanceof Error ? e.message : 'It could not be deleted.', 'error'); }
  }

  const group = (title: string, items: ChannelListItem[]) => items.length === 0 ? null : (
    <div key={title}>
      <div className="px-3 pb-1 pt-3 text-[11px] font-semibold uppercase tracking-wide text-slate-400">{title}</div>
      {items.map((c) => (
        <button key={c.id} type="button" onClick={() => setActive(c.id)} className={`block w-full px-3 py-2 text-left hover:bg-slate-50 ${active === c.id ? 'bg-blue-50' : ''}`}>
          <span className="flex items-center justify-between gap-2">
            <span className={`truncate text-sm ${c.unread ? 'font-semibold text-slate-900' : 'text-slate-700'}`}>{c.kind === 'everyone' ? '# ' : c.kind === 'department' ? '# ' : c.kind === 'deal' ? '💼 ' : ''}{c.name}</span>
            {c.unread ? <Badge tone="danger">{c.unread > 99 ? '99+' : c.unread}</Badge> : null}
          </span>
          {c.preview ? <span className="block truncate text-xs text-slate-500">{c.preview}</span> : null}
        </button>
      ))}
    </div>
  );
  const current = channels.find((c) => c.id === active) ?? null;
  // Messages from the conversation just left are never shown while the new one loads.
  const shown = messages.filter((m) => m.channelId === active);

  return (
    <div className="grid gap-4 lg:grid-cols-[17rem_1fr]">
      <aside className="rounded-xl2 border border-slate-200 bg-surface pb-2" aria-label="Conversations">
        {group('Channels', channels.filter((c) => c.kind === 'everyone' || c.kind === 'department'))}
        {group('Deals', channels.filter((c) => c.kind === 'deal'))}
        {group('Direct messages', channels.filter((c) => c.kind === 'direct'))}
        {me.canWrite ? <div className="px-3 pt-3"><Button variant="secondary" size="sm" onClick={() => setPicking(true)}>New message</Button></div> : null}
      </aside>

      <section className="flex min-h-[60vh] flex-col rounded-xl2 border border-slate-200 bg-surface" aria-label="Messages">
        {!current ? <p className="m-auto px-5 py-16 text-sm text-slate-500">Choose a conversation.</p> : (
          <>
            <header className="border-b border-slate-100 px-4 py-3"><h2 className="text-sm font-semibold text-slate-900">{current.kind === 'direct' ? current.name : `# ${current.name}`}</h2>
              <p className="text-xs text-slate-500">{current.kind === 'everyone' ? 'Everyone in the organization' : current.kind === 'department' ? 'Everyone in this department' : current.kind === 'deal' ? 'About this deal. Everyone who can open the CRM can read it' : 'Just the two of you'}</p></header>
            <div ref={scroller} onScroll={(e) => { const el = e.currentTarget; stick.current = el.scrollHeight - el.scrollTop - el.clientHeight < 80; }} className="max-h-[60vh] flex-1 space-y-1 overflow-y-auto px-4 py-3" role="log" aria-live="polite">
              {shown.length === 0 ? <p className="py-10 text-center text-sm text-slate-500">No messages yet. Say hello.</p> : null}
              {shown.map((m, i) => {
                const mine = m.authorId === me.id;
                const newDay = i === 0 || dayLabel(shown[i - 1]!.createdAt) !== dayLabel(m.createdAt);
                return (
                  <div key={m.id}>
                    {newDay ? <div className="my-2 text-center text-[11px] font-medium text-slate-400">{dayLabel(m.createdAt)}</div> : null}
                    <div className={`group flex ${mine ? 'justify-end' : 'justify-start'}`}>
                      <div className={`max-w-[85%] rounded-lg px-3 py-1.5 text-sm ${mine ? 'bg-blue-600 text-white' : 'bg-slate-100 text-slate-900'}`}>
                        {!mine ? <div className="text-xs font-semibold text-slate-600">{m.authorName}</div> : null}
                        {editing?.id === m.id ? (
                          <div className="space-y-1.5"><Textarea aria-label="Edit message" rows={2} value={editing.body} onChange={(e) => setEditing({ id: m.id, body: e.target.value })} className="text-slate-900" /><div className="flex gap-2"><Button size="sm" onClick={saveEdit}>Save</Button><Button size="sm" variant="secondary" onClick={() => setEditing(null)}>Cancel</Button></div></div>
                        ) : m.deleted ? <span className="italic opacity-70">Message deleted</span> : <span className="whitespace-pre-wrap break-words">{m.body}</span>}
                        <div className={`mt-0.5 flex items-center gap-2 text-[10px] ${mine ? 'text-blue-100' : 'text-slate-500'}`}>
                          <span>{hhmm(m.createdAt)}{m.editedAt && !m.deleted ? ' · edited' : ''}</span>
                          {!m.deleted && mine && me.canWrite ? <button type="button" className="underline opacity-0 focus:opacity-100 group-hover:opacity-100" onClick={() => setEditing({ id: m.id, body: m.body })}>Edit</button> : null}
                          {!m.deleted && (mine || false) ? <button type="button" className="underline opacity-0 focus:opacity-100 group-hover:opacity-100" onClick={() => remove(m)}>Delete</button> : null}
                        </div>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
            <footer className="border-t border-slate-100 p-3">
              {me.canWrite ? (
                <div className="flex items-end gap-2">
                  <Textarea aria-label="Message" rows={2} value={text} onChange={(e) => setText(e.target.value)} placeholder="Write a message. Enter sends, Shift+Enter adds a line."
                    onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); void send(); } }} className="flex-1" maxLength={4000} />
                  <Button loading={sending} disabled={!text.trim()} onClick={send}>Send</Button>
                </div>
              ) : <p className="text-xs text-slate-500">Your account is view-only, so you can read chat but not write in it.</p>}
            </footer>
          </>
        )}
      </section>

      {picking ? <PickPerson onClose={() => setPicking(false)} onPick={async (id) => {
        try {
          const r = await crmCall<{ channel: ChannelListItem }>('/api/chat/channels', 'POST', { kind: 'direct', userId: id });
          await refreshChannels();
          setActive(r.channel.id);
          setPicking(false);
        } catch (e) { notify(e instanceof Error ? e.message : 'That conversation could not be opened.', 'error'); }
      }} /> : null}
    </div>
  );
}

function PickPerson({ onClose, onPick }: { onClose: () => void; onPick: (id: string) => void | Promise<void> }) {
  const [people, setPeople] = useState<{ id: string; name: string }[] | null>(null);
  const [who, setWho] = useState('');
  useEffect(() => {
    let alive = true;
    crmCall<{ people: { id: string; name: string }[] }>('/api/tasks/people').then((r) => { if (alive) { setPeople(r.people); setWho(r.people[0]?.id ?? ''); } }).catch(() => alive && setPeople([]));
    return () => { alive = false; };
  }, []);
  return (
    <Modal open onClose={onClose} title="New message" size="sm">
      {people === null ? <p className="text-sm text-slate-500">Loading…</p> : people.length === 0 ? <p className="text-sm text-slate-600">There is no one else to write to yet.</p> : (
        <div className="space-y-3">
          <div><Label htmlFor="chat-who">Write to</Label><Select id="chat-who" value={who} onChange={(e) => setWho(e.target.value)}>{people.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</Select></div>
          <div className="flex justify-end gap-2"><Button variant="secondary" onClick={onClose}>Cancel</Button><Button disabled={!who} onClick={() => onPick(who)}>Open</Button></div>
        </div>
      )}
    </Modal>
  );
}
