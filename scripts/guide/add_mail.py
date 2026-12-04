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


# what is new
for p in d.paragraphs:
    if (p.text or '').startswith('Paperwork on a deal.'):
        p._p.addnext(BUL('**Mail.** A new page in the Sales & CRM section shows every email to and from customers and leads as conversations you can read, reply to and keep on their history (Part 14.13).'))
        break

# menu table row
for t in d.tables:
    if len(t.columns) == 2 and t.rows[0].cells[0].text.strip() == 'Section':
        for r in t.rows[1:]:
            if r.cells[0].text.strip() == 'Sales & CRM':
                runs = r.cells[1].paragraphs[0].runs
                runs[0].text = 'CRM \u00b7 Mail \u00b7 Quoting rules \u00b7 RFQs to quotes'
                for x in runs[1:]:
                    x.text = ''

part15 = before_h1('Part 15 \u00b7')
p1413 = [
    H2('14.13 Mail'),
    BODY('Open **Mail** in the Sales & CRM section. It shows every email on every contact\u2019s history as conversations, the way a mail program does. Replies and new emails you send from here are added to the contact\u2019s history, so the CRM always has the whole conversation.'),
    table2(['Folder', 'What it shows'], [
        ['Needs reply', 'Conversations where the last message came in and nobody has handled it'],
        ['All', 'Every conversation, newest first'],
        ['Sent', 'Conversations where you have written'],
        ['Drafts to approve', 'Emails the Follow-up agent wrote for you to read, edit and send. Nothing is sent until you approve it'],
    ]),
    SPACER(),
    *numbered([
        'Open **Mail**. It starts on **Needs reply** when anything is waiting.',
        'Select a conversation to read it. Messages are in order, oldest first, with your replies on the right.',
        'Type your answer under **Reply** and press **Send reply**.',
        'If no answer is needed, press **Mark handled** to take it off Needs reply.',
        'To write to someone new, press **New email**, choose the contact, and write the message.',
    ]),
    BODY('**Search** looks through the subject, the sender, the company and the text of every message. **Open in CRM** goes to the contact, and **Proposal or quote** appears when the conversation belongs to a deal.'),
    callout('Note', 'Mail shows email that was sent from here or that your mail service forwards to the CRM. Until forwarding is set up, a banner at the top says so, and your administrator can follow Part 16.1 (SMTP settings for sending, and the integration key for receiving). Mail does not read your own Gmail or Outlook inbox directly; a two-way link to them is planned.'),
    callout('Caution', 'Contacts who asked not to be contacted are left out of New email, and a reply to them is refused. Check the address before you send.'),
    SPACER(),
]
part15.addprevious(p1413[0])
after(p1413[0], *p1413[1:])

def add_rows(table, rows):
    last = table.findall(qn('w:tr'))[-1]
    for row in rows:
        r = copy.deepcopy(last)
        for tc, text in zip(r.findall(qn('w:tc')), row):
            set_cell(tc, text)
        table.append(r)

add_rows(find_table('I want to\u2026'), [
    ['Read and answer customer email', 'Mail \u2192 Needs reply'],
    ['Write a new email to a contact', 'Mail \u2192 New email'],
    ['Approve a drafted email', 'Mail \u2192 Drafts to approve'],
])
add_rows(find_table('Term'), [['Needs reply', 'In Mail, a conversation whose last message came in and has not been answered or marked handled']])

# the mind map picture
from docx.opc.constants import RELATIONSHIP_TYPE as RT
png = open('docs/guide/mind-map.png', 'rb').read()
done = False
for rel in d.part.rels.values():
    if rel.reltype == RT.IMAGE:
        part = rel.target_part
        if part.blob[:8] == b'\x89PNG\r\n\x1a\n' and int.from_bytes(part.blob[16:20], 'big') == 3300:
            part._blob = png
            done = True
print('mind map replaced' if done else 'MIND MAP NOT FOUND')
d.save(DOC)
print('saved', DOC)
