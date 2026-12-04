import type { Company, DocModel, LineItem } from './types';

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const money = (n: number, currency: string) => {
  try {
    return new Intl.NumberFormat('en-US', { style: 'currency', currency }).format(n);
  } catch {
    return `${currency} ${n.toFixed(2)}`;
  }
};
const longDate = (iso: string) => {
  const d = new Date(`${iso}T12:00:00Z`);
  return Number.isNaN(d.getTime()) ? iso : d.toLocaleDateString('en-US', { year: 'numeric', month: 'long', day: 'numeric', timeZone: 'UTC' });
};
export { longDate };

/** The totals a table of items shows. Money is worked out in cents so the lines always add up to the total. */
export function totalsOf(items: LineItem[], taxRatePct: number, discount: number, currency: string): NonNullable<DocModel['items']> {
  const rows = items.filter((i) => i.description.trim() && Number.isFinite(i.qty) && Number.isFinite(i.unitPrice)).map((i) => ({ ...i, amount: Math.round(i.qty * i.unitPrice * 100) / 100 }));
  const subtotal = Math.round(rows.reduce((s, r) => s + r.amount * 100, 0)) / 100;
  const disc = Math.min(Math.max(0, Math.round(discount * 100) / 100), subtotal);
  const taxable = subtotal - disc;
  const tax = Math.round(taxable * (taxRatePct / 100) * 100) / 100;
  return { rows, subtotal, discount: disc, tax, taxRate: taxRatePct, total: Math.round((taxable + tax) * 100) / 100, currency };
}

const CSS = `
.doc{font-family:Georgia,'Times New Roman',serif;color:#15202b;font-size:11.5pt;line-height:1.5}
.doc h1{font-family:Arial,Helvetica,sans-serif;font-size:22pt;margin:0;color:#0F2A4A;letter-spacing:.3px}
.doc h2{font-family:Arial,Helvetica,sans-serif;font-size:11.5pt;margin:18pt 0 4pt;color:#0F2A4A;text-transform:uppercase;letter-spacing:.6px;border-bottom:1px solid #cbd5e1;padding-bottom:2pt}
.doc p{margin:0 0 6pt}
.doc ul{margin:0 0 6pt 18pt;padding:0}
.doc .head{display:flex;justify-content:space-between;gap:24pt;border-bottom:3px solid #0F2A4A;padding-bottom:10pt;margin-bottom:14pt}
.doc .co{font-family:Arial,Helvetica,sans-serif;font-size:9.5pt;color:#475569;text-align:right;line-height:1.4}
.doc .co strong{font-size:13pt;color:#0F2A4A;display:block}
.doc .meta{font-family:Arial,Helvetica,sans-serif;font-size:10pt;color:#475569;margin-top:4pt}
.doc .parties{display:flex;gap:16pt;margin:12pt 0}
.doc .party{flex:1;border:1px solid #cbd5e1;border-radius:4pt;padding:8pt 10pt;font-size:10.5pt}
.doc .party b{display:block;font-family:Arial,Helvetica,sans-serif;font-size:8.5pt;text-transform:uppercase;letter-spacing:.6px;color:#64748b;margin-bottom:2pt}
.doc table.items{width:100%;border-collapse:collapse;margin:8pt 0;font-size:10.5pt}
.doc table.items th{background:#0F2A4A;color:#fff;text-align:left;padding:5pt 7pt;font-family:Arial,Helvetica,sans-serif;font-size:9.5pt}
.doc table.items td{padding:5pt 7pt;border-bottom:1px solid #e2e8f0;vertical-align:top}
.doc .r{text-align:right;white-space:nowrap}
.doc table.items tr.tot td{border-bottom:0;padding-top:3pt;padding-bottom:3pt}
.doc table.items tr.grand td{font-weight:bold;font-size:12pt;border-top:2px solid #0F2A4A}
.doc .sign{display:flex;gap:24pt;margin-top:22pt;page-break-inside:avoid}
.doc .sig{flex:1;font-size:10.5pt}
.doc .sig .line{border-bottom:1px solid #15202b;height:28pt;margin-bottom:3pt}
.doc .sig small{display:block;color:#64748b;font-family:Arial,Helvetica,sans-serif;font-size:8.5pt}
.doc .foot{margin-top:20pt;border-top:1px solid #cbd5e1;padding-top:6pt;font-family:Arial,Helvetica,sans-serif;font-size:8.5pt;color:#64748b}
.doc h2{page-break-after:avoid}
.doc h2,.doc .party,.doc table.items tr{page-break-inside:avoid}
.doc .sched{font-family:Arial,Helvetica,sans-serif;font-size:10pt;font-weight:bold;color:#0F2A4A;margin:10pt 0 0}
`;

function paragraphs(lines: string[]): string {
  let html = '';
  let list = false;
  for (const l of lines) {
    if (l.startsWith('- ')) {
      if (!list) { html += '<ul>'; list = true; }
      html += `<li>${esc(l.slice(2))}</li>`;
    } else {
      if (list) { html += '</ul>'; list = false; }
      html += `<p>${esc(l)}</p>`;
    }
  }
  return html + (list ? '</ul>' : '');
}

/** The document as one self-contained block of HTML (styles included), for the page, for printing and for Word. */
export function toHtml(m: DocModel, co: Company): string {
  const cur = m.items?.currency ?? 'USD';
  const head = `<div class="head"><div><h1>${esc(m.title)}</h1><div class="meta">${m.number ? `No. ${esc(m.number)} &nbsp;·&nbsp; ` : ''}${esc(longDate(m.date))}</div></div><div class="co"><strong>${esc(co.name)}</strong>${[...co.addressLines, co.phone, co.email, co.website].filter(Boolean).map((l) => esc(l)).join('<br>')}</div></div>`;
  const parties = m.parties.length ? `<div class="parties">${m.parties.map((p) => `<div class="party"><b>${esc(p.label)}</b><strong>${esc(p.name)}</strong>${p.lines.filter(Boolean).map((l) => `<br>${esc(l)}`).join('')}</div>`).join('')}</div>` : '';
  const intro = m.intro.length ? paragraphs(m.intro) : '';
  let items = '';
  if (m.items && m.items.rows.length) {
    const t = m.items;
    items = `${m.kind === 'contract' ? '<p class="sched">Schedule A: prices</p>' : ''}<table class="items"><thead><tr><th>Description</th><th class="r">Qty</th><th class="r">Unit price</th><th class="r">Amount</th></tr></thead><tbody>${t.rows.map((r) => `<tr><td>${esc(r.description)}</td><td class="r">${r.qty}</td><td class="r">${esc(money(r.unitPrice, cur))}</td><td class="r">${esc(money(r.amount, cur))}</td></tr>`).join('')}`
      + `<tr class="tot"><td colspan="3" class="r">Subtotal</td><td class="r">${esc(money(t.subtotal, cur))}</td></tr>`
      + (t.discount ? `<tr class="tot"><td colspan="3" class="r">Discount</td><td class="r">-${esc(money(t.discount, cur))}</td></tr>` : '')
      + (t.taxRate ? `<tr class="tot"><td colspan="3" class="r">Tax (${t.taxRate}%)</td><td class="r">${esc(money(t.tax, cur))}</td></tr>` : '')
      + `<tr class="grand"><td colspan="3" class="r">Total</td><td class="r">${esc(money(t.total, cur))}</td></tr></tbody></table>`;
  }
  const sectionHtml = m.sections.map((s, i) => `<h2>${m.kind === 'contract' ? `${i + 1}. ` : ''}${esc(s.heading)}</h2>${paragraphs(s.body)}`);
  const at = Math.min(Math.max(0, m.itemsAt), sectionHtml.length);
  const sections = [...sectionHtml.slice(0, at), items, ...sectionHtml.slice(at)].join('');
  items = '';
  const sigs = m.signatures.length ? `<div class="sign">${m.signatures.map((s) => `<div class="sig"><b>${esc(s.party)}</b><div class="line"></div><small>Signature</small><div class="line"></div><small>Printed name and title</small><div class="line"></div><small>Date</small></div>`).join('')}</div>` : '';
  return `<style>${CSS}</style><div class="doc">${head}${parties}${intro}${items}${sections}${sigs}<div class="foot">${esc(m.footnote)}</div></div>`;
}

/** Plain text, for pasting into an email or another system. */
export function toText(m: DocModel, co: Company): string {
  const cur = m.items?.currency ?? 'USD';
  const out: string[] = [m.title.toUpperCase(), `${m.number ? `No. ${m.number}  ` : ''}${longDate(m.date)}`, `${co.name}${co.addressLines.length ? `, ${co.addressLines.join(', ')}` : ''}`, ''];
  for (const p of m.parties) out.push(`${p.label}: ${p.name}${p.lines.filter(Boolean).length ? ` (${p.lines.filter(Boolean).join(', ')})` : ''}`);
  if (m.parties.length) out.push('');
  out.push(...m.intro.map((l) => l.replace(/^- /, '  * ')), ...(m.intro.length ? [''] : []));
  if (m.items && m.items.rows.length) {
    for (const r of m.items.rows) out.push(`${r.description}  x${r.qty}  @ ${money(r.unitPrice, cur)}  = ${money(r.amount, cur)}`);
    out.push(`Subtotal: ${money(m.items.subtotal, cur)}`);
    if (m.items.discount) out.push(`Discount: -${money(m.items.discount, cur)}`);
    if (m.items.taxRate) out.push(`Tax (${m.items.taxRate}%): ${money(m.items.tax, cur)}`);
    out.push(`TOTAL: ${money(m.items.total, cur)}`, '');
  }
  m.sections.forEach((s, i) => {
    out.push(`${m.kind === 'contract' ? `${i + 1}. ` : ''}${s.heading.toUpperCase()}`, ...s.body.map((l) => l.replace(/^- /, '  * ')), '');
  });
  for (const s of m.signatures) out.push(`${s.party}: ______________________  Name/Title: ______________________  Date: ____________`);
  out.push('', m.footnote);
  return out.join('\n');
}

/** A Word-readable file: Word opens HTML saved with this wrapper, keeping the headings, table and spacing. */
export function toWordFile(m: DocModel, co: Company): string {
  return `<html xmlns:o="urn:schemas-microsoft-com:office:office" xmlns:w="urn:schemas-microsoft-com:office:word" xmlns="http://www.w3.org/TR/REC-html40"><head><meta charset="utf-8"><title>${esc(m.title)}</title><!--[if gte mso 9]><xml><w:WordDocument><w:View>Print</w:View></w:WordDocument></xml><![endif]--></head><body>${toHtml(m, co)}</body></html>`;
}
