import { NextResponse } from 'next/server';
import { keyed } from '@/lib/apikeys/gateway';
import { aceInvoiceRows } from '@/lib/accounting/customs';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

// A spreadsheet cell that starts with = + - or @ can run as a formula, so those are defanged as well as quoted.
const cell = (v: unknown) => {
  const s = String(v ?? '');
  return `"${(/^[=+\-@]/.test(s) ? `'${s}` : s).replace(/"/g, '""')}"`;
};
const num = (n: number) => n.toFixed(2);

/** The ACE invoice export: Invoice, Date, Importer, Entry, Duties & fees, Brokerage, Total. */
export const GET = keyed('billing:read', async () => {
  const rows = await aceInvoiceRows();
  const head = ['Invoice', 'Date', 'Importer', 'Entry', 'Duties & fees', 'Brokerage', 'Total'];
  const lines = rows.map((r) => [cell(r.invoice), cell(r.date), cell(r.importer), cell(r.entry), num(r.duties), num(r.brokerage), num(r.total)].join(','));
  return new NextResponse([head.map(cell).join(','), ...lines].join('\r\n') + '\r\n', {
    headers: { 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': 'attachment; filename="ace-invoices.csv"', 'Cache-Control': 'no-store' },
  });
});
