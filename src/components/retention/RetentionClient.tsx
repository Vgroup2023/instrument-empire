'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { Button } from '@/components/ui/Button';
import { Badge } from '@/components/ui/Badge';
import { Card, CardBody, CardDescription, CardHeader, CardTitle } from '@/components/ui/Card';
import { Select, Label } from '@/components/ui/Field';
import { Table, Tbody, Td, Th, Thead, Tr } from '@/components/ui/Table';
import { useToast } from '@/components/ui/Toast';
import type { ArchiveRecord } from '@/lib/retention/service';

interface Initial {
  policy: { years: number; updatedBy: string | null; updatedAt: string | null };
  archives: ArchiveRecord[];
  oldest: { label: string; date: string | null }[];
  database: { kind: 'cloud' | 'local' | 'server'; label: string };
  cloudStorage: boolean;
  minYears: number;
  maxYears: number;
}

const size = (n: number) => (n < 1024 * 1024 ? `${Math.max(1, Math.round(n / 1024))} KB` : `${(n / 1024 / 1024).toFixed(1)} MB`);
const day = (iso: string) => new Date(iso).toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' });

export function RetentionClient({ initial }: { initial: Initial }) {
  const router = useRouter();
  const { notify } = useToast();
  const [years, setYears] = useState(initial.policy.years);
  const [busy, setBusy] = useState<string | null>(null);
  const choices = Array.from({ length: initial.maxYears - initial.minYears + 1 }, (_, i) => initial.minYears + i);

  async function run<T>(what: string, fn: () => Promise<T>): Promise<T | undefined> {
    setBusy(what);
    try {
      return await fn();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'That did not work.', 'error');
    } finally {
      setBusy(null);
    }
  }

  const savePolicy = () => run('policy', async () => {
    const res = await fetch('/api/admin/retention', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ years }) });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error ?? 'Could not save the retention period.');
    notify(`Records will be kept for ${years} years.`);
    router.refresh();
  });

  const download = () => run('download', async () => {
    const res = await fetch('/api/admin/archive', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ destination: 'download' }) });
    if (!res.ok) throw new Error(((await res.json().catch(() => ({}))) as { error?: string }).error ?? 'Could not make the archive.');
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = /filename="([^"]+)"/.exec(res.headers.get('Content-Disposition') ?? '')?.[1] ?? 'records-archive.ndjson.gz';
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
    notify('Archive downloaded. Keep it somewhere safe; it holds every record.');
    router.refresh();
  });

  const toCloud = () => run('cloud', async () => {
    const res = await fetch('/api/admin/archive', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ destination: 'cloud' }) });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error ?? 'Could not save the archive.');
    notify('Archive saved to cloud storage.');
    router.refresh();
  });

  return (
    <div className="space-y-6">
      <Card>
        <CardHeader>
          <div>
            <CardTitle>How long to keep records</CardTitle>
            <CardDescription>
              Nothing in this app deletes your records on a timer, whatever you choose. This is the period you commit to keep them, shown on every archive. Invoices, bills, payroll, tax and customs records are commonly required for 5 to 7 years; ten covers the longest in common use.
            </CardDescription>
          </div>
        </CardHeader>
        <CardBody className="flex flex-wrap items-end gap-3">
          <div>
            <Label htmlFor="years">Keep records for</Label>
            <Select id="years" value={years} onChange={(e) => setYears(Number(e.target.value))}>
              {choices.map((y) => <option key={y} value={y}>{y} years</option>)}
            </Select>
          </div>
          <Button onClick={savePolicy} loading={busy === 'policy'} disabled={years === initial.policy.years}>Save</Button>
          {initial.policy.updatedAt ? <p className="text-xs text-slate-500">Last changed {day(initial.policy.updatedAt)}{initial.policy.updatedBy ? ` by ${initial.policy.updatedBy}` : ''}. Default is 7 years.</p> : <p className="text-xs text-slate-500">Not changed yet: the default of 7 years applies.</p>}
        </CardBody>
      </Card>

      <Card>
        <CardHeader>
          <div>
            <CardTitle>Where your data lives</CardTitle>
            <CardDescription>Your records are in one database. The app works the same with a cloud database or one on your own machine or server.</CardDescription>
          </div>
          <Badge tone={initial.database.kind === 'cloud' ? 'success' : 'neutral'}>{initial.database.label}</Badge>
        </CardHeader>
        <CardBody className="space-y-2 text-sm text-slate-700">
          <p><strong>Books change history</strong> (who changed what, with the record before and after) is <strong>append-only</strong>: nobody, including the app, can edit or remove an entry. A deleted invoice or bill stays on record, exactly as it was.</p>
          <p><strong>The database&apos;s own backups</strong> (for example a cloud provider&apos;s daily backups) usually cover only recent weeks. For retention measured in years, keep the archives below as well.</p>
          <div className="grid gap-2 pt-1 sm:grid-cols-2 lg:grid-cols-4">
            {initial.oldest.map((o) => (
              <div key={o.label} className="rounded-lg border border-slate-200 p-3">
                <p className="text-xs uppercase tracking-wide text-slate-500">Oldest {o.label.toLowerCase()}</p>
                <p className="mt-1 font-medium text-slate-900">{o.date ? day(o.date) : 'None yet'}</p>
              </div>
            ))}
          </div>
        </CardBody>
      </Card>

      <Card>
        <CardHeader>
          <div>
            <CardTitle>Archives</CardTitle>
            <CardDescription>
              An archive is a complete copy of every record, as one compressed file with a checksum. Save one to cloud storage (a private bucket in your project), or download it to keep on your own computer. A monthly copy to cloud storage is taken automatically once the schedule is set up. Archives contain personal data, including payroll details: store them securely.
            </CardDescription>
          </div>
        </CardHeader>
        <CardBody className="space-y-4">
          <div className="flex flex-wrap gap-2">
            <Button onClick={download} loading={busy === 'download'}>Download an archive now</Button>
            <Button variant="secondary" onClick={toCloud} loading={busy === 'cloud'} disabled={!initial.cloudStorage}>Save an archive to cloud storage</Button>
          </div>
          {!initial.cloudStorage ? <p className="text-sm text-amber-800">Cloud storage is not connected yet. Add the project&apos;s <code>SUPABASE_SERVICE_ROLE_KEY</code> to the server settings (the same key the Files library uses) to turn it on, along with the monthly automatic copy. Downloads work without it.</p> : null}
          {initial.archives.length === 0 ? (
            <p className="rounded-lg border border-dashed border-slate-300 p-4 text-sm text-slate-600">No archive has been taken yet. Take the first one now.</p>
          ) : (
            <div className="rounded-lg border border-slate-200">
              <Table>
                <Thead>
                  <Tr><Th>Taken</Th><Th>Kept</Th><Th>Records</Th><Th>Size</Th><Th>Checksum (SHA-256)</Th><Th>Keep until</Th><Th className="text-right"> </Th></Tr>
                </Thead>
                <Tbody>
                  {initial.archives.map((a) => (
                    <Tr key={a.id}>
                      <Td className="whitespace-normal">{day(a.createdAt)}<p className="text-xs text-slate-500">{a.kind === 'scheduled' ? 'Monthly schedule' : a.createdBy ?? 'Manual'}</p></Td>
                      <Td>{a.location === 'cloud' ? <Badge tone="success">Cloud storage</Badge> : <Badge tone="neutral">Downloaded</Badge>}</Td>
                      <Td className="tabular-nums">{a.totalRows.toLocaleString()}</Td>
                      <Td>{size(a.bytes)}</Td>
                      <Td><code className="text-xs" title={a.sha256}>{a.sha256.slice(0, 16)}…</code></Td>
                      <Td>{day(a.retainUntil)}</Td>
                      <Td className="text-right">{a.location === 'cloud' ? <a className="text-sm font-medium text-royal-600 hover:underline" href={`/api/admin/archive/${a.id}`}>Download</a> : null}</Td>
                    </Tr>
                  ))}
                </Tbody>
              </Table>
            </div>
          )}
          <p className="text-xs text-slate-500">To check a copy has not changed, work out its SHA-256 (on a Mac or Linux: <code>shasum -a 256 file</code>; on Windows: <code>certutil -hashfile file SHA256</code>) and compare it with the checksum above. Each line of the file is one record as JSON; the first line describes the archive.</p>
        </CardBody>
      </Card>
    </div>
  );
}
