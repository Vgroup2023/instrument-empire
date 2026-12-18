'use client';

import { useCallback, useEffect, useState } from 'react';
import { Button } from '@/components/ui/Button';
import { Input, Label } from '@/components/ui/Field';
import { Badge } from '@/components/ui/Badge';

interface KeyInfo { id: string; name: string; prefix: string; scopes: string[]; lastUsedAt: string | null; revokedAt: string | null; createdAt: string }

const day = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' }) : 'never');

// Makes, lists and revokes the keys other systems (the ACE platform) use to reach the billing API.
export function ApiKeysCard() {
  const [keys, setKeys] = useState<KeyInfo[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [name, setName] = useState('');
  const [write, setWrite] = useState(true);
  const [busy, setBusy] = useState(false);
  const [fresh, setFresh] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  const [tick, setTick] = useState(0);
  const load = useCallback(() => setTick((t) => t + 1), []);
  useEffect(() => {
    let live = true;
    fetch('/api/api-keys', { cache: 'no-store' })
      .then(async (r) => {
        const b = (await r.json()) as { keys?: KeyInfo[]; error?: string };
        if (!r.ok) throw new Error(b.error ?? 'Could not load the keys.');
        if (live) setKeys(b.keys ?? []);
      })
      .catch((e: unknown) => { if (live) setError(e instanceof Error ? e.message : 'Could not load the keys.'); });
    return () => { live = false; };
  }, [tick]);

  async function create() {
    setBusy(true); setError(null); setCopied(false);
    try {
      const r = await fetch('/api/api-keys', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ name, scopes: [write ? 'billing:write' : 'billing:read'] }) });
      const b = (await r.json()) as { key?: string; error?: string };
      if (!r.ok || !b.key) throw new Error(b.error ?? 'Could not make the key.');
      setFresh(b.key); setName('');
      load();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not make the key.');
    } finally {
      setBusy(false);
    }
  }

  async function revoke(k: KeyInfo) {
    if (!window.confirm(`Revoke "${k.name}"? Anything using it stops working straight away.`)) return;
    setError(null);
    const r = await fetch(`/api/api-keys/${k.id}`, { method: 'DELETE' });
    if (!r.ok) setError(((await r.json().catch(() => ({}))) as { error?: string }).error ?? 'Could not revoke the key.');
    load();
  }

  async function copy() {
    try { await navigator.clipboard.writeText(fresh ?? ''); setCopied(true); } catch { setError('Copy did not work here. Select the key and copy it by hand.'); }
  }

  return (
    <div className="space-y-4">
      {fresh ? (
        <div className="space-y-2 rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900">
          <p className="font-medium">Copy this key now. It is shown only once.</p>
          <code className="block break-all rounded bg-white px-2 py-1.5 text-xs text-slate-800">{fresh}</code>
          <div className="flex gap-2">
            <Button size="sm" variant="secondary" onClick={copy}>{copied ? 'Copied' : 'Copy key'}</Button>
            <Button size="sm" variant="ghost" onClick={() => setFresh(null)}>I have saved it</Button>
          </div>
        </div>
      ) : null}
      {error ? <div role="alert" className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-800">{error}</div> : null}

      <form className="grid grid-cols-1 items-end gap-3 sm:grid-cols-[1fr_auto_auto]" onSubmit={(e) => { e.preventDefault(); if (name.trim()) void create(); }}>
        <div>
          <Label htmlFor="api-key-name">Key name</Label>
          <Input id="api-key-name" value={name} onChange={(e) => setName(e.target.value)} placeholder="ACE platform" maxLength={80} />
        </div>
        <label className="flex items-center gap-2 pb-2 text-sm text-slate-700">
          <input type="checkbox" checked={write} onChange={(e) => setWrite(e.target.checked)} /> Can create and edit
        </label>
        <Button type="submit" loading={busy} disabled={!name.trim()}>Make key</Button>
      </form>

      {keys === null && !error ? <p className="text-sm text-slate-500">Loading…</p> : null}
      {keys && keys.length === 0 ? <p className="text-sm text-slate-500">No keys yet.</p> : null}
      {keys && keys.length > 0 ? (
        <ul className="divide-y divide-slate-100 rounded-lg border border-slate-200">
          {keys.map((k) => (
            <li key={k.id} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2.5 text-sm">
              <div className="min-w-0">
                <p className="font-medium text-slate-800">{k.name}</p>
                <p className="text-xs text-slate-500"><code>{k.prefix}…</code> · made {day(k.createdAt)} · last used {day(k.lastUsedAt)}</p>
              </div>
              <div className="flex items-center gap-2">
                <Badge tone={k.scopes.includes('billing:write') ? 'warning' : 'neutral'}>{k.scopes.includes('billing:write') ? 'Read & write' : 'Read only'}</Badge>
                {k.revokedAt ? <Badge tone="neutral">Revoked</Badge> : <Button size="sm" variant="secondary" onClick={() => void revoke(k)}>Revoke</Button>}
              </div>
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}
