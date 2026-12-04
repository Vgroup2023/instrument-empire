import Link from 'next/link';
import { notFound } from 'next/navigation';
import { PageHeader } from '@/components/ui/PageHeader';
import { docTemplate } from '@/lib/docs/templates';
import { documentCompany } from '@/lib/docs/company';
import { DocumentStudio } from '@/components/docs/DocumentStudio';

export const dynamic = 'force-dynamic';

export default async function CounselTemplatePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const t = docTemplate(id);
  if (!t || t.kind !== 'contract') notFound();
  return (
    <div>
      <PageHeader title={t.title} description="A fixed template. Fill in the details and the finished agreement appears beside the form, ready to review, print, share or have checked." />
      <DocumentStudio templateIds={[t.id]} initialTemplate={t.id} known={{}} items={t.hasItems ? [{ description: '', qty: 1, unitPrice: 0 }] : []} company={documentCompany()} backHref="/dashboard/counsel" backLabel="Counsel" fileBase="agreement" counselHref="/dashboard/counsel" />
      <p className="mt-4 text-xs text-slate-500 print:hidden"><Link href="/dashboard/counsel" className="underline">Back to Counsel</Link></p>
    </div>
  );
}
