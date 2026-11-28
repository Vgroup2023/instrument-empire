import { NextRequest, NextResponse } from 'next/server';
import { apiErrorResponse } from '@/lib/apiError';
import { guarded } from '@/lib/tenancy/guard';
import { getTenantContext } from '@/lib/tenancy/context';
import { can } from '@/lib/tenancy/permissions';
import { auditCsv, listAuditTrail, parseAuditFilters } from '@/lib/tenancy/auditQuery';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** The organization's audit trail: ?action=member. &actor=<id> &target=user &from=2026-01-01 &to=2026-01-31 &limit=100 &before=<time> &format=csv */
async function handleGET(request: NextRequest) {
  try {
    const ctx = await getTenantContext();
    if (!ctx) return NextResponse.json({ error: 'Sign in required.' }, { status: 401 });
    // Checked here whatever the tenancy mode, because the audit trail is for organization owners and administrators only.
    if (!can(ctx.membership, 'audit:read', { organizationId: ctx.organizationId })) return NextResponse.json({ error: 'Your account does not have access to this.' }, { status: 403 });
    const q = request.nextUrl.searchParams;
    const rows = await listAuditTrail(ctx.organizationId, parseAuditFilters(q));
    if (q.get('format') === 'csv') {
      return new NextResponse(auditCsv(rows), { headers: { 'content-type': 'text/csv; charset=utf-8', 'content-disposition': 'attachment; filename="audit-trail.csv"', 'cache-control': 'no-store' } });
    }
    return NextResponse.json({ entries: rows });
  } catch (err) {
    return apiErrorResponse(err);
  }
}

export const GET = guarded({ permission: 'audit:read', method: 'GET' }, handleGET);
