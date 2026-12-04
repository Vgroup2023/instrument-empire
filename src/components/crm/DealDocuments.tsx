'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { crmCall } from './api';

interface Doc { kind: 'invoice' | 'estimate'; id: string; number: string | null; date: string; due: string | null; total: number; paid: number; status: string | null; fromDeal: boolean }
const money = (n: number) => n.toLocaleString('en-US', { style: 'currency', currency: 'USD' });

/** The estimates and invoices for a deal's customer, so the deal shows its paperwork next to its history. */
export function DealDocuments({ dealId }: { dealId: string }) {
  const [docs, setDocs] = useState<Doc[] | null>(null);
  useEffect(() => {
    let alive = true;
    crmCall<{ documents: Doc[] }>(`/api/crm/deals/${dealId}/documents`).then((r) => alive && setDocs(r.documents)).catch(() => alive && setDocs([]));
    return () => { alive = false; };
  }, [dealId]);
  return (
    <div>
      <h3 className="mb-1 mt-5 text-sm font-semibold text-slate-900">Documents and money</h3>
      {docs === null ? <p className="text-sm text-slate-500">Loading…</p>
        : docs.length === 0 ? <p className="text-sm text-slate-500">No estimates or invoices for this customer yet. Use Proposal or quote to make a document.</p>
        : (
          <ul className="divide-y divide-slate-100 text-sm">
            {docs.map((d) => (
              <li key={`${d.kind}:${d.id}`} className="flex flex-wrap items-center justify-between gap-2 py-1.5">
                <span className="min-w-0">
                  <span aria-hidden>{d.kind === 'invoice' ? '🧾' : '📝'} </span>
                  <Link prefetch={false} href={d.kind === 'invoice' ? `/invoice/${d.id}` : `/dashboard/estimates/${d.id}/document`} className="font-medium text-brand-700 hover:underline">
                    {d.kind === 'invoice' ? 'Invoice' : 'Estimate'} {d.number ?? ''}
                  </Link>
                  {d.fromDeal ? <span className="ml-1 rounded bg-emerald-50 px-1.5 py-0.5 text-[11px] text-emerald-700">made when this deal was won</span> : null}
                  <span className="text-slate-500"> · {d.date}</span>
                </span>
                <span className="text-slate-700">
                  {money(d.total)}
                  {d.kind === 'invoice' ? <span className={d.total - d.paid <= 0 ? 'ml-2 text-emerald-700' : 'ml-2 text-amber-700'}>{d.total - d.paid <= 0 ? 'Paid' : `${money(d.total - d.paid)} due`}</span> : d.status ? <span className="ml-2 text-slate-500">{d.status}</span> : null}
                </span>
              </li>
            ))}
          </ul>
        )}
    </div>
  );
}
