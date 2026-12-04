'use client';

import { useMemo, useState } from 'react';
import Link from 'next/link';
import { Button } from '@/components/ui/Button';
import { Input, Label, Select, Textarea } from '@/components/ui/Field';
import { useToast } from '@/components/ui/Toast';
import { docTemplate, initialValues } from '@/lib/docs/templates';
import { toHtml, toText, toWordFile } from '@/lib/docs/render';
import type { Company, LineItem, Values } from '@/lib/docs/types';

/**
 * Fill in a fixed template and see the finished document beside the form. Nothing is stored: print it or save it as a PDF,
 * download it for Word, copy the text or start an email. Fields start filled from the record it was opened from.
 */
export function DocumentStudio({
  templateIds, initialTemplate, known, items: startItems, company, backHref, backLabel, fileBase, counselHref,
}: {
  templateIds: string[];
  initialTemplate: string;
  known: Values;
  items: LineItem[];
  company: Company;
  backHref: string;
  backLabel: string;
  fileBase: string;
  counselHref?: string;
}) {
  const { notify } = useToast();
  const available = templateIds.map((id) => docTemplate(id)).filter((t): t is NonNullable<typeof t> => t !== null);
  const [tid, setTid] = useState(available.some((t) => t.id === initialTemplate) ? initialTemplate : available[0]!.id);
  const [all, setAll] = useState<Record<string, Values>>(() => Object.fromEntries(available.map((t) => [t.id, initialValues(t, known)])));
  const [items, setItems] = useState<LineItem[]>(startItems);

  const t = available.find((x) => x.id === tid)!;
  const values = all[tid]!;
  const model = useMemo(() => t.build(values, items, company), [t, values, items, company]);
  const html = useMemo(() => toHtml(model, company), [model, company]);
  const name = `${fileBase}-${t.id}`.replace(/[^A-Za-z0-9-_]+/g, '-');

  const set = (k: string, val: string) => setAll((a) => ({ ...a, [tid]: { ...a[tid]!, [k]: val } }));
  const setItem = (i: number, patch: Partial<LineItem>) => setItems((rows) => rows.map((r, j) => (j === i ? { ...r, ...patch } : r)));
  const groups = [...new Set(t.fields.map((f) => f.group ?? 'Details'))];

  function download() {
    const blob = new Blob(['﻿', toWordFile(model, company)], { type: 'application/msword' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `${name}.doc`;
    a.click();
    URL.revokeObjectURL(a.href);
  }
  async function copy() {
    try {
      await navigator.clipboard.writeText(toText(model, company));
      notify('The document text was copied.');
    } catch {
      notify('Copying was blocked by the browser. Use Download for Word instead.', 'error');
    }
  }
  function email() {
    const to = values.customerEmail ?? '';
    const subject = `${t.title} ${values.number ? `${values.number} ` : ''}from ${company.name}`;
    const body = `Hello,\n\nPlease find our ${t.title.toLowerCase()} attached for your review.\n\nBest regards,\n${company.name}`;
    window.location.href = `mailto:${encodeURIComponent(to)}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
  }

  return (
    <div>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3 print:hidden">
        <Link href={backHref} className="text-sm text-slate-600 underline">← {backLabel}</Link>
        <div className="flex flex-wrap items-center gap-2">
          <Button onClick={() => window.print()}>Print or save as PDF</Button>
          <Button variant="secondary" onClick={download}>Download for Word</Button>
          <Button variant="secondary" onClick={copy}>Copy text</Button>
          <Button variant="secondary" onClick={email}>Email it</Button>
        </div>
      </div>

      {available.length > 1 ? (
        <div className="mb-4 flex flex-wrap gap-2 print:hidden" role="tablist" aria-label="Document type">
          {available.map((x) => (
            <button key={x.id} type="button" role="tab" aria-selected={x.id === tid} onClick={() => setTid(x.id)}
              className={`rounded-full border px-3 py-1.5 text-sm font-medium ${x.id === tid ? 'push push-navy border-[#0a3d66] bg-royal-gradient text-white' : 'push push-light border-slate-300 bg-white text-slate-700 hover:bg-slate-50'}`}>
              {x.title}
            </button>
          ))}
        </div>
      ) : null}

      <div className="grid gap-5 lg:grid-cols-[22rem_1fr] print:block">
        <form onSubmit={(e) => e.preventDefault()} className="space-y-4 rounded-xl2 border border-slate-200 bg-surface p-4 print:hidden lg:max-h-[78vh] lg:overflow-y-auto">
          <p className="text-xs text-slate-500">{t.blurb}</p>
          {groups.map((g) => (
            <fieldset key={g} className="space-y-3">
              <legend className="text-xs font-semibold uppercase tracking-wide text-slate-500">{g}</legend>
              {t.fields.filter((f) => (f.group ?? 'Details') === g).map((f) => (
                <div key={f.key}>
                  <Label htmlFor={`f-${f.key}`}>{f.label}</Label>
                  {f.type === 'textarea' ? <Textarea id={`f-${f.key}`} rows={3} value={values[f.key] ?? ''} placeholder={f.placeholder} onChange={(e) => set(f.key, e.target.value)} />
                    : f.type === 'select' ? <Select id={`f-${f.key}`} value={values[f.key] ?? ''} onChange={(e) => set(f.key, e.target.value)}>{f.options!.map((o) => <option key={o} value={o}>{o || 'Choose…'}</option>)}</Select>
                    : <Input id={`f-${f.key}`} type={f.type === 'number' ? 'number' : f.type === 'date' ? 'date' : 'text'} value={values[f.key] ?? ''} placeholder={f.placeholder} onChange={(e) => set(f.key, e.target.value)} />}
                  {f.help ? <p className="mt-0.5 text-[11px] text-slate-400">{f.help}</p> : null}
                </div>
              ))}
            </fieldset>
          ))}
          {t.hasItems ? (
            <fieldset className="space-y-2">
              <legend className="text-xs font-semibold uppercase tracking-wide text-slate-500">Items and prices</legend>
              {items.map((r, i) => (
                <div key={i} className="grid grid-cols-[1fr_4rem_5.5rem_auto] items-center gap-1.5">
                  <Input aria-label={`Item ${i + 1} description`} value={r.description} placeholder="Description" onChange={(e) => setItem(i, { description: e.target.value })} />
                  <Input aria-label={`Item ${i + 1} quantity`} type="number" min={0} value={r.qty} onChange={(e) => setItem(i, { qty: Number(e.target.value) })} />
                  <Input aria-label={`Item ${i + 1} unit price`} type="number" min={0} step="0.01" value={r.unitPrice} onChange={(e) => setItem(i, { unitPrice: Number(e.target.value) })} />
                  <button type="button" aria-label={`Remove item ${i + 1}`} onClick={() => setItems((rows) => rows.filter((_, j) => j !== i))} className="rounded px-2 py-1 text-slate-500 hover:bg-slate-100">×</button>
                </div>
              ))}
              <Button type="button" variant="secondary" onClick={() => setItems((rows) => [...rows, { description: '', qty: 1, unitPrice: 0 }])}>Add an item</Button>
            </fieldset>
          ) : null}
          {t.kind === 'contract' && counselHref ? (
            <p className="rounded-lg bg-amber-50 p-2.5 text-xs text-amber-900">
              Have the document checked before it is signed: copy the text, then use <Link href={counselHref} className="font-medium underline">Counsel → Review a contract</Link>. A licensed attorney should sign off.
            </p>
          ) : null}
        </form>

        <div className="min-w-0">
          <div aria-label="Document preview" className="mx-auto max-w-[8.5in] rounded-lg border border-slate-300 bg-white p-8 shadow-card print:max-w-none print:border-0 print:p-0 print:shadow-none" dangerouslySetInnerHTML={{ __html: html }} />
        </div>
      </div>
    </div>
  );
}
