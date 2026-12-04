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
H3 = lambda t: para(t, 'Heading3')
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


for p in d.paragraphs:
    if (p.text or '').startswith('Mail. A new page'):
        p._p.addnext(BUL('**Calls.** A new page in the Sales & CRM section lists every call, shows who needs a call back, and lets you call a contact from the application. Missed calls become a call-back task automatically (Part 14.14).'))
        break

for t in d.tables:
    if len(t.columns) == 2 and t.rows[0].cells[0].text.strip() == 'Section':
        for r in t.rows[1:]:
            if r.cells[0].text.strip() == 'Sales & CRM':
                runs = r.cells[1].paragraphs[0].runs
                runs[0].text = 'Calls \u00b7 CRM \u00b7 Mail \u00b7 Quoting rules \u00b7 RFQs to quotes'
                for x in runs[1:]:
                    x.text = ''

part15 = before_h1('Part 15 \u00b7')
p1414 = [
    H2('14.14 Calls'),
    BODY('Open **Calls** in the Sales & CRM section. Every call is on the contact\u2019s history and also listed here, newest first, with how long it ran, any notes, and a link to the recording when there is one.'),
    table2(['Filter', 'What it shows'], [
        ['Needs a call back', 'Incoming calls nobody has marked handled, missed calls and voicemails first'],
        ['All', 'Every call'],
        ['Missed', 'Incoming calls that were not answered, or that left a voicemail'],
        ['Outgoing', 'Calls you made'],
    ]),
    SPACER(),
    BODY('The boxes at the top show how many calls there are, how many came in and went out, how many were missed and the average length.'),
    H3('Calling someone'),
    *numbered([
        'Find the person (or search for them) and press **Call**.',
        'Type **your own phone number** the first time. It is remembered on this device.',
        'Press **Call now**. Your phone rings. When you answer, you are connected to the contact. They see the company number, not yours.',
        'When the call ends it is added to their history, with the length and any recording.',
    ]),
    H3('Logging a call'),
    BODY('For a call made on any other phone, press **Log a call**. Choose the person, whether you called them or they called you, how it went (spoke, no answer, left a voicemail), how many minutes it took, and what was said. It is added to their history like any other call.'),
    H3('Missed calls'),
    BODY('When someone rings and nobody answers, the call is recorded and a task to **call them back** is created, due in four hours. It appears in the Team inbox under Everything, and on this page under Needs a call back. When you have dealt with it, press **Mark handled**. If the caller leaves a voicemail, the message and its recording are added to the call, and the Inbox agent reads it and raises an alert if it sounds urgent.'),
    callout('Caution', 'Recording is off unless your administrator turns it on. When it is on, both people hear a notice, and the notice must stay on: some states require everyone on a call to agree to recording. Only use recordings for the reason the caller was told.'),
    callout('Note', 'Calling from the application needs a Twilio account, which your administrator sets up once (Part 16.1). Until then the page shows a note at the top, and you can still log calls by hand. Calls made on a phone that is not connected to Twilio are not recorded automatically, so log them.'),
    SPACER(),
]
part15.addprevious(p1414[0])
after(p1414[0], *p1414[1:])

# settings table (16.1)
st = find_table('Setting', 3)
last = st.findall(qn('w:tr'))[-1]
for a, b, c in [
    ('TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN, TWILIO_FROM', 'Text messages and calling from the Calls page. Point the Twilio number\u2019s incoming-call setting at /api/integrations/twilio/inbound and its status callback at /api/integrations/twilio/status', 'No texting or calling; calls can still be logged by hand'),
    ('CALLS_FORWARD_TO, CALLS_RECORD=on', 'The phone number incoming calls ring (otherwise callers leave a message), and recording of calls with a notice to both people', 'Callers leave a message; calls are not recorded'),
]:
    r = copy.deepcopy(last)
    cells = r.findall(qn('w:tc'))
    set_cell(cells[0], a)
    set_cell(cells[1], b)
    set_cell(cells[2], c)
    st.append(r)

def add_rows(table, rows):
    last = table.findall(qn('w:tr'))[-1]
    for row in rows:
        r = copy.deepcopy(last)
        for tc, text in zip(r.findall(qn('w:tc')), row):
            set_cell(tc, text)
        table.append(r)

add_rows(find_table('I want to\u2026'), [
    ['Call a customer from the application', 'Calls \u2192 Call'],
    ['See who needs a call back', 'Calls \u2192 Needs a call back'],
    ['Record a call I made on another phone', 'Calls \u2192 Log a call'],
])
add_rows(find_table('Term'), [['Call back', 'A task made automatically when an incoming call is missed, due in four hours']])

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
