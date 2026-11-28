import { redirect } from 'next/navigation';
import { PageHeader } from '@/components/ui/PageHeader';
import { EmptyState } from '@/components/ui/EmptyState';
import { AuditTrailClient } from '@/components/audit/AuditTrailClient';
import { getTenantContext } from '@/lib/tenancy/context';
import { can } from '@/lib/tenancy/permissions';
import { listAuditTrail, parseAuditFilters, type AuditEntry } from '@/lib/tenancy/auditQuery';
import { describeError } from '@/lib/errors';

export const dynamic = 'force-dynamic';

export default async function AuditTrailPage() {
  const ctx = await getTenantContext();
  if (!ctx) redirect('/login?next=/dashboard/audit-trail');
  if (!can(ctx.membership, 'audit:read', { organizationId: ctx.organizationId })) redirect('/dashboard?denied=1');
  let entries: AuditEntry[] = [];
  let error: unknown = null;
  try {
    entries = await listAuditTrail(ctx.organizationId, parseAuditFilters(new URLSearchParams({ limit: '100' })));
  } catch (err) {
    error = err;
  }
  return (
    <div>
      <PageHeader title="Audit trail" description="Who changed what, and when: invitations, role changes, suspensions, deletions and switches between organizations. Entries can be added to but never changed or removed." />
      {error ? <EmptyState title="Couldn't load the audit trail" description={describeError(error, 'Please try again.')} /> : <AuditTrailClient initial={entries} />}
    </div>
  );
}
