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
import { FREQUENCIES, LOAN_KINDS, perYear } from '@/lib/banking/registerShared';
import type { LoanView } from '@/lib/banking/registers';
import { ConfirmDelete, DueBadge, label, numOrUndefined, sendJson } from './registerUi';

export function LendingClient({ loans }: { loans: LoanView[] }) {
  const router = useRouter();
  const [editing, setEditing] = useState<LoanView | 'new' | null>(null);
  const [deleting, setDeleting] = useState<LoanView | null>(null);
  const active = loans.filter((l) => l.status === 'active');
  const owed = active.reduce((s, l) => s + l.balance, 0);
  const yearly = active.reduce((s, l) => s + perYear(l.paymentAmount, l.paymentFrequency), 0);
  const next = active.filter((l) => l.daysToPayment !== null).sort((a, b) => (a.daysToPayment ?? 0) - (b.daysToPayment ?? 0))[0];
  const refresh = () => router.refresh();

  return (
    <div>
      <PageHeader
        title="Lending"
        description="The loans and credit lines your company owes: what is left, the rate, and the next payment. Kept by hand; your books are not changed."
        actions={<Button onClick={() => setEditing('new')}>+ Add a loan</Button>}
      />
      <div className="mb-5 grid grid-cols-1 gap-4 sm:grid-cols-3">
        <StatCard label="Total owed" value={formatCurrency(owed)} hint={`${active.length} active`} />
        <StatCard label="Payments per year" value={formatCurrency(yearly)} />
        <StatCard label="Next payment" value={next?.nextPaymentDate ? formatDate(next.nextPaymentDate) : '—'} hint={next ? `${next.lender}${next.paymentAmount ? ` · ${formatCurrency(next.paymentAmount)}` : ''}` : undefined} />
      </div>
      <Card>
        <CardBody className="p-0">
          {loans.length === 0 ? (
            <div className="p-6"><EmptyState title="No loans yet" description="Add a loan or credit line to keep its balance and payment dates in one place." /></div>
          ) : (
            <Table>
              <Thead>
                <Tr><Th>Lender</Th><Th>Loan</Th><Th className="text-right">Balance</Th><Th className="text-right">Rate</Th><Th className="text-right">Payment</Th><Th>Next payment</Th><Th><span className="sr-only">Actions</span></Th></Tr>
              </Thead>
              <Tbody>
                {loans.map((l) => (
                  <Tr key={l.id} className={l.status === 'paid_off' ? 'opacity-60' : ''}>
                    <Td className="font-medium text-slate-900">{l.lender}</Td>
                    <Td>{l.name} <span className="text-xs text-slate-400">{label(l.kind)}</span>{l.status === 'paid_off' ? <Badge tone="success" className="ml-2">Paid off</Badge> : null}</Td>
                    <Td className="text-right tabular-nums">{formatCurrency(l.balance)}</Td>
                    <Td className="text-right tabular-nums">{l.interestRate === null ? '—' : `${l.interestRate}%`}</Td>
                    <Td className="text-right tabular-nums">{l.paymentAmount === null ? '—' : `${formatCurrency(l.paymentAmount)} / ${l.paymentFrequency === 'annual' ? 'yr' : l.paymentFrequency === 'monthly' ? 'mo' : 'qtr'}`}</Td>
                    <Td>
                      {l.nextPaymentDate ? <span className="mr-2">{formatDate(l.nextPaymentDate)}</span> : null}
                      {l.status === 'active' ? <DueBadge days={l.daysToPayment} past="Overdue" soon={7} /> : null}
                    </Td>
                    <Td className="whitespace-nowrap text-right">
                      <Button size="sm" variant="secondary" onClick={() => setEditing(l)}>Edit</Button>{' '}
                      <Button size="sm" variant="secondary" onClick={() => setDeleting(l)}>Delete</Button>
                    </Td>
                  </Tr>
                ))}
              </Tbody>
            </Table>
          )}
        </CardBody>
      </Card>
      {editing ? <LoanDialog loan={editing === 'new' ? null : editing} onClose={() => setEditing(null)} onSaved={() => { setEditing(null); refresh(); }} /> : null}
      {deleting ? (
        <ConfirmDelete title={`Delete ${deleting.name}?`} description="This removes it from the register. It can't be undone." url={`/api/banking/loans/${deleting.id}`} onClose={() => setDeleting(null)} onDone={() => { setDeleting(null); refresh(); }} />
      ) : null}
    </div>
  );
}

function LoanDialog({ loan, onClose, onSaved }: { loan: LoanView | null; onClose: () => void; onSaved: () => void }) {
  const { notify } = useToast();
  const [f, setF] = useState({
    lender: loan?.lender ?? '',
    name: loan?.name ?? '',
    kind: loan?.kind ?? 'term',
    originalAmount: loan?.originalAmount?.toString() ?? '',
    balance: loan ? String(loan.balance) : '',
    interestRate: loan?.interestRate?.toString() ?? '',
    paymentAmount: loan?.paymentAmount?.toString() ?? '',
    paymentFrequency: loan?.paymentFrequency ?? 'monthly',
    nextPaymentDate: loan?.nextPaymentDate ?? '',
    maturityDate: loan?.maturityDate ?? '',
    status: loan?.status ?? 'active',
    notes: loan?.notes ?? '',
  });
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF((s) => ({ ...s, [k]: e.target.value }));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function save() {
    setSaving(true);
    setError(null);
    try {
      const body = {
        ...f,
        originalAmount: numOrUndefined(f.originalAmount),
        balance: numOrUndefined(f.balance) ?? 0,
        interestRate: numOrUndefined(f.interestRate),
        paymentAmount: numOrUndefined(f.paymentAmount),
        nextPaymentDate: f.nextPaymentDate || undefined,
        maturityDate: f.maturityDate || undefined,
      };
      await sendJson(loan ? `/api/banking/loans/${loan.id}` : '/api/banking/loans', loan ? 'PATCH' : 'POST', body);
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
      title={loan ? 'Edit loan' : 'Add a loan'}
      size="lg"
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={saving}>Cancel</Button>
          <Button onClick={save} loading={saving} disabled={!f.lender.trim() || !f.name.trim()}>Save</Button>
        </>
      }
    >
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <FieldGroup><Label htmlFor="ln-lender">Lender</Label><Input id="ln-lender" value={f.lender} onChange={set('lender')} /></FieldGroup>
        <FieldGroup><Label htmlFor="ln-name">Loan name</Label><Input id="ln-name" value={f.name} onChange={set('name')} placeholder="Equipment loan" /></FieldGroup>
        <FieldGroup>
          <Label htmlFor="ln-kind">Type</Label>
          <Select id="ln-kind" value={f.kind} onChange={set('kind')}>{LOAN_KINDS.map((k) => <option key={k} value={k}>{k === 'sba' ? 'SBA' : label(k)}</option>)}</Select>
        </FieldGroup>
        <FieldGroup><Label htmlFor="ln-orig">Original amount</Label><Input id="ln-orig" type="number" min="0" step="0.01" value={f.originalAmount} onChange={set('originalAmount')} /></FieldGroup>
        <FieldGroup><Label htmlFor="ln-bal">Balance now</Label><Input id="ln-bal" type="number" min="0" step="0.01" value={f.balance} onChange={set('balance')} /></FieldGroup>
        <FieldGroup><Label htmlFor="ln-rate">Interest rate (% a year)</Label><Input id="ln-rate" type="number" min="0" max="100" step="0.001" value={f.interestRate} onChange={set('interestRate')} /></FieldGroup>
        <FieldGroup><Label htmlFor="ln-pay">Payment</Label><Input id="ln-pay" type="number" min="0" step="0.01" value={f.paymentAmount} onChange={set('paymentAmount')} /></FieldGroup>
        <FieldGroup>
          <Label htmlFor="ln-freq">Paid</Label>
          <Select id="ln-freq" value={f.paymentFrequency} onChange={set('paymentFrequency')}>{FREQUENCIES.map((k) => <option key={k} value={k}>{label(k)}</option>)}</Select>
        </FieldGroup>
        <FieldGroup><Label htmlFor="ln-next">Next payment date</Label><Input id="ln-next" type="date" value={f.nextPaymentDate} onChange={set('nextPaymentDate')} /></FieldGroup>
        <FieldGroup><Label htmlFor="ln-mat">Final payment date</Label><Input id="ln-mat" type="date" value={f.maturityDate} onChange={set('maturityDate')} /></FieldGroup>
        <FieldGroup>
          <Label htmlFor="ln-status">Status</Label>
          <Select id="ln-status" value={f.status} onChange={set('status')}><option value="active">Active</option><option value="paid_off">Paid off</option></Select>
        </FieldGroup>
        <div className="sm:col-span-2"><FieldGroup><Label htmlFor="ln-notes">Notes</Label><Textarea id="ln-notes" rows={3} value={f.notes} onChange={set('notes')} /></FieldGroup></div>
      </div>
      {error ? <p className="mt-3 text-sm text-red-600">{error}</p> : null}
    </Modal>
  );
}
