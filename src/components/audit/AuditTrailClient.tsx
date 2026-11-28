'use client';

import { useCallback, useState } from 'react';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { EmptyState } from '@/components/ui/EmptyState';
import { Spinner } from '@/components/ui/Spinner';
import { Table, Tbody, Td, Th, Thead, Tr } from '@/components/ui/Table';
import type { AuditEntry } from '@/lib/tenancy/auditQuery';

const KINDS = [
  { value: '', label: 'Everything' },
  { value: 'member.', label: 'People and roles' },
  { value: 'invite.', label: 'Invitations' },
  { value: 'session.', label: 'Organization and team switches' },
  { value: '.deleted', label: 'Deletions' },
];
const PAGE = 100;

const when = (iso: string) => new Date(iso).toLocaleString('en-US', { dateStyle: 'medium', timeStyle: 'short' });

/** Short plain-words summary of what a row's details say. */
function detail(e: AuditEntry): string {
  const m = e.metadata as Record<string, unknown>;
  const bits: string[] = [];
  if (typeof m.email === 'string') bits.push(m.email);
  if (m.from && m.to && typeof m.from === 'object' && typeof m.to === 'object') {
    const f = m.from as { role?: string; departments?: string[] }, t = m.to as { role?: string; departments?: string[] };
    bits.push(`${f.role} → ${t.role}${t.departments?.length ? ` (${t.departments.join(', ')})` : ''}`);
  }
  if (typeof m.reason === 'string' && m.reason) bits.push(`reason: ${m.reason}`);
  if (typeof m.tasksReassigned === 'number') bits.push(`${m.tasksReassigned} open task${m.tasksReassigned === 1 ? '' : 's'} handed over`);
  if (typeof m.path === 'string') bits.push(m.path);
  return bits.join(' · ');
}

export function AuditTrailClient({ initial }: { initial: AuditEntry[] }) {
  const [rows, setRows] = useState(initial);
  const [kind, setKind] = useState('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [more, setMore] = useState(initial.length === PAGE);

  const query = useCallback((extra: Record<string, string> = {}) => {
    const q = new URLSearchParams({ limit: String(PAGE), ...extra });
    // "Deletions" is a suffix (every kind of record ends in .deleted), so it is applied after loading; the rest are prefixes.
    if (kind && !kind.startsWith('.')) q.set('action', kind);
    if (from) q.set('from', from);
    if (to) q.set('to', to);
    return q;
  }, [kind, from, to]);

  async function load(append: boolean) {
    setBusy(true); setError(null);
    try {
      const q = query(append && rows.length ? { before: rows[rows.length - 1].createdAt } : {});
      const res = await fetch(`/api/audit?${q}`, { cache: 'no-store' });
      const body = (await res.json()) as { entries?: AuditEntry[]; error?: string };
      if (!res.ok) throw new Error(body.error ?? 'Could not load the audit trail.');
      let list = body.entries ?? [];
      if (kind.startsWith('.')) list = list.filter((e) => e.action.endsWith(kind));
      setRows(append ? [...rows, ...list] : list);
      setMore((body.entries ?? []).length === PAGE);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not load the audit trail.');
    } finally {
      setBusy(false);
    }
  }

  const csv = `/api/audit?${(() => { const q = query(); q.set('limit', '500'); q.set('format', 'csv'); return q; })()}`;

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-end gap-3">
        <label className="text-sm text-slate-600">What
          <select value={kind} onChange={(e) => setKind(e.target.value)} className="mt-1 block rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-sm">
            {KINDS.map((k) => <option key={k.value} value={k.value}>{k.label}</option>)}
          </select>
        </label>
        <label className="text-sm text-slate-600">From
          <input type="date" value={from} onChange={(e) => setFrom(e.target.value)} className="mt-1 block rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-sm" />
        </label>
        <label className="text-sm text-slate-600">To
          <input type="date" value={to} onChange={(e) => setTo(e.target.value)} className="mt-1 block rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-sm" />
        </label>
        <Button onClick={() => load(false)} disabled={busy}>Show</Button>
        <a href={csv} download className="inline-flex items-center justify-center gap-1.5 rounded-lg push push-light px-3.5 py-2 text-sm font-medium text-slate-800">Download CSV</a>
      </div>
      {error ? <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p> : null}
      {busy && rows.length === 0 ? <div className="flex items-center gap-2 py-8 text-sm text-slate-500"><Spinner /> Loading…</div> : null}
      {rows.length === 0 && !busy ? (
        <EmptyState title="Nothing recorded yet" description="Invitations, role changes, suspensions and switches between organizations appear here, with who did it and when." />
      ) : (
        <Card className="overflow-hidden p-0">
          <Table>
            <Thead><Tr><Th className="!px-3">When</Th><Th className="!px-3">Who</Th><Th className="!px-3">What</Th><Th className="!px-3">Details</Th><Th className="!px-3">From</Th></Tr></Thead>
            <Tbody>
              {rows.map((e) => (
                <Tr key={e.id}>
                  <Td className="!px-3 whitespace-nowrap text-slate-600">{when(e.createdAt)}</Td>
                  <Td className="!px-3">{e.actorName ?? (e.actorId ? 'Unknown' : 'System')}{e.actorEmail ? <span className="block text-xs text-slate-500">{e.actorEmail}</span> : null}</Td>
                  <Td className="!px-3 font-medium text-slate-900">{e.action}</Td>
                  <Td className="!px-3 max-w-[22rem] text-slate-700">{detail(e)}</Td>
                  <Td className="!px-3 whitespace-nowrap text-xs text-slate-500">{e.ipAddress ?? ''}</Td>
                </Tr>
              ))}
            </Tbody>
          </Table>
        </Card>
      )}
      {more ? <div className="text-center"><Button variant="secondary" onClick={() => load(true)} disabled={busy}>Show older</Button></div> : null}
    </div>
  );
}
