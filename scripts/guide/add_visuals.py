"""Adds version 1.5 material to the Training Guide: the big-picture mind map and infographic (on a landscape page and a portrait page),
the agent-chain section in Part 7, and the matching routine, quick-reference and glossary rows. Edits the document in place so every
style stays as it is. Run: python3 scripts/guide/add_visuals.py <guide.docx> docs/guide"""
import copy
import json
import re
import sys

from docx import Document
from docx.oxml.ns import qn
from docx.shared import Inches
from lxml import etree

DOC, IMG = sys.argv[1], sys.argv[2]
d = Document(DOC)
body = d.element.body
data = json.load(open(f'{IMG}/data.json'))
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


T_TWO, T_TWO_SRC = copy.deepcopy(find_table('Tab', 2)), None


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


CALLOUTS = {k: copy.deepcopy(find_callout(k)) for k in ('Tip', 'Note', 'Rule of thumb')}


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


# ============================================================================================ version and what is new
set_text(P(para_index('Version 1.4')), 'Version 1.5 · December 2026')
new_h = H2('What is new in version 1.5')
P(para_index('What is new in version 1.4', 'Heading 2')).addprevious(new_h)
after(new_h,
      BUL('**The agents work as one chain.** Fifteen agents, from the first customer message to the money arriving, run in order and hand their results to the next one. The AI agents page opens with **What to do next**, and a strip on each touch-point page shows where its work came from and where it goes (Part 7.5).'),
      BUL('**A big picture at the front of the guide.** A mind map of the whole application and an infographic of the agent chain (see The big picture, before Part 1).'),
      BUL('**Hand-off tasks.** An approved quote, an order ready to ship and a delivered file with no invoice each make a task for the next team, once.'))

# ============================================================================================ the big picture (before Part 1)
part1 = P(para_index('Part 1 ·', 'Heading 1'))
intro = [
    section_break(landscape=False),
    H1('The big picture'),
    BODY('Two pictures show how everything fits. The **mind map** shows every page in the application under its menu section. The **infographic** shows the agents working in order, from a customer’s first message to the money arriving, and where you step in. Come back to them whenever you are not sure where something lives or what happens next.'),
]
mind = [
    H2('Everything on one page: the mind map'),
    BODY('Each colour is a menu section, and the pages inside it are in alphabetical order. Select a page in the left menu to open it.'),
    picture(f'{IMG}/mind-map.png', 7.4, 'Mind map of the GloblexAI Office ERP. The centre is the application, with eight branches for the menu sections: Insights, Sales and CRM, Operations, Customers and billing, Accounting, People and payroll, Workspace and Administration, each listing its pages.'),
    section_break(landscape=True),
]
info = [
    H2('From the first message to the money: the infographic'),
    BODY('Fifteen agents work as one chain in six phases. Each hands its result to the next, and each box names the page where you do the part an agent cannot.'),
    picture(f'{IMG}/infographic-1.png', 6.0, 'Infographic, first half. The agent chain from the first message: Win the work (Inbox, Follow-up and Pipeline agents), Quote it (Quoting estimator) and Take and ship the order (Order Intake, Customer Service, Order Processing, Shipping Processing).'),
    picture(f'{IMG}/infographic-2.png', 6.0, 'Infographic, second half. Stay compliant (HTS Oracle, Export Shield, CBP Sentinel, DocuPilot, Risk Radar), Bill and collect (BillBot) and Report (Alert and Reporting agents), with how the chain helps you.'),
    callout('Rule of thumb', 'Read the chain from top to bottom. If something is stuck, find its step in the infographic, open the page named in its box, and clear what is waiting there. The next agent picks it up on the next run.'),
    SPACER(),
]
part1.addprevious(intro[0])
after(intro[0], *intro[1:])
last = part1.getprevious()
after(last, *mind)
last = part1.getprevious()
after(last, *info)

# ============================================================================================ Part 7.5 how the agents work together
h74 = para_index('7.4 Official tariff and screening data', 'Heading 2')
# the end of 7.4 is just before the next Heading 1
nxt = None
for i in range(h74 + 1, len(d.paragraphs)):
    if d.paragraphs[i].style.name == 'Heading 1':
        nxt = P(i)
        break
phase_rows = []
for ph in data['phases']:
    steps = [s for s in data['chain'] if s['phase'] == ph['id']]
    phase_rows.append([f"**{ph['name']}**", '; '.join(f"{s['name']} → {s['handsOver'][0].lower()}{s['handsOver'][1:]}" for s in steps)])
agents_75 = [
    H2('7.5 How the agents work together'),
    BODY('The agents are not separate tools. They are one chain, in the order the work flows, and each one passes its result to the next. The same chain covers the CRM agents, the Quoting estimator, the four Order desk agents and the six trade agents. The infographic at the front of this guide shows it.'),
    table2(['Phase', 'The agents in order, and what each hands on'], phase_rows),
    SPACER(),
    BODY('**Running the chain.** Press **Run all now** on the AI agents page, or let the scheduled run do it. The agents always run in the same order: the CRM agents first, because a customer’s message starts everything, then the Order desk, then the trade agents that check each shipment file, and last the hand-offs below. A problem in one step does not stop the others.'),
    BODY('**Hand-offs.** Some work falls between two agents, so the application hands it to the next team as a task in the Team inbox. Each is made once, however many times the agents run:'),
    table2(['When this happens', 'This team gets a task'], [
        ['A quote is approved but no estimate has been made from it', 'Sales: send the approved quote'],
        ['An order passes credit and stock and is ready to ship', 'Operations: ship the order and record the tracking'],
        ['A file is delivered and has not been invoiced', 'Finance: invoice the delivered file'],
    ]),
    SPACER(),
    BODY('**Guidance.** The top of the AI agents page lists **What to do next**. Urgent items come first, then the earliest step in the chain with anything waiting. Each line names the step, how many items wait, what the step passes on when you finish, and links to the page where you work on it. Below it, the chain shows every step with a **waiting** count, or **Clear**.'),
    BODY('**The workflow strip.** On the CRM, RFQs to quotes, Quoting rules, Estimates, Order desk, Shipments, Operations board, Invoices and Payment links pages, a strip at the top shows which agent the work came from and which agent it passes to, with links to both.'),
    callout('Tip', 'Start the day on the AI agents page. Work **What to do next** from the top. Clearing an item from an earlier step lets the later agents continue on the next run.'),
    SPACER(),
]
nxt.addprevious(agents_75[0])
after(agents_75[0], *agents_75[1:])

# ============================================================================================ routines, quick reference, glossary
def add_after(match, markup, style='ListBullet'):
    src = P(para_index(match))
    p = copy.deepcopy(src)
    for r in p.findall(qn('w:r')):
        p.remove(r)
    for r in runs_from(markup):
        p.append(r)
    src.addnext(p)


add_after('Open CRM, then Follow-ups and Next up', 'Open **AI agents** and work **What to do next** from the top. Clear urgent items first.')


def add_rows(table, rows):
    last = table.findall(qn('w:tr'))[-1]
    for row in rows:
        r = copy.deepcopy(last)
        for tc, text in zip(r.findall(qn('w:tc')), row):
            set_cell(tc, text)
        table.append(r)


add_rows(find_table('I want to…'), [
    ['See what to do next across every agent', 'AI agents → What to do next'],
    ['See where a page sits in the agent chain', 'The strip at the top of the page'],
    ['Run every agent in order', 'AI agents → Run all now'],
])
add_rows(find_table('Term'), [
    ['Agent chain', 'The fifteen agents in the order the work flows, each handing its result to the next'],
    ['Hand-off', 'A task the application makes for the next team where work would otherwise fall between two agents. Each is made once'],
    ['Workflow strip', 'The line at the top of a touch-point page that shows which agent the work came from and which it goes to'],
    ['What to do next', 'The list at the top of the AI agents page: urgent items first, then the earliest step in the chain with work waiting'],
])
t = find_table('#')
last = t.findall(qn('w:tr'))[-1]
n = int(''.join(x.text or '' for x in last.findall(qn('w:tc'))[0].iter(qn('w:t'))).strip())
for a, b in [
    ('Open AI agents and read What to do next. Press Run all now, then read it again.', 'The list is in order, urgent first. After the run, the counts on the chain steps update'),
    ('Open the Order desk, Shipments and CRM pages and read the strip at the top of each.', 'Each strip names the agent the work came from and the one it passes to'),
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
