import { PageHeader } from '@/components/ui/PageHeader';
import { Card, CardBody } from '@/components/ui/Card';
import { EmptyState } from '@/components/ui/EmptyState';
import { Table, Thead, Tbody, Tr, Th } from '@/components/ui/Table';
import { AuditLogRow } from '@/components/auditLog/AuditLogRow';
import { describeError } from '@/lib/errors';
import { listAuditLog, type AuditLogEntry } from '@/lib/accounting/auditLog';

export const dynamic = 'force-dynamic';

export default async function AuditLogPage() {
  return (
    <div>
      <PageHeader
        title="Audit log"
        description="A change-history trail for the books: invoices, estimates, bills, expenses, payments, customers, vendors, products, transfers, pay runs, tax returns, journal entries and the chart of accounts. Each entry shows who made the change (a person, or an API key such as the ACE platform), what it was, and when. Open an entry to see the record as it was saved; for an edit, the record before is the previous entry for it."
      />
      <AuditLogBody />
    </div>
  );
}

async function AuditLogBody() {
  let entries: AuditLogEntry[] = [];
  let error: string | null = null;

  try {
    entries = await listAuditLog();
  } catch (err) {
    error = describeError(err, 'Failed to load the audit log.');
  }

  if (error) {
    return <EmptyState title="Couldn't load the audit log" description={error} />;
  }

  return (
    <Card>
      <CardBody className="p-0">
        {entries.length === 0 ? (
          <div className="p-6">
            <EmptyState
              title="Nothing logged yet"
              description="Changes to invoices, bills, expenses, customers and the rest of the books will show up here."
            />
          </div>
        ) : (
          <Table>
            <Thead>
              <Tr>
                <Th>When</Th>
                <Th>Entity</Th>
                <Th>Who</Th>
                <Th>Action</Th>
                <Th className="text-right">Details</Th>
              </Tr>
            </Thead>
            <Tbody>
              {entries.map((entry) => (
                <AuditLogRow key={entry.Id} entry={entry} />
              ))}
            </Tbody>
          </Table>
        )}
      </CardBody>
    </Card>
  );
}
