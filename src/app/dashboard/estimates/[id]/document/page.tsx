import Link from 'next/link';
import { PageHeader } from '@/components/ui/PageHeader';
import { EmptyState } from '@/components/ui/EmptyState';
import { describeError } from '@/lib/errors';
import { getEstimate } from '@/lib/accounting/estimates';
import { documentCompany } from '@/lib/docs/company';
import { DocumentStudio } from '@/components/docs/DocumentStudio';

export const dynamic = 'force-dynamic';

export default async function EstimateDocumentPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ doc?: string }> }) {
  const { id } = await params;
  const { doc } = await searchParams;
  let e: Awaited<ReturnType<typeof getEstimate>> | null = null;
  let loadError: unknown = null;
  try {
    e = await getEstimate(id);
  } catch (err) {
    loadError = err;
  }
  if (!e) {
    return (
      <div>
        <PageHeader title="Quote" description="A professional quote built from an estimate." />
        <EmptyState title="Couldn't open this estimate" description={describeError(loadError, 'It may have been removed.')} />
        <p className="mt-4 text-sm"><Link href="/dashboard/estimates" className="text-brand-700 hover:underline">Back to Estimates</Link></p>
      </div>
    );
  }
  return (
    <div>
      <PageHeader title={`Quote for estimate ${e.DocNumber ?? ''}`.trim()} description="A professional quote or proposal built from this estimate. Review it, then print it, save it as a PDF, download it for Word or email it." />
      <DocumentStudio
        templateIds={['quote', 'proposal']}
        initialTemplate={doc === 'proposal' ? 'proposal' : 'quote'}
        known={{ number: e.DocNumber ?? '', date: e.TxnDate, validUntil: e.ExpirationDate ?? '', customerName: e.CustomerRef.name ?? '', customerEmail: e.BillEmail?.Address ?? '' }}
        items={e.Line.map((l) => ({ description: l.Description || l.SalesItemLineDetail.ItemRef.name || 'Item', qty: l.SalesItemLineDetail.Qty, unitPrice: l.SalesItemLineDetail.UnitPrice }))}
        company={documentCompany()}
        backHref="/dashboard/estimates"
        backLabel="Estimates"
        fileBase={e.DocNumber || 'estimate'}
      />
    </div>
  );
}
