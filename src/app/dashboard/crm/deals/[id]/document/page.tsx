import Link from 'next/link';
import { eq } from 'drizzle-orm';
import { getDb } from '@/db/client';
import { crmContacts, crmDeals } from '@/db/schema';
import { PageHeader } from '@/components/ui/PageHeader';
import { EmptyState } from '@/components/ui/EmptyState';
import { describeError } from '@/lib/errors';
import { documentCompany } from '@/lib/docs/company';
import { DocumentStudio } from '@/components/docs/DocumentStudio';

export const dynamic = 'force-dynamic';

async function loadDeal(id: string) {
  const db = getDb();
  const [deal] = await db.select().from(crmDeals).where(eq(crmDeals.id, id)).limit(1);
  if (!deal) throw new Error('That deal was not found.');
  const [contact] = deal.contactId ? await db.select().from(crmContacts).where(eq(crmContacts.id, deal.contactId)).limit(1) : [];
  return { deal, contact: contact ?? null };
}

export default async function DealDocumentPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ doc?: string }> }) {
  const { id } = await params;
  const { doc } = await searchParams;
  let data: Awaited<ReturnType<typeof loadDeal>> | null = null;
  let loadError: unknown = null;
  try {
    data = await loadDeal(id);
  } catch (err) {
    loadError = err;
  }
  if (!data) {
    return (
      <div>
        <PageHeader title="Proposal" description="A professional proposal built from a deal." />
        <EmptyState title="Couldn't open this deal" description={describeError(loadError, 'It may have been removed.')} />
        <p className="mt-4 text-sm"><Link href="/dashboard/crm" className="text-brand-700 hover:underline">Back to CRM</Link></p>
      </div>
    );
  }
  const { deal, contact } = data;
  return (
    <div>
      <PageHeader title={`Proposal for ${deal.title}`} description="A professional proposal or quote built from this deal. Review it, then print it, save it as a PDF, download it for Word or email it." />
      <DocumentStudio
        templateIds={['proposal', 'quote']}
        initialTemplate={doc === 'quote' ? 'quote' : 'proposal'}
        known={{ projectTitle: deal.title, customerName: contact?.company || contact?.name || '', customerContact: contact?.name ?? '', customerEmail: contact?.email ?? '', currency: deal.currency, validUntil: deal.expectedClose ?? '' }}
        items={[{ description: deal.title, qty: 1, unitPrice: Number(deal.value) }]}
        company={documentCompany()}
        backHref="/dashboard/crm"
        backLabel="CRM"
        fileBase={deal.title}
      />
    </div>
  );
}
