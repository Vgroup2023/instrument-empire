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


set_text(P(para_index('Version 1.5')), 'Version 1.6 \u00b7 December 2026')
new_h = H2('What is new in version 1.6')
P(para_index('What is new in version 1.5', 'Heading 2')).addprevious(new_h)
after(new_h,
      BUL('**One inbox for everything waiting on you.** The Team inbox opens on **Everything**: tasks, CRM tasks, customer messages to answer, drafts to approve, urgent agent findings and quotes to review, most urgent first, each with **Open** and, where it applies, **Mark done** (Part 7.6).'),
      BUL('**Paperwork on a deal.** A deal now lists the estimates and invoices for its customer, with the invoice made when it was won (Part 14.12).'))

part8 = before_h1('Part 8 \u00b7')
p76 = [
    H2('7.6 Your inbox: everything waiting on you'),
    BODY('Open the **Team inbox** (Workspace section). It opens on **Everything**, one list from every part of the application, so you do not have to visit each tab to find out what needs you.'),
    table2(['What you see', 'Where it comes from'], [
        ['Task', 'Work another team or the application handed to you or your department'],
        ['CRM task', 'A task on a contact or deal, such as a call back or a check-in'],
        ['Message to answer', 'A customer email, text or call that has not been marked handled'],
        ['Draft to approve', 'A reply the Follow-up agent wrote for you to read, edit and send'],
        ['Agent finding', 'A critical or high finding from the trade agents'],
        ['Quote to review', 'An RFQ waiting for an estimator'],
    ]),
    SPACER(),
    BODY('The most urgent items come first: urgent messages and findings, then anything overdue, then what is due soonest, then the newest. Select **Open** to go to the page where you deal with an item. Select **Mark done** on a task, a CRM task or a message to tick it off from here. Findings, drafts and quotes are cleared on their own pages, because they need a decision.'),
    BODY('You only see the parts you may open. Someone outside Sales does not see CRM items, and someone outside Operations does not see agent findings. The earlier tabs are still there: **Team tasks** (work handed to you), **Handed on** and **Finished**.'),
    callout('Tip', 'Start the day here, then work the list from the top. It is the same order the **What to do next** list on the AI agents page uses for the agents.'),
    SPACER(),
]
part8.addprevious(p76[0])
after(p76[0], *p76[1:])

part15 = before_h1('Part 15 \u00b7')
p1412 = [
    H2('14.12 Documents and money on a deal'),
    BODY('Open a deal. Under the history, **Documents and money** lists the estimates and invoices for the deal\u2019s customer, newest first. An invoice shows whether it is paid or how much is still due. The invoice made automatically when the deal was won is marked. Select a line to open it. Use **Proposal or quote** at the bottom of the deal to make a new document (Part 14.11).'),
    callout('Note', 'The list follows the customer, not only the deal, so a deal with no customer yet shows nothing until the contact becomes a customer. This happens automatically when the deal is won.'),
    SPACER(),
]
part15.addprevious(p1412[0])
after(p1412[0], *p1412[1:])

def add_rows(table, rows):
    last = table.findall(qn('w:tr'))[-1]
    for row in rows:
        r = copy.deepcopy(last)
        for tc, text in zip(r.findall(qn('w:tc')), row):
            set_cell(tc, text)
        table.append(r)

add_rows(find_table('I want to\u2026'), [
    ['See everything waiting on me', 'Team inbox \u2192 Everything'],
    ['See a deal\u2019s estimates and invoices', 'CRM \u2192 open the deal \u2192 Documents and money'],
])
add_rows(find_table('Term'), [
    ['Everything (inbox)', 'The first tab of the Team inbox: tasks, messages, drafts, findings and quotes waiting on you, most urgent first'],
])
d.save(DOC)
print('saved', DOC)
