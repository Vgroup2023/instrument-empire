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








for p in d.paragraphs:
    if (p.text or '').startswith('Chat. A new page'):
        p._p.addnext(BUL('**A phone in your browser, and call transcripts.** Call and take calls from the Calls page with a headset, and have what is said typed up and added to the call (Part 14.14).'))
        break

missed = None
for p in d.paragraphs:
    if p.style.name == 'Heading 3' and (p.text or '').strip() == 'Missed calls':
        missed = p._p
        break
new = [
    H3('The phone in your browser'),
    BODY('When your administrator has set it up, the top of the Calls page shows **Phone in your browser**. Press **Open the phone**; your browser asks to use the microphone the first time. Then type a number and press **Call**, or press **Call here** next to anyone in the list. **Ring my phone** still rings your own phone first.'),
    BODY('During a call you can **Mute**, open the **Keypad** (to press numbers for a phone menu) and **Hang up**. Tick **Take incoming calls here** and calls to the company number ring this browser as well as any forwarding phone. The call goes to whoever answers first. A headset gives the clearest sound.'),
    H3('Transcripts'),
    BODY('When transcripts are on, what is said is typed up as the call goes on and added to the call\u2019s notes under **Transcript**, with each line marked **Us** or **Them**. Open a call in the list to read it. When an incoming call ends, the Inbox agent reads the transcript like any other message and raises an alert if it sounds urgent. Notes you type by hand are kept alongside it, and recordings stay as links.'),
    callout('Caution', 'Typing up a call means its audio is processed by a speech service, so both people are told at the start of the call that it may be transcribed. Do not switch that notice off. A transcript can contain card numbers, health details and other private information, so treat it like a recording and share it only as widely as the caller was told.'),
]
if missed is not None:
    missed.addprevious(new[0])
    after(new[0], *new[1:])
else:
    print('Missed calls heading not found')

st = find_table('Setting', 3)
last = st.findall(qn('w:tr'))[-1]
for a, b, c in [
    ('TWILIO_API_KEY_SID, TWILIO_API_KEY_SECRET, TWILIO_TWIML_APP_SID', 'The phone in the browser. Create a Twilio API key and a TwiML app whose voice address is /api/integrations/twilio/client', 'The Calls page has no browser phone'),
    ('CALLS_BROWSER_IDENTITY', 'The name browsers register under to take incoming calls (default office)', 'Uses the default'),
    ('CALLS_TRANSCRIBE=on, CALLS_LANGUAGE', 'Typing up calls as they happen, with a notice to both people. CALLS_LANGUAGE is the spoken language, for example en-US or es-US', 'Calls are not transcribed'),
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
    ['Call from my computer', 'Calls \u2192 Phone in your browser \u2192 Open the phone'],
    ['Take incoming calls in my browser', 'Calls \u2192 Phone in your browser \u2192 Take incoming calls here'],
    ['Read what was said on a call', 'Calls \u2192 open the call \u2192 Transcript'],
])
add_rows(find_table('Term'), [['Transcript', 'The words of a call, typed up as it happens and added to the call\u2019s notes. Each line is marked Us or Them']])
d.save(DOC)
print('saved', DOC)
