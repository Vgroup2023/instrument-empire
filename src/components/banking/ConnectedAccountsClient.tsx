'use client';

import Script from 'next/script';
import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { PageHeader } from '@/components/ui/PageHeader';
import { Button } from '@/components/ui/Button';
import { Badge } from '@/components/ui/Badge';
import { Card, CardBody, CardHeader, CardTitle, CardDescription } from '@/components/ui/Card';
import { EmptyState } from '@/components/ui/EmptyState';
import { Modal } from '@/components/ui/Modal';
import { Input, Label, Select, FieldGroup } from '@/components/ui/Field';
import { useToast } from '@/components/ui/Toast';
import { formatCurrency, formatDate } from '@/lib/format';
import type { BankAccountView, BankConnectionView, BankingOverview } from '@/lib/banking/service';
import type { GlAccount } from '@/lib/accounting/chartOfAccounts';

interface PlaidLink {
  create: (cfg: { token: string; onSuccess: (publicToken: string, meta: { institution?: { name?: string } | null }) => void; onExit: () => void }) => { open: () => void };
}
declare global {
  interface Window {
    Plaid?: PlaidLink;
  }
}

async function api<T = Record<string, unknown>>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, { ...init, headers: { 'Content-Type': 'application/json', ...(init?.headers ?? {}) } });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error((data as { error?: string }).error ?? 'Something went wrong.');
  return data as T;
}

const kindLabel: Record<string, string> = { checking: 'Checking', savings: 'Savings', credit: 'Credit card', loan: 'Loan', other: 'Other' };

export function ConnectedAccountsClient({ overview, ledger }: { overview: BankingOverview; ledger: GlAccount[] }) {
  const router = useRouter();
  const { notify } = useToast();
  const [busy, setBusy] = useState<string | null>(null);
  const [scriptReady, setScriptReady] = useState(false);
  const [manualOpen, setManualOpen] = useState(false);
  const [disconnect, setDisconnect] = useState<BankConnectionView | null>(null);

  async function connect() {
    setBusy('connect');
    try {
      if (!window.Plaid) throw new Error('The bank sign-in window is still loading. Try again in a moment.');
      const { linkToken } = await api<{ linkToken: string }>('/api/banking/link-token', { method: 'POST' });
      const handler = window.Plaid.create({
        token: linkToken,
        onSuccess: (publicToken, meta) => {
          setBusy('connect');
          api<{ accounts: number; added: number }>('/api/banking/connections', { method: 'POST', body: JSON.stringify({ publicToken, institutionName: meta.institution?.name }) })
            .then((r) => {
              notify(`Connected: ${r.accounts} account${r.accounts === 1 ? '' : 's'}, ${r.added} transaction${r.added === 1 ? '' : 's'} brought in.`);
              router.refresh();
            })
            .catch((err) => notify(err instanceof Error ? err.message : 'Could not save the connection.', 'error'))
            .finally(() => setBusy(null));
        },
        onExit: () => setBusy(null),
      });
      handler.open();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Could not start the bank sign-in.', 'error');
      setBusy(null);
    }
  }

  async function sync(c: BankConnectionView) {
    setBusy(c.id);
    try {
      const r = await api<{ added: number }>(`/api/banking/connections/${c.id}/sync`, { method: 'POST' });
      notify(r.added ? `${r.added} new transaction${r.added === 1 ? '' : 's'} brought in.` : 'Already up to date.');
      router.refresh();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Sync failed.', 'error');
      router.refresh();
    } finally {
      setBusy(null);
    }
  }

  async function relink(a: BankAccountView, ledgerAccountId: string) {
    try {
      await api(`/api/banking/accounts/${a.id}`, { method: 'PATCH', body: JSON.stringify({ ledgerAccountId: ledgerAccountId || null }) });
      notify('Saved.');
      router.refresh();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Could not save.', 'error');
    }
  }

  const empty = overview.connections.length === 0 && overview.manual.length === 0;

  return (
    <div>
      {overview.configured ? <Script src="https://cdn.plaid.com/link/v2/stable/link-initialize.js" strategy="lazyOnload" onReady={() => setScriptReady(true)} /> : null}
      <PageHeader
        title="Connected accounts"
        description="Your company's bank and credit card accounts. Connected accounts bring in balances and transactions on their own and feed AI bookkeeping."
        actions={
          <>
            <Button variant="secondary" onClick={() => setManualOpen(true)}>+ Add by hand</Button>
            <Button onClick={connect} loading={busy === 'connect'} disabled={!overview.configured || !scriptReady}>+ Connect a bank</Button>
          </>
        }
      />

      {!overview.configured ? (
        <Card className="mb-5">
          <CardBody>
            <p className="text-sm font-semibold text-slate-900">Bank connections are not switched on yet</p>
            <p className="mt-1 text-sm text-slate-600">
              Connecting a bank uses Plaid, a service that banks in the US and Canada support. The owner creates a Plaid account, then adds two settings to the server
              (<code className="rounded bg-slate-100 px-1">PLAID_CLIENT_ID</code> and <code className="rounded bg-slate-100 px-1">PLAID_SECRET</code>, plus{' '}
              <code className="rounded bg-slate-100 px-1">PLAID_ENV</code> set to <code className="rounded bg-slate-100 px-1">sandbox</code> to practise or{' '}
              <code className="rounded bg-slate-100 px-1">production</code> for real banks). Keys go in the hosting settings, never in this app or in chat. Until then you can add accounts by hand and
              import statements in AI bookkeeping.
            </p>
          </CardBody>
        </Card>
      ) : overview.environment === 'sandbox' ? (
        <p className="mb-4 rounded-lg border border-gold-200 bg-gold-50 px-3 py-2 text-sm text-gold-800">Practice mode: Plaid&apos;s test banks only. Real banks need <code>PLAID_ENV=production</code>.</p>
      ) : null}

      {empty ? (
        <Card>
          <CardBody>
            <EmptyState title="No accounts yet" description="Connect your bank to bring in balances and transactions, or add an account by hand." />
          </CardBody>
        </Card>
      ) : null}

      {overview.connections.map((c) => (
        <Card key={c.id} className="mb-5">
          <CardHeader>
            <div>
              <CardTitle className="flex items-center gap-2">
                {c.institutionName}
                {c.status === 'active' ? <Badge tone="success">Connected</Badge> : c.status === 'login_required' ? <Badge tone="warning">Sign in again</Badge> : <Badge tone="danger">Problem</Badge>}
              </CardTitle>
              <CardDescription>{c.lastSyncedAt ? `Last updated ${formatDate(c.lastSyncedAt)}` : 'Not synced yet'}</CardDescription>
              {c.lastError ? <p className="mt-1 text-xs text-red-600">{c.lastError}</p> : null}
            </div>
            <div className="flex gap-2">
              <Button size="sm" variant="secondary" onClick={() => sync(c)} loading={busy === c.id}>Sync now</Button>
              <Button size="sm" variant="secondary" onClick={() => setDisconnect(c)}>Disconnect</Button>
            </div>
          </CardHeader>
          <CardBody className="p-0">
            <AccountRows accounts={c.accounts} ledger={ledger} onRelink={relink} />
          </CardBody>
        </Card>
      ))}

      {overview.manual.length ? (
        <Card className="mb-5">
          <CardHeader>
            <div>
              <CardTitle>Added by hand</CardTitle>
              <CardDescription>Not connected to a bank. Bring in transactions by importing statements in AI bookkeeping.</CardDescription>
            </div>
          </CardHeader>
          <CardBody className="p-0">
            <AccountRows accounts={overview.manual} ledger={ledger} onRelink={relink} />
          </CardBody>
        </Card>
      ) : null}

      {manualOpen ? <ManualDialog onClose={() => setManualOpen(false)} onSaved={() => { setManualOpen(false); router.refresh(); }} /> : null}
      {disconnect ? <DisconnectDialog connection={disconnect} onClose={() => setDisconnect(null)} onDone={() => { setDisconnect(null); router.refresh(); }} /> : null}
    </div>
  );
}

function AccountRows({ accounts, ledger, onRelink }: { accounts: BankAccountView[]; ledger: GlAccount[]; onRelink: (a: BankAccountView, id: string) => void }) {
  return (
    <ul className="divide-y divide-slate-200/70">
      {accounts.map((a) => (
        <li key={a.id} className="flex flex-col gap-3 px-5 py-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="min-w-0">
            <p className="truncate text-sm font-medium text-slate-900">
              {a.name} {a.mask ? <span className="text-slate-400">···{a.mask}</span> : null}
            </p>
            <p className="text-xs text-slate-500">{kindLabel[a.kind] ?? a.kind}</p>
          </div>
          <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:gap-6">
            <div className="sm:text-right">
              <p className="text-lg font-semibold tabular-nums text-slate-900">{a.balanceCurrent === null ? '—' : formatCurrency(a.balanceCurrent)}</p>
              <p className="text-xs text-slate-500">
                {a.balanceAvailable !== null && a.balanceAvailable !== a.balanceCurrent ? `${formatCurrency(a.balanceAvailable)} available` : a.balanceAt ? `as of ${formatDate(a.balanceAt)}` : 'No balance yet'}
              </p>
            </div>
            <div className="w-full sm:w-56">
              <Label htmlFor={`ledger-${a.id}`}>Books account</Label>
              <Select id={`ledger-${a.id}`} value={a.ledgerAccountId ?? ''} onChange={(e) => onRelink(a, e.target.value)}>
                <option value="">Not in the books</option>
                {ledger.map((l) => (
                  <option key={l.Id} value={l.Id}>{l.Name}</option>
                ))}
              </Select>
            </div>
          </div>
        </li>
      ))}
    </ul>
  );
}

function ManualDialog({ onClose, onSaved }: { onClose: () => void; onSaved: () => void }) {
  const { notify } = useToast();
  const [name, setName] = useState('');
  const [kind, setKind] = useState('checking');
  const [mask, setMask] = useState('');
  const [balance, setBalance] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function save() {
    setSaving(true);
    setError(null);
    try {
      await api('/api/banking/accounts', { method: 'POST', body: JSON.stringify({ name, kind, mask: mask || undefined, balance: balance === '' ? undefined : Number(balance) }) });
      notify('Account added.');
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
      title="Add an account by hand"
      description="For a bank that can't be connected. A matching account is created in your books."
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={saving}>Cancel</Button>
          <Button onClick={save} loading={saving} disabled={!name.trim()}>Add account</Button>
        </>
      }
    >
      <div className="space-y-3">
        <FieldGroup>
          <Label htmlFor="ba-name">Account name</Label>
          <Input id="ba-name" value={name} onChange={(e) => setName(e.target.value)} placeholder="Operating account" />
        </FieldGroup>
        <div className="grid grid-cols-2 gap-3">
          <FieldGroup>
            <Label htmlFor="ba-kind">Kind</Label>
            <Select id="ba-kind" value={kind} onChange={(e) => setKind(e.target.value)}>
              {Object.entries(kindLabel).map(([k, v]) => (
                <option key={k} value={k}>{v}</option>
              ))}
            </Select>
          </FieldGroup>
          <FieldGroup>
            <Label htmlFor="ba-mask">Last four digits</Label>
            <Input id="ba-mask" inputMode="numeric" maxLength={4} value={mask} onChange={(e) => setMask(e.target.value)} />
          </FieldGroup>
        </div>
        <FieldGroup>
          <Label htmlFor="ba-bal">Current balance (optional)</Label>
          <Input id="ba-bal" type="number" step="0.01" value={balance} onChange={(e) => setBalance(e.target.value)} />
        </FieldGroup>
        {error ? <p className="text-sm text-red-600">{error}</p> : null}
      </div>
    </Modal>
  );
}

function DisconnectDialog({ connection, onClose, onDone }: { connection: BankConnectionView; onClose: () => void; onDone: () => void }) {
  const { notify } = useToast();
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  async function go() {
    setLoading(true);
    setError(null);
    try {
      await api(`/api/banking/connections/${connection.id}`, { method: 'DELETE' });
      notify('Bank disconnected.');
      onDone();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not disconnect.');
    } finally {
      setLoading(false);
    }
  }
  return (
    <Modal
      open
      onClose={loading ? () => {} : onClose}
      title={`Disconnect ${connection.institutionName}?`}
      description="The bank stops sharing with this app. Accounts and transactions already in your books stay; nothing new arrives until you connect again."
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={loading}>Cancel</Button>
          <Button variant="danger" onClick={go} loading={loading}>Disconnect</Button>
        </>
      }
    >
      {error ? <p className="text-sm text-red-600">{error}</p> : null}
    </Modal>
  );
}
