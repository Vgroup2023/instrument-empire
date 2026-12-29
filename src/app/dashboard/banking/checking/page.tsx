import Link from 'next/link';
import { PageHeader } from '@/components/ui/PageHeader';
import { EmptyState } from '@/components/ui/EmptyState';
import { Card, CardBody, CardHeader, CardTitle, CardDescription } from '@/components/ui/Card';
import { StatCard } from '@/components/ui/StatCard';
import { Badge } from '@/components/ui/Badge';
import { Table, Thead, Tbody, Tr, Th, Td } from '@/components/ui/Table';
import { describeError } from '@/lib/errors';
import { formatCurrency, formatDate } from '@/lib/format';
import { getBankingOverview, listAccountTransactions, monthTotals } from '@/lib/banking/service';

export const dynamic = 'force-dynamic';

const statusTone = { posted: 'success', matched: 'success', review: 'warning', new: 'neutral', posting: 'neutral', ignored: 'neutral' } as const;
const statusText: Record<string, string> = { posted: 'In the books', matched: 'Matched', review: 'Needs a look', new: 'New', posting: 'Posting', ignored: 'Ignored' };

async function load(accountParam: string | undefined) {
  const overview = await getBankingOverview();
  const all = [...overview.connections.flatMap((c) => c.accounts), ...overview.manual];
  const checking = all.filter((a) => a.kind === 'checking');
  const current = checking.find((a) => a.id === accountParam) ?? checking[0];
  if (!current) return { checking, current: null, txns: [], totals: { moneyIn: 0, moneyOut: 0 } };
  const [txns, totals] = current.ledgerAccountId ? await Promise.all([listAccountTransactions(current.ledgerAccountId), monthTotals(current.ledgerAccountId)]) : [[], { moneyIn: 0, moneyOut: 0 }];
  return { checking, current, txns, totals };
}

export default async function BusinessCheckingPage({ searchParams }: { searchParams: Promise<{ account?: string }> }) {
  const { account } = await searchParams;
  let data: Awaited<ReturnType<typeof load>> | null = null;
  let loadError: unknown = null;
  try {
    data = await load(account);
  } catch (err) {
    loadError = err;
  }
  if (!data) {
    return (
      <div>
        <PageHeader title="Business checking" description="Balance and activity for your operating account." />
        <EmptyState title="Couldn't load your account" description={describeError(loadError, 'Please try again.')} />
      </div>
    );
  }
  const { checking, current, txns, totals } = data;
  if (!current) {
    return (
      <div>
        <PageHeader title="Business checking" description="Balance and activity for your main operating account." />
        <Card>
          <CardBody>
            <EmptyState title="No checking account yet" description="Connect your bank, or add a checking account by hand, and it will show up here." />
            <p className="mt-3 text-center text-sm">
              <Link href="/dashboard/banking/accounts" className="font-medium text-brand-700 hover:underline">Go to connected accounts</Link>
            </p>
          </CardBody>
        </Card>
      </div>
    );
  }
  return (
    <div>
      <PageHeader title="Business checking" description="Balance and activity for your operating account." />
      {checking.length > 1 ? (
        <div className="mb-4 flex flex-wrap gap-2" role="tablist" aria-label="Checking accounts">
          {checking.map((a) => (
            <Link key={a.id} href={`/dashboard/banking/checking?account=${a.id}`} role="tab" aria-selected={a.id === current.id} className={`push rounded-full border px-3.5 py-1.5 text-sm font-medium ${a.id === current.id ? 'push-navy border-brand-600 bg-royal-gradient text-white' : 'push-light border-slate-300 bg-white/80 text-slate-700'}`}>
              {a.name} {a.mask ? `···${a.mask}` : ''}
            </Link>
          ))}
        </div>
      ) : null}
      <div className="mb-5 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard label="Balance" value={current.balanceCurrent === null ? '—' : formatCurrency(current.balanceCurrent)} hint={current.balanceAt ? `as of ${formatDate(current.balanceAt)}` : undefined} />
        <StatCard label="Available" value={current.balanceAvailable === null ? '—' : formatCurrency(current.balanceAvailable)} />
        <StatCard label="Money in this month" value={formatCurrency(totals.moneyIn)} />
        <StatCard label="Money out this month" value={formatCurrency(totals.moneyOut)} />
      </div>
      <Card>
        <CardHeader>
          <div>
            <CardTitle>Recent activity</CardTitle>
            <CardDescription>
              The latest 100 transactions. Review and approve them in <Link href="/dashboard/bookkeeping" className="text-brand-700 hover:underline">AI bookkeeping</Link>, or match them to the bank in{' '}
              <Link href="/dashboard/reconciliation" className="text-brand-700 hover:underline">Reconciliation</Link>.
            </CardDescription>
          </div>
        </CardHeader>
        <CardBody className="p-0">
          {!current.ledgerAccountId ? (
            <div className="p-6"><EmptyState title="Not linked to your books" description="Pick a books account for this bank account on the connected accounts page to see its transactions here." /></div>
          ) : txns.length === 0 ? (
            <div className="p-6"><EmptyState title="No transactions yet" description="Sync the connection, or import a statement in AI bookkeeping." /></div>
          ) : (
            <Table>
              <Thead>
                <Tr><Th>Date</Th><Th>Description</Th><Th>Status</Th><Th className="text-right">Amount</Th></Tr>
              </Thead>
              <Tbody>
                {txns.map((t) => (
                  <Tr key={t.id}>
                    <Td>{formatDate(t.date)}</Td>
                    <Td>{t.description}</Td>
                    <Td><Badge tone={statusTone[t.status as keyof typeof statusTone] ?? 'neutral'}>{statusText[t.status] ?? t.status}</Badge></Td>
                    <Td className={`text-right tabular-nums ${t.amount < 0 ? 'text-slate-900' : 'text-emerald-700'}`}>{formatCurrency(t.amount)}</Td>
                  </Tr>
                ))}
              </Tbody>
            </Table>
          )}
        </CardBody>
      </Card>
    </div>
  );
}
