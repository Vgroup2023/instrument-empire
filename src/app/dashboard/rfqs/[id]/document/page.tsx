import Link from 'next/link';
import { PageHeader } from '@/components/ui/PageHeader';
import { EmptyState } from '@/components/ui/EmptyState';
import { describeError } from '@/lib/errors';
import { getRfq } from '@/lib/quoting/service';
import { documentCompany } from '@/lib/docs/company';
import { DocumentStudio } from '@/components/docs/DocumentStudio';

export const dynamic = 'force-dynamic';

export default async function RfqDocumentPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ doc?: string }> }) {
  const { id } = await params;
  const { doc } = await searchParams;
  let rfq: Awaited<ReturnType<typeof getRfq>> | null = null;
  let loadError: unknown = null;
  try {
    rfq = await getRfq(id);
  } catch (err) {
    loadError = err;
  }
  if (!rfq) {
    return (
      <div>
        <PageHeader title="Quote" description="A professional quote built from an RFQ." />
        <EmptyState title="Couldn't open this RFQ" description={describeError(loadError, 'It may have been removed.')} />
        <p className="mt-4 text-sm"><Link href="/dashboard/rfqs" className="text-brand-700 hover:underline">Back to RFQs</Link></p>
      </div>
    );
  }
  return (
    <div>
      <PageHeader title={`Quote for ${rfq.rfqNumber}`} description="A professional quote built from this RFQ. Review it, then print it, save it as a PDF, download it for Word or email it." />
      <DocumentStudio
        templateIds={['quote', 'proposal']}
        initialTemplate={doc === 'proposal' ? 'proposal' : 'quote'}
        known={{ number: `Q-${rfq.rfqNumber}`, customerName: rfq.customerName, customerEmail: rfq.contactEmail ?? '', reference: rfq.rfqNumber, projectTitle: rfq.subject ?? '', currency: 'USD' }}
        items={rfq.parts.map((p) => ({ description: [p.partNumber, p.description, p.material, p.finish].filter(Boolean).join(' · '), qty: p.qty, unitPrice: p.costing.unitPrice }))}
        company={documentCompany()}
        backHref={`/dashboard/rfqs/${id}`}
        backLabel={`RFQ ${rfq.rfqNumber}`}
        fileBase={rfq.rfqNumber}
      />
    </div>
  );
}
