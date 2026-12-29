'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { PageHeader } from '@/components/ui/PageHeader';
import { Button } from '@/components/ui/Button';
import { Badge } from '@/components/ui/Badge';
import { Card, CardBody } from '@/components/ui/Card';
import { StatCard } from '@/components/ui/StatCard';
import { EmptyState } from '@/components/ui/EmptyState';
import { Modal } from '@/components/ui/Modal';
import { Input, Label, Select, Textarea, FieldGroup } from '@/components/ui/Field';
import { Table, Thead, Tbody, Tr, Th, Td } from '@/components/ui/Table';
import { useToast } from '@/components/ui/Toast';
import { formatCurrency, formatDate } from '@/lib/format';
import { FREQUENCIES, POLICY_KINDS, perYear } from '@/lib/banking/registerShared';
import type { PolicyView } from '@/lib/banking/registers';
import { ConfirmDelete, DueBadge, label, numOrUndefined, sendJson } from './registerUi';

export function InsuranceClient({ policies }: { policies: PolicyView[] }) {
  const router = useRouter();
  const [editing, setEditing] = useState<PolicyView | 'new' | null>(null);
  const [deleting, setDeleting] = useState<PolicyView | null>(null);
  const active = policies.filter((p) => p.status === 'active');
  const yearly = active.reduce((s, p) => s + perYear(p.premium, p.premiumFrequency), 0);
  const covered = active.reduce((s, p) => s + (p.coverageAmount ?? 0), 0);
  const upcoming = active.filter((p) => p.daysToRenewal !== null && p.daysToRenewal <= 60).sort((a, b) => (a.daysToRenewal ?? 0) - (b.daysToRenewal ?? 0));
  const refresh = () => router.refresh();

  return (
    <div>
      <PageHeader
        title="Insurance"
        description="The policies your company holds, what they cost, and when each one renews. A record to keep and be reminded by."
        actions={<Button onClick={() => setEditing('new')}>+ Add a policy</Button>}
      />
      <div className="mb-5 grid grid-cols-1 gap-4 sm:grid-cols-3">
        <StatCard label="Active policies" value={String(active.length)} />
        <StatCard label="Premiums per year" value={formatCurrency(yearly)} />
        <StatCard label="Total cover" value={formatCurrency(covered)} />
      </div>
      {upcoming.length ? (
        <p className="mb-4 rounded-lg border border-gold-200 bg-gold-50 px-3 py-2 text-sm text-gold-800">
          {upcoming.length === 1 ? '1 policy renews' : `${upcoming.length} policies renew`} within 60 days: {upcoming.map((p) => `${p.carrier}${p.daysToRenewal !== null && p.daysToRenewal < 0 ? ' (overdue)' : ''}`).join(', ')}.
        </p>
      ) : null}
      <Card>
        <CardBody className="p-0">
          {policies.length === 0 ? (
            <div className="p-6"><EmptyState title="No policies yet" description="Add the insurance your company holds so renewals never catch you out." /></div>
          ) : (
            <Table>
              <Thead>
                <Tr><Th>Insurer</Th><Th>Type</Th><Th>Policy no.</Th><Th className="text-right">Cover</Th><Th className="text-right">Premium</Th><Th>Renews</Th><Th><span className="sr-only">Actions</span></Th></Tr>
              </Thead>
              <Tbody>
                {policies.map((p) => (
                  <Tr key={p.id} className={p.status === 'cancelled' ? 'opacity-60' : ''}>
                    <Td className="font-medium text-slate-900">{p.carrier}{p.status === 'cancelled' ? <Badge className="ml-2">Cancelled</Badge> : null}</Td>
                    <Td>{label(p.kind)}</Td>
                    <Td className="text-slate-500">{p.policyNumber ?? '—'}</Td>
                    <Td className="text-right tabular-nums">{p.coverageAmount === null ? '—' : formatCurrency(p.coverageAmount)}</Td>
                    <Td className="text-right tabular-nums">{p.premium === null ? '—' : `${formatCurrency(p.premium)} / ${p.premiumFrequency === 'annual' ? 'yr' : p.premiumFrequency === 'monthly' ? 'mo' : 'qtr'}`}</Td>
                    <Td>
                      {p.renewalDate ? <span className="mr-2">{formatDate(p.renewalDate)}</span> : null}
                      {p.status === 'active' ? <DueBadge days={p.daysToRenewal} past="Lapsed" soon={60} /> : null}
                    </Td>
                    <Td className="whitespace-nowrap text-right">
                      <Button size="sm" variant="secondary" onClick={() => setEditing(p)}>Edit</Button>{' '}
                      <Button size="sm" variant="secondary" onClick={() => setDeleting(p)}>Delete</Button>
                    </Td>
                  </Tr>
                ))}
              </Tbody>
            </Table>
          )}
        </CardBody>
      </Card>
      {editing ? <PolicyDialog policy={editing === 'new' ? null : editing} onClose={() => setEditing(null)} onSaved={() => { setEditing(null); refresh(); }} /> : null}
      {deleting ? (
        <ConfirmDelete title={`Delete the ${deleting.carrier} policy?`} description="This removes it from the register. It can't be undone." url={`/api/banking/insurance/${deleting.id}`} onClose={() => setDeleting(null)} onDone={() => { setDeleting(null); refresh(); }} />
      ) : null}
    </div>
  );
}

function PolicyDialog({ policy, onClose, onSaved }: { policy: PolicyView | null; onClose: () => void; onSaved: () => void }) {
  const { notify } = useToast();
  const [f, setF] = useState({
    carrier: policy?.carrier ?? '',
    policyNumber: policy?.policyNumber ?? '',
    kind: policy?.kind ?? 'general_liability',
    coverageAmount: policy?.coverageAmount?.toString() ?? '',
    premium: policy?.premium?.toString() ?? '',
    premiumFrequency: policy?.premiumFrequency ?? 'annual',
    startDate: policy?.startDate ?? '',
    renewalDate: policy?.renewalDate ?? '',
    status: policy?.status ?? 'active',
    contact: policy?.contact ?? '',
    notes: policy?.notes ?? '',
  });
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF((s) => ({ ...s, [k]: e.target.value }));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function save() {
    setSaving(true);
    setError(null);
    try {
      const body = { ...f, coverageAmount: numOrUndefined(f.coverageAmount), premium: numOrUndefined(f.premium), startDate: f.startDate || undefined, renewalDate: f.renewalDate || undefined };
      await sendJson(policy ? `/api/banking/insurance/${policy.id}` : '/api/banking/insurance', policy ? 'PATCH' : 'POST', body);
      notify('Saved.');
      onSaved();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <Modal
      open
      onClose={saving ? () => {} : onClose}
      title={policy ? 'Edit policy' : 'Add a policy'}
      size="lg"
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={saving}>Cancel</Button>
          <Button onClick={save} loading={saving} disabled={!f.carrier.trim()}>Save</Button>
        </>
      }
    >
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <FieldGroup><Label htmlFor="in-carrier">Insurance company</Label><Input id="in-carrier" value={f.carrier} onChange={set('carrier')} /></FieldGroup>
        <FieldGroup><Label htmlFor="in-number">Policy number</Label><Input id="in-number" value={f.policyNumber} onChange={set('policyNumber')} /></FieldGroup>
        <FieldGroup>
          <Label htmlFor="in-kind">Type of cover</Label>
          <Select id="in-kind" value={f.kind} onChange={set('kind')}>{POLICY_KINDS.map((k) => <option key={k} value={k}>{label(k)}</option>)}</Select>
        </FieldGroup>
        <FieldGroup><Label htmlFor="in-cover">Coverage amount</Label><Input id="in-cover" type="number" min="0" step="0.01" value={f.coverageAmount} onChange={set('coverageAmount')} /></FieldGroup>
        <FieldGroup><Label htmlFor="in-prem">Premium</Label><Input id="in-prem" type="number" min="0" step="0.01" value={f.premium} onChange={set('premium')} /></FieldGroup>
        <FieldGroup>
          <Label htmlFor="in-freq">Paid</Label>
          <Select id="in-freq" value={f.premiumFrequency} onChange={set('premiumFrequency')}>{FREQUENCIES.map((k) => <option key={k} value={k}>{label(k)}</option>)}</Select>
        </FieldGroup>
        <FieldGroup><Label htmlFor="in-start">Start date</Label><Input id="in-start" type="date" value={f.startDate} onChange={set('startDate')} /></FieldGroup>
        <FieldGroup><Label htmlFor="in-renew">Renewal date</Label><Input id="in-renew" type="date" value={f.renewalDate} onChange={set('renewalDate')} /></FieldGroup>
        <FieldGroup><Label htmlFor="in-contact">Agent or contact</Label><Input id="in-contact" value={f.contact} onChange={set('contact')} /></FieldGroup>
        <FieldGroup>
          <Label htmlFor="in-status">Status</Label>
          <Select id="in-status" value={f.status} onChange={set('status')}><option value="active">Active</option><option value="cancelled">Cancelled</option></Select>
        </FieldGroup>
        <div className="sm:col-span-2"><FieldGroup><Label htmlFor="in-notes">Notes</Label><Textarea id="in-notes" rows={3} value={f.notes} onChange={set('notes')} /></FieldGroup></div>
      </div>
      {error ? <p className="mt-3 text-sm text-red-600">{error}</p> : null}
    </Modal>
  );
}
