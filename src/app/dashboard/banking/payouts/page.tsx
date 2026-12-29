import Link from 'next/link';
import { PageHeader } from '@/components/ui/PageHeader';
import { EmptyState } from '@/components/ui/EmptyState';
import { Card, CardBody } from '@/components/ui/Card';
import { Badge } from '@/components/ui/Badge';
import { Table, Thead, Tbody, Tr, Th, Td } from '@/components/ui/Table';
import { describeError } from '@/lib/errors';
import { formatCurrency, formatDate } from '@/lib/format';
import { listPayouts } from '@/lib/banking/service';

export const dynamic = 'force-dynamic';

export default async function PayoutsPage() {
  let rows: Awaited<ReturnType<typeof listPayouts>> | null = null;
  let loadError: unknown = null;
  try {
    rows = await listPayouts();
  } catch (err) {
    loadError = err;
  }
  if (!rows) {
    return (
      <div>
        <PageHeader title="Payouts" description="Money that has gone out." />
        <EmptyState title="Couldn't load payouts" description={describeError(loadError, 'Please try again.')} />
      </div>
    );
  }
  return (
      <div>
        <PageHeader
          title="Payouts"
          description="Money that has gone out to vendors and between your own accounts, newest first. Payroll is on the Pay runs page."
          actions={
            <>
              <Link href="/dashboard/bills" className="push push-light rounded-lg border border-slate-300 bg-white/80 px-3.5 py-2 text-sm font-medium text-slate-700">Pay a bill</Link>
              <Link href="/dashboard/transfers" className="push push-light rounded-lg border border-slate-300 bg-white/80 px-3.5 py-2 text-sm font-medium text-slate-700">Transfer money</Link>
            </>
          }
        />
        <Card>
          <CardBody className="p-0">
            {rows.length === 0 ? (
              <div className="p-6"><EmptyState title="No payouts yet" description="Bill payments and transfers show up here as you record them." /></div>
            ) : (
              <Table>
                <Thead>
                  <Tr><Th>Date</Th><Th>Type</Th><Th>To</Th><Th>From</Th><Th>Reference</Th><Th className="text-right">Amount</Th></Tr>
                </Thead>
                <Tbody>
                  {rows.map((r) => (
                    <Tr key={`${r.kind}-${r.id}`}>
                      <Td>{formatDate(r.date)}</Td>
                      <Td><Link href={r.href}><Badge tone={r.kind === 'Bill payment' ? 'brand' : 'neutral'}>{r.kind}</Badge></Link></Td>
                      <Td>{r.to}</Td>
                      <Td>{r.from}</Td>
                      <Td className="text-slate-500">{r.reference ?? ''}</Td>
                      <Td className="text-right tabular-nums">{formatCurrency(r.amount)}</Td>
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
