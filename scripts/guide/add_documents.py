"""Adds the business-document material to the Training Guide (version 1.5): the quote document in Part 8, contract templates in
Part 9, proposals from a deal in Part 14, and matching quick-reference, glossary and exercise rows. Edits the document in place.
Run: python3 scripts/guide/add_documents.py <guide.docx>"""
import copy
import json
import re
import sys

from docx import Document
from docx.oxml.ns import qn
from docx.shared import Inches
from lxml import etree

DOC = sys.argv[1]
d = Document(DOC)
body = d.element.body
XML_SPACE = '{http://www.w3.org/XML/1998/namespace}space'


def run(text, bold=False):
    r = etree.Element(qn('w:r'))
    rpr = etree.SubElement(r, qn('w:rPr'))
    b = etree.SubElement(rpr, qn('w:b'))
    if not bold:
        b.set(qn('w:val'), '0')
    i = etree.SubElement(rpr, qn('w:i'))
    i.set(qn('w:val'), '0')
    t = etree.SubElement(r, qn('w:t'))
    t.text = text
    t.set(XML_SPACE, 'preserve')
    return r


def runs_from(markup):
    return [run(p, bold=(i % 2 == 1)) for i, p in enumerate(re.split(r'\*\*', markup)) if p]


def para(markup='', style=None, num_id=None):
    p = etree.Element(qn('w:p'))
    if style or num_id:
        ppr = etree.SubElement(p, qn('w:pPr'))
        if style:
            etree.SubElement(ppr, qn('w:pStyle')).set(qn('w:val'), style)
        if num_id:
            npr = etree.SubElement(ppr, qn('w:numPr'))
            etree.SubElement(npr, qn('w:ilvl')).set(qn('w:val'), '0')
            etree.SubElement(npr, qn('w:numId')).set(qn('w:val'), str(num_id))
    if style and style.startswith('Heading'):
        etree.SubElement(etree.SubElement(p, qn('w:r')), qn('w:t')).text = markup
    else:
        for r in runs_from(markup):
            p.append(r)
    return p


H1 = lambda t: para(t, 'Heading1')
H2 = lambda t: para(t, 'Heading2')
BODY = lambda t: para(t)
BUL = lambda t: para(t, 'ListBullet')
SPACER = lambda: para('')


def para_index(start, style=None):
    for i, p in enumerate(d.paragraphs):
        if (p.text or '').strip().startswith(start) and (style is None or p.style.name == style):
            return i
    raise KeyError(start)


P = lambda i: d.paragraphs[i]._p


def set_text(p_el, text):
    runs = p_el.findall(qn('w:r'))
    for r in runs[1:]:
        p_el.remove(r)
    t = runs[0].find(qn('w:t'))
    t.text = text
    t.set(XML_SPACE, 'preserve')


def find_table(first_header, ncols=None):
    for t in d.tables:
        cells = t.rows[0].cells
        if cells[0].text.strip() == first_header and (ncols is None or len(cells) == ncols):
            return t._tbl
    raise KeyError(first_header)


def find_callout(kind):
    for t in d.tables:
        if len(t.rows) == 1 and len(t.columns) == 1 and t.rows[0].cells[0].text.strip().startswith(kind):
            return t._tbl
    raise KeyError(kind)


def set_cell(tc, markup, header=False):
    p = tc.find(qn('w:p'))
    for r in p.findall(qn('w:r')):
        p.remove(r)
    for r in runs_from(markup):
        rpr = r.find(qn('w:rPr'))
        etree.SubElement(rpr, qn('w:sz')).set(qn('w:val'), '20')
        if header:
            etree.SubElement(rpr, qn('w:color')).set(qn('w:val'), 'FFFFFF')
            rpr.find(qn('w:b')).attrib.pop(qn('w:val'), None)
        p.append(r)


T_TWO = copy.deepcopy(find_table("Tab", 2))


def table2(headers, rows):
    t = copy.deepcopy(T_TWO)
    trs = t.findall(qn('w:tr'))
    for tr in trs:
        t.remove(tr)
    h = copy.deepcopy(trs[0])
    for tc, text in zip(h.findall(qn('w:tc')), headers):
        set_cell(tc, text, header=True)
    t.append(h)
    for row in rows:
        r = copy.deepcopy(trs[1])
        for tc, text in zip(r.findall(qn('w:tc')), row):
            set_cell(tc, text)
        t.append(r)
    return t


CALLOUTS = {k: copy.deepcopy(find_callout(k)) for k in ('Tip', 'Note', 'Caution', 'Rule of thumb')}


def callout(kind, markup):
    t = copy.deepcopy(CALLOUTS[kind])
    p = t.find('.//' + qn('w:p'))
    runs = p.findall(qn('w:r'))
    for r in runs[1:]:
        p.remove(r)
    for r in runs_from(markup):
        p.append(r)
    return t


# numbered lists restart at 1 through a fresh copy of the list the guide already uses
numbering = d.part.numbering_part.element
_nums = numbering.findall(qn('w:num'))
_next = max(int(n.get(qn('w:numId'))) for n in _nums) + 1
_tpl = [n for n in _nums if n.get(qn('w:numId')) == '10'][0]


def numbered(items):
    global _next
    n = copy.deepcopy(_tpl)
    n.set(qn('w:numId'), str(_next))
    for o in n.findall(qn('w:lvlOverride')):
        n.remove(o)
    ov = etree.SubElement(n, qn('w:lvlOverride'))
    ov.set(qn('w:ilvl'), '0')
    etree.SubElement(ov, qn('w:startOverride')).set(qn('w:val'), '1')
    numbering.append(n)
    nid = _next
    _next += 1
    return [para(t, 'ListNumber', nid) for t in items]


def picture(path, width_in, alt):
    """A centred picture paragraph with alternative text, made through python-docx and moved into place."""
    p = d.add_paragraph()
    p.alignment = 1
    p.add_run().add_picture(path, width=Inches(width_in))
    for dp in p._p.iter('{http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing}docPr'):
        dp.set('descr', alt)
        dp.set('title', alt.split('.')[0])
    el = p._p
    el.getparent().remove(el)
    return el


def section_break(landscape):
    """An empty paragraph that ends a section, with the page settings copied from the document's own."""
    sect = copy.deepcopy(body.find(qn('w:sectPr')))
    for tag in ('w:titlePg',):
        for e in sect.findall(qn(tag)):
            sect.remove(e)
    pg = sect.find(qn('w:pgSz'))
    w, h = pg.get(qn('w:w')), pg.get(qn('w:h'))
    if landscape:
        pg.set(qn('w:w'), h)
        pg.set(qn('w:h'), w)
        pg.set(qn('w:orient'), 'landscape')
    typ = sect.find(qn('w:type'))
    if typ is None:
        typ = etree.Element(qn('w:type'))
        sect.insert(0, typ)
    typ.set(qn('w:val'), 'nextPage')
    p = etree.Element(qn('w:p'))
    etree.SubElement(p, qn('w:pPr')).append(sect)
    return p


def after(anchor, *els):
    cur = anchor
    for e in els:
        for x in (e if isinstance(e, list) else [e]):
            cur.addnext(x)
            cur = x
    return cur



def before_h1(text):
    return P(para_index(text, 'Heading 1'))


# ---- what is new
anchor = P(para_index('The agents work as one chain.')) if False else None
new = BUL('**Professional quotes, proposals, contracts and agreements.** Fixed, professionally laid-out templates in the RFQs, Estimates, CRM and Counsel tabs. Fill in the details, review the finished document beside the form, then print it or save it as a PDF, download it for Word, copy it or email it (Parts 8.6, 9.6 and 14.11).')
for i, p in enumerate(d.paragraphs):
    if (p.text or '').startswith('Hand-off tasks.'):
        p._p.addnext(new)
        break

# ---- Part 8.6
part9 = before_h1('Part 9 \u00b7')
p86 = [
    H2('8.6 The quote document'),
    BODY('Once the costed quote looks right, press **Quote document** at the top of the RFQ. A professional quote is built from the RFQ: your letterhead, the customer, a table of parts with quantities and prices, the terms and a place to sign. The parts and prices come from the RFQ and can still be changed here.'),
    *numbered([
        'Open the RFQ and press **Quote document**.',
        'Check the customer, the quote number, the valid-until date, the payment terms, the lead time and the delivery terms in the form on the left.',
        'Change an item, a quantity or a price in **Items and prices** if you need to. Add a discount or a tax rate if they apply.',
        'Read the finished quote on the right. It updates as you type.',
        'Press **Print or save as PDF** to send a PDF, **Download for Word** to edit it further, **Copy text** to paste it into an email, or **Email it** to open an email to the customer.',
    ]),
    BODY('The same page offers a **Proposal** for larger jobs: a summary, goals, what you will do, what the customer receives, the timeline, assumptions and next steps, followed by the price.'),
    callout('Caution', 'Nothing is saved or sent for you. The document is built on the page from the details in the form, so print or download it before you leave. Approve the quote in the RFQ first; the document only presents the prices, and it does not approve them.'),
    SPACER(),
]
part9.addprevious(p86[0])
after(p86[0], *p86[1:])

# ---- Part 9.6
part10 = before_h1('Part 10 \u00b7')
p96 = [
    H2('9.6 Contract and agreement templates'),
    BODY('The **Contract templates** tab in Counsel holds fixed templates, so the wording is the same every time and an attorney only has to review it once. They are different from **Draft a document**, where Counsel writes a custom first draft.'),
    table2(['Template', 'Use it for'], [
        ['Supply agreement (goods)', 'A seller supplying goods to a buyer: orders, price, delivery, inspection, warranty and limits on liability'],
        ['Services agreement', 'A provider doing services for a client: scope, fees, who owns the work, confidentiality and liability'],
        ['Mutual non-disclosure agreement', 'Both sides protect what they share while they talk about doing business'],
    ]),
    SPACER(),
    *numbered([
        'Open **Counsel**, then **Contract templates**, and choose the agreement.',
        'Fill in the parties, their addresses, the deal details and the state whose law applies. Anything you leave empty shows as a [bracketed blank] in the agreement, so nothing is invented.',
        'For the supply and services agreements, list the goods or fees in **Items and prices**. They appear as Schedule A.',
        'Read the agreement on the right. Print or save it as a PDF, download it for Word, copy it or email it.',
        'Before anyone signs, copy the text and use **Review a contract** in Counsel, and have a licensed attorney sign off.',
    ]),
    callout('Caution', 'These templates are standard starting points, not legal advice. Every agreement carries a note saying so. A contract that is large, unusual, international or in dispute should be written or reviewed by an attorney.'),
    SPACER(),
]
part10.addprevious(p96[0])
after(p96[0], *p96[1:])

# ---- Part 14.11
part15 = before_h1('Part 15 \u00b7')
p1411 = [
    H2('14.11 Proposals and quotes from a deal'),
    BODY('Open a deal and press **Proposal or quote**. A proposal is built from the deal: the customer and contact, the deal title and value, and the sections of a business proposal. Switch to **Quote** at the top for a priced offer with terms. Estimates work the same way: press **Document** on an estimate to turn it into a quote or proposal. Both pages offer the same buttons to print or save as a PDF, download for Word, copy the text or email it.'),
    callout('Tip', 'A proposal reads best when the Summary says in two sentences what the customer needs and what you will do, and the Next steps list says what happens after they sign.'),
    SPACER(),
]
part15.addprevious(p1411[0])
after(p1411[0], *p1411[1:])

# ---- appendices
def add_rows(table, rows):
    last = table.findall(qn('w:tr'))[-1]
    for row in rows:
        r = copy.deepcopy(last)
        for tc, text in zip(r.findall(qn('w:tc')), row):
            set_cell(tc, text)
        table.append(r)


add_rows(find_table('I want to\u2026'), [
    ['Make a professional quote from an RFQ', 'RFQs to quotes \u2192 open the RFQ \u2192 Quote document'],
    ['Make a quote or proposal from an estimate', 'Estimates \u2192 Document'],
    ['Make a proposal or quote from a deal', 'CRM \u2192 open the deal \u2192 Proposal or quote'],
    ['Fill in a contract or agreement', 'Counsel \u2192 Contract templates'],
])
add_rows(find_table('Term'), [
    ['Template', 'A fixed document with blanks you fill in. The wording is the same every time'],
    ['Schedule A', 'The table of prices at the front of a supply or services agreement'],
])
t = find_table('#')
last = t.findall(qn('w:tr'))[-1]
n = int(''.join(x.text or '' for x in last.findall(qn('w:tc'))[0].iter(qn('w:t'))).strip())
for a, b in [
    ('Open an RFQ, press Quote document, change a quantity, then press Print or save as PDF.', 'The quote on the right updates as you type. The print preview shows only the quote, with your letterhead'),
    ('Open Counsel, choose Contract templates, then Mutual non-disclosure agreement. Leave the second party empty.', 'The agreement shows [Second party] as a bracketed blank, with signature blocks and a note that it is not legal advice'),
]:
    n += 1
    r = copy.deepcopy(last)
    cells = r.findall(qn('w:tc'))
    set_cell(cells[0], str(n))
    set_cell(cells[1], a)
    set_cell(cells[2], b)
    t.append(r)

d.save(DOC)
print('saved', DOC)
