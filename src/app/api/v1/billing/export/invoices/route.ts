import { NextResponse } from 'next/server';
import { keyed } from '@/lib/apikeys/gateway';
import { listInvoices } from '@/lib/accounting/invoices';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

// A spreadsheet cell that starts with = + - or @ can run as a formula, so those are defanged as well as quoted.
const cell = (v: unknown) => {
  const s = String(v ?? '');
  return `"${(/^[=+\-@]/.test(s) ? `'${s}` : s).replace(/"/g, '""')}"`;
};

/** Every invoice as a CSV file, for the ACE invoice export. */
export const GET = keyed('billing:read', async () => {
  const rows = await listInvoices();
  const head = ['Id', 'Number', 'Date', 'Due', 'Customer', 'Total', 'Balance', 'Currency'];
  const lines = rows.map((i) => [i.Id, i.DocNumber, i.TxnDate, i.DueDate, i.CustomerRef.name, i.TotalAmt, i.Balance, i.CurrencyRef?.value ?? 'USD'].map(cell).join(','));
  return new NextResponse([head.map(cell).join(','), ...lines].join('\r\n') + '\r\n', {
    headers: { 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': 'attachment; filename="invoices.csv"', 'Cache-Control': 'no-store' },
  });
});
