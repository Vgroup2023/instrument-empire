'use client';

import { useState } from 'react';
import { Modal } from '@/components/ui/Modal';
import { Button } from '@/components/ui/Button';
import { Badge } from '@/components/ui/Badge';
import { useToast } from '@/components/ui/Toast';

export async function sendJson<T = Record<string, unknown>>(url: string, method: string, body?: unknown): Promise<T> {
  const res = await fetch(url, { method, headers: { 'Content-Type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error((data as { error?: string }).error ?? 'Something went wrong.');
  return data as T;
}

export const label = (v: string) => v.replace(/_/g, ' ').replace(/^\w/, (c) => c.toUpperCase());

/** A number field's text, back to a number (or nothing when empty). */
export const numOrUndefined = (s: string): number | undefined => (s.trim() === '' ? undefined : Number(s));

/** "Due in 12 days", coloured by how close it is. */
export function DueBadge({ days, past, soon = 30 }: { days: number | null; past: string; soon?: number }) {
  if (days === null) return <span className="text-slate-400">—</span>;
  if (days < 0) return <Badge tone="danger">{past} {Math.abs(days)} day{Math.abs(days) === 1 ? '' : 's'} ago</Badge>;
  if (days === 0) return <Badge tone="danger">Today</Badge>;
  if (days <= soon) return <Badge tone="warning">In {days} day{days === 1 ? '' : 's'}</Badge>;
  return <Badge tone="neutral">In {days} days</Badge>;
}

export function ConfirmDelete({ title, description, url, onClose, onDone }: { title: string; description: string; url: string; onClose: () => void; onDone: () => void }) {
  const { notify } = useToast();
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  async function go() {
    setLoading(true);
    setError(null);
    try {
      await sendJson(url, 'DELETE');
      notify('Deleted.');
      onDone();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not delete.');
    } finally {
      setLoading(false);
    }
  }
  return (
    <Modal
      open
      onClose={loading ? () => {} : onClose}
      title={title}
      description={description}
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={loading}>Cancel</Button>
          <Button variant="danger" onClick={go} loading={loading}>Delete</Button>
        </>
      }
    >
      {error ? <p className="text-sm text-red-600">{error}</p> : null}
    </Modal>
  );
}
