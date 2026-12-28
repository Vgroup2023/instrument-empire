import Link from 'next/link';
import { redirect } from 'next/navigation';
import { getTableName, max, sql } from 'drizzle-orm';
import { PageHeader } from '@/components/ui/PageHeader';
import { Card, CardBody, CardDescription, CardHeader, CardTitle } from '@/components/ui/Card';
import { Badge } from '@/components/ui/Badge';
import { Table, Tbody, Td, Th, Thead, Tr } from '@/components/ui/Table';
import { StatCard } from '@/components/ui/StatCard';
import { getDb } from '@/db/client';
import * as schema from '@/db/schema';
import { getCurrentUser } from '@/lib/auth/current';
import { listUsers, type AppUser } from '@/lib/auth/service';
import { ROLES, isOwnerOrAdmin } from '@/lib/auth/permissions';
import { accessMatrix, type Level } from '@/lib/auth/accessMatrix';
import { getTenantContext } from '@/lib/tenancy/context';
import { listAuditLog, type AuditEntityType, type AuditLogEntry } from '@/lib/accounting/auditLog';
import type { PgTable } from 'drizzle-orm/pg-core';
import { formatDate } from '@/lib/format';
import { withTimeout } from '@/lib/withTimeout';

export const dynamic = 'force-dynamic';

// The super user's view: who has access, what each role can do, every kind of record in the system with a way in to add,
// change or remove it, and what has changed lately. Records are changed on their own screens (which check every entry and
// keep the audit trail); this page is the map to them. Only owners and administrators can open it.

interface Registry { label: string; href: string; table: unknown; entity?: AuditEntityType; note?: string }
const REGISTRY: Registry[] = [
  { label: 'Customers', href: '/dashboard/customers', table: schema.customers, entity: 'customer', note: 'Deactivated, not deleted, once they have history' },
  { label: 'Vendors', href: '/dashboard/vendors', table: schema.vendors, entity: 'vendor' },
  { label: 'Products & services', href: '/dashboard/products', table: schema.products, entity: 'product' },
  { label: 'Invoices', href: '/dashboard/invoices', table: schema.invoices, entity: 'invoice', note: 'An invoice with a payment must have the payment removed first' },
  { label: 'Estimates', href: '/dashboard/estimates', table: schema.estimates, entity: 'estimate' },
  { label: 'Bills', href: '/dashboard/bills', table: schema.bills, entity: 'bill' },
  { label: 'Expenses', href: '/dashboard/expenses', table: schema.expenses, entity: 'expense' },
  { label: 'Journal entries', href: '/dashboard/journal-entries', table: schema.journalEntries, entity: 'journal_entry' },
  { label: 'Chart of accounts', href: '/dashboard/accounts', table: schema.accounts, entity: 'account' },
  { label: 'Transfers', href: '/dashboard/transfers', table: schema.transfers, entity: 'transfer' },
  { label: 'CRM contacts', href: '/dashboard/crm', table: schema.crmContacts },
  { label: 'Orders', href: '/dashboard/orders', table: schema.orders },
  { label: 'Shipments', href: '/dashboard/shipments', table: schema.shipments },
  { label: 'Employees', href: '/dashboard/payroll', table: schema.payrollEmployees },
  { label: 'Pay runs', href: '/dashboard/pay-runs', table: schema.payRuns, entity: 'pay_run', note: 'Only a draft can be deleted; a finished run is voided, never removed' },
  { label: 'Tax returns', href: '/dashboard/tax', table: schema.taxReturns, entity: 'tax_return' },
  { label: 'Files', href: '/dashboard/files', table: schema.files },
];

const levelBadge: Record<Level, { text: string; tone: 'success' | 'warning' | 'neutral' }> = {
  change: { text: 'View & change', tone: 'success' },
  view: { text: 'View only', tone: 'warning' },
  none: { text: 'No access', tone: 'neutral' },
};

// Each section loads on its own, with a time limit, so one slow or failing query can never take the whole page down:
// a section that does not answer in time shows dashes or "could not load" and the rest of the page still opens.
const SECTION_MS = 4000;
async function safe<T>(work: () => Promise<T>, fallback: T): Promise<T> {
  try {
    return await withTimeout(work(), SECTION_MS, 'This section took too long to load.');
  } catch (err) {
    console.error(JSON.stringify({ page: 'admin-console', error: err instanceof Error ? err.message : String(err) }));
    return fallback;
  }
}

/** A date from the database, whether it arrives as a Date or as text; null if it is missing or not a date. */
function asDate(value: unknown): Date | null {
  if (!value) return null;
  const d = value instanceof Date ? value : new Date(String(value));
  return Number.isNaN(d.getTime()) ? null : d;
}

export default async function AdminConsolePage() {
  const me = await getCurrentUser();
  if (!me) redirect('/login?next=/dashboard/admin');
  if (!isOwnerOrAdmin(me)) redirect('/dashboard?denied=1');
  const db = getDb();
  const orgId = await safe(async () => (await getTenantContext())?.organizationId, undefined);

  const [people, counts, lastChanged, recent] = await Promise.all([
    safe(() => listUsers(orgId), null as AppUser[] | null),
    // One round trip for every count, not one per kind of record.
    safe(async () => {
      const names = REGISTRY.map((r) => getTableName(r.table as PgTable));
      const rows = await db.execute<{ t: string; n: number }>(sql.raw(names.map((n) => `select '${n}' as t, count(*)::int as n from "${n}"`).join(' union all ')));
      return new Map(rows.map((r) => [r.t, Number(r.n)] as const));
    }, null as Map<string, number> | null),
    safe(async () => new Map((await db.select({ t: schema.auditLog.entityType, at: max(schema.auditLog.createdAt) }).from(schema.auditLog).groupBy(schema.auditLog.entityType)).map((r) => [r.t, asDate(r.at)] as const)), new Map<string, Date | null>()),
    safe(() => listAuditLog().then((e) => e.slice(0, 8)), [] as AuditLogEntry[]),
  ]);
  const team = people ?? [];

  const byRole = ROLES.map((r) => ({ role: r, n: team.filter((p) => p.role === r.key && p.status === 'active').length }));
  const matrix = accessMatrix();

  return (
    <div className="space-y-6">
      {people === null || counts === null ? (
        <div role="status" className="rounded-xl2 border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">
          Some figures on this page could not be loaded just now ({[people === null ? 'people' : null, counts === null ? 'record counts' : null].filter(Boolean).join(' and ')}). Refresh in a moment to try again. Everything else is shown as normal.
        </div>
      ) : null}
      <PageHeader title="Admin console" description="The super user's view: who can do what, every kind of record in the system with a way in to add, change or remove it, and what changed lately. Only owners and administrators can open this page." />

      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <StatCard label="People with access" value={people === null ? '—' : String(team.filter((p) => p.status === 'active').length)} hint={`${team.filter((p) => p.status === 'invited').length} invited, ${team.filter((p) => p.status === 'disabled').length} disabled`} />
        {byRole.filter((x) => ['admin', 'manager', 'member'].includes(x.role.key)).map((x) => (
          <StatCard key={x.role.key} label={`${x.role.name}s`} value={String(x.n)} hint={x.role.blurb} />
        ))}
      </div>

      <Card>
        <CardHeader>
          <div>
            <CardTitle>People & roles</CardTitle>
            <CardDescription>Add a person, change their role or departments, reset a password, disable or remove them.</CardDescription>
          </div>
          <Link href="/dashboard/team" className="rounded-lg push push-navy bg-royal-gradient px-3.5 py-2 text-sm font-medium text-white hover:brightness-110">Manage people</Link>
        </CardHeader>
        <CardBody className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-5">
          {ROLES.map((r) => (
            <div key={r.key} className="rounded-lg border border-slate-200 p-3">
              <p className="font-medium text-slate-900">{r.name}</p>
              <p className="mt-1 text-xs text-slate-600">{r.blurb}</p>
              <p className="mt-2 text-xs text-slate-500">{byRole.find((x) => x.role.key === r.key)?.n ?? 0} active</p>
            </div>
          ))}
        </CardBody>
      </Card>

      <Card>
        <CardHeader>
          <div>
            <CardTitle>Who can do what</CardTitle>
            <CardDescription>Worked out from the same rules the app enforces, so it is always current. Managers, editors and viewers get these levels in the departments they belong to.</CardDescription>
          </div>
        </CardHeader>
        <CardBody className="p-0">
          <Table>
            <Thead>
              <Tr>
                <Th>Area</Th>
                {ROLES.map((r) => <Th key={r.key}>{r.name}</Th>)}
              </Tr>
            </Thead>
            <Tbody>
              {matrix.map((row) => (
                <Tr key={row.area.name}>
                  <Td className="whitespace-normal font-medium text-slate-800">{row.area.name}</Td>
                  {ROLES.map((r) => <Td key={r.key}><Badge tone={levelBadge[row.levels[r.key]].tone}>{levelBadge[row.levels[r.key]].text}</Badge></Td>)}
                </Tr>
              ))}
            </Tbody>
          </Table>
        </CardBody>
      </Card>

      <Card>
        <CardHeader>
          <div>
            <CardTitle>Data & records</CardTitle>
            <CardDescription>Open any kind of record to add, edit or delete entries. Each screen checks every entry and records the change in the audit log, so nothing here bypasses the books&apos; controls.</CardDescription>
          </div>
        </CardHeader>
        <CardBody className="p-0">
          <Table>
            <Thead>
              <Tr><Th>Records</Th><Th className="text-right">How many</Th><Th>Last changed</Th><Th className="text-right">Add, edit or delete</Th></Tr>
            </Thead>
            <Tbody>
              {REGISTRY.map((r) => {
                const last = r.entity ? lastChanged.get(r.entity) : null;
                const n = counts?.get(getTableName(r.table as PgTable));
                return (
                  <Tr key={r.label}>
                    <Td className="whitespace-normal font-medium text-slate-800">{r.label}{r.note ? <p className="text-xs font-normal text-slate-500">{r.note}</p> : null}</Td>
                    <Td className="text-right tabular-nums">{n ?? '—'}</Td>
                    <Td className="text-slate-600">{last ? formatDate(last.toISOString()) : r.entity ? 'Not yet' : '—'}</Td>
                    <Td className="text-right"><Link href={r.href} className="text-sm font-medium text-royal-600 hover:underline">Open</Link></Td>
                  </Tr>
                );
              })}
            </Tbody>
          </Table>
        </CardBody>
      </Card>

      <Card>
        <CardHeader>
          <div>
            <CardTitle>Recent changes</CardTitle>
            <CardDescription>The latest changes to the books, and who made them.</CardDescription>
          </div>
          <div className="flex gap-3 text-sm">
            <Link href="/dashboard/audit-log" className="font-medium text-royal-600 hover:underline">Books audit log</Link>
            <Link href="/dashboard/audit-trail" className="font-medium text-royal-600 hover:underline">People & access trail</Link>
          </div>
        </CardHeader>
        <CardBody className="p-0">
          {recent.length === 0 ? (
            <p className="p-5 text-sm text-slate-500">Nothing yet. Changes to invoices, bills, customers and the rest will show here.</p>
          ) : (
            <ul className="divide-y divide-slate-100">
              {recent.map((e) => (
                <li key={e.Id} className="flex flex-wrap items-center justify-between gap-2 px-5 py-2.5 text-sm">
                  <span><Badge tone={e.Action === 'create' ? 'success' : e.Action === 'delete' ? 'danger' : 'warning'}>{e.Action}</Badge> <span className="ml-1 capitalize text-slate-800">{e.EntityType.replace(/_/g, ' ')}</span></span>
                  <span className="text-slate-500">{e.Actor ?? 'System'} · {formatDate(e.CreatedAt)}</span>
                </li>
              ))}
            </ul>
          )}
        </CardBody>
      </Card>

      <Card>
        <CardHeader>
          <div>
            <CardTitle>Connections</CardTitle>
            <CardDescription>API keys let another system, such as the ACE platform, read and change the books. They are made and revoked in Settings.</CardDescription>
          </div>
          <Link href="/dashboard/settings" className="text-sm font-medium text-royal-600 hover:underline">API keys &amp; settings</Link>
        </CardHeader>
      </Card>
    </div>
  );
}
