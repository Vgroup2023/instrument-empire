"""Draws the Training Guide's mind map and infographic from docs/guide/data.json (see export-data.ts).
Run: python3 scripts/guide/make_visuals.py docs/guide/data.json docs/guide"""
import json
import sys
from PIL import Image, ImageDraw, ImageFont

DATA, OUT = sys.argv[1], sys.argv[2]
d = json.load(open(DATA))
F = '/usr/share/fonts/truetype/liberation/LiberationSans-%s.ttf'
font = lambda size, bold=False: ImageFont.truetype(F % ('Bold' if bold else 'Regular'), size)

NAVY, INK, MUTED, LINE, BG = '#0F2A4A', '#10223B', '#5B6B80', '#CBD5E1', '#F7F9FC'
SECTION_COLORS = {
    'Insights': '#2563EB', 'Sales & CRM': '#D97706', 'Operations': '#0F766E', 'Customers & billing': '#7C3AED',
    'Accounting': '#B91C1C', 'People & payroll': '#15803D', 'Workspace': '#475569', 'Administration': '#0F2A4A',
}
PHASE_COLORS = {'win': '#D97706', 'quote': '#7C3AED', 'order': '#0F766E', 'comply': '#B91C1C', 'bill': '#15803D', 'report': '#2563EB'}


def wrap(draw, text, fnt, width):
    lines, cur = [], ''
    for w in text.split():
        t = f'{cur} {w}'.strip()
        if draw.textlength(t, font=fnt) <= width:
            cur = t
        else:
            lines.append(cur)
            cur = w
    if cur:
        lines.append(cur)
    return lines


def centered(draw, xy, text, fnt, fill):
    w = draw.textlength(text, font=fnt)
    draw.text((xy[0] - w / 2, xy[1]), text, font=fnt, fill=fill)


def curve(draw, a, b, color, width):
    """A smooth S-shaped connector from a to b."""
    (x1, y1), (x2, y2) = a, b
    pts = []
    for i in range(41):
        t = i / 40
        s = t * t * (3 - 2 * t)
        pts.append((x1 + (x2 - x1) * t, y1 + (y2 - y1) * s))
    draw.line(pts, fill=color, width=width, joint='curve')


# ----------------------------------------------------------------------------------------------- mind map
def mind_map(path):
    W, H = 3300, 1900
    img = Image.new('RGB', (W, H), 'white')
    dr = ImageDraw.Draw(img)
    menu = {g['title']: g['items'] for g in d['menu']}
    left = ['Insights', 'Sales & CRM', 'Operations', 'Customers & billing', 'Workspace']
    right = ['Accounting', 'People & payroll', 'Administration']
    cx, cy = W // 2, H // 2 + 20

    dr.text((70, 40), 'GloblexAI Office ERP: everything on one page', font=font(60, True), fill=NAVY)
    dr.text((70, 120), 'Eight menu sections. Pages inside each section are in alphabetical order.', font=font(34), fill=MUTED)

    leaf_font, branch_font = font(31), font(38, True)
    pill_h, gap, group_gap = 52, 12, 44

    def layout(names, side):
        total = sum(len(menu[n]) * (pill_h + gap) for n in names) + group_gap * (len(names) - 1)
        y = 220 + (H - 220 - 60 - total) / 2
        nodes = []
        for n in names:
            h = len(menu[n]) * (pill_h + gap) - gap
            nodes.append((n, y, h))
            y += h + gap + group_gap
        return nodes

    # root
    rw, rh = 520, 236
    for side, names in (('L', left), ('R', right)):
        for n, y, h in layout(names, side):
            col = SECTION_COLORS[n]
            by = y + h / 2
            bx = cx - 520 if side == 'L' else cx + 520
            curve(dr, (cx + (-rw / 2 if side == 'L' else rw / 2), cy), (bx + (150 if side == 'L' else -150), by), col, 9)
            # leaves
            lx = 90 if side == 'L' else W - 90 - 560
            for i, item in enumerate(menu[n]):
                ly = y + i * (pill_h + gap)
                curve(dr, (bx + (-150 if side == 'L' else 150), by), (lx + (560 if side == 'L' else 0), ly + pill_h / 2), col, 4)
            for i, item in enumerate(menu[n]):
                ly = y + i * (pill_h + gap)
                dr.rounded_rectangle((lx, ly, lx + 560, ly + pill_h), radius=26, fill='white', outline=col, width=4)
                lines = wrap(dr, item, leaf_font, 520)
                centered(dr, (lx + 280, ly + (pill_h - 31) / 2 - 3), lines[0] if len(lines) == 1 else lines[0], leaf_font, INK)
            bw, bh = 300, 96
            dr.rounded_rectangle((bx - bw / 2, by - bh / 2, bx + bw / 2, by + bh / 2), radius=30, fill=col)
            lines = wrap(dr, n, branch_font, bw - 30)
            for j, ln in enumerate(lines):
                centered(dr, (bx, by - (len(lines) * 44) / 2 + j * 44 + 2), ln, branch_font, 'white')
    dr.rounded_rectangle((cx - rw / 2, cy - rh / 2, cx + rw / 2, cy + rh / 2), radius=60, fill=NAVY)
    centered(dr, (cx, cy - 78), 'GloblexAI', font(60, True), 'white')
    centered(dr, (cx, cy - 8), 'Office ERP', font(60, True), 'white')
    centered(dr, (cx, cy + 70), 'sign in once, work in eight sections', font(27), '#BFD0EA')
    img.save(path, optimize=True)


# ----------------------------------------------------------------------------------------------- infographic
def infographic(path):
    W = 2100
    steps = {p['id']: [s for s in d['chain'] if s['phase'] == p['id']] for p in d['phases']}
    box_w, box_h, col_gap, row_gap = 880, 262, 120, 40
    left_x = (W - (2 * box_w + col_gap)) // 2
    rows = sum((len(v) + 1) // 2 for v in steps.values())
    H = 330 + len(d['phases']) * 190 + rows * (box_h + row_gap) + 700
    img = Image.new('RGB', (W, H), BG)
    dr = ImageDraw.Draw(img)

    dr.rectangle((0, 0, W, 250), fill=NAVY)
    dr.text((90, 50), 'From the first message to the money', font=font(78, True), fill='white')
    dr.text((90, 160), 'Fifteen agents work as one chain. Each hands its result to the next. You step in where a step shows work waiting.', font=font(33), fill='#BFD0EA')

    y = 300
    num = 0
    split = None
    for ph in d['phases']:
        col = PHASE_COLORS[ph['id']]
        if ph['id'] == 'comply':
            split = y - 20
        dr.rounded_rectangle((70, y, W - 70, y + 92), radius=46, fill=col)
        dr.text((120, y + 15), ph['name'], font=font(48, True), fill='white')
        dr.text((120 + dr.textlength(ph['name'], font=font(48, True)) + 28, y + 30), ph['blurb'], font=font(31), fill='white')
        y += 92 + 34
        items = steps[ph['id']]
        for i, s in enumerate(items):
            num += 1
            r, c = divmod(i, 2)
            x = left_x + c * (box_w + col_gap)
            by = y + r * (box_h + row_gap)
            dr.rounded_rectangle((x, by, x + box_w, by + box_h), radius=28, fill='white', outline=col, width=5)
            dr.ellipse((x + 24, by + 24, x + 96, by + 96), fill=col)
            centered(dr, (x + 60, by + 38), str(num), font(38, True), 'white')
            dr.text((x + 118, by + 28), s['name'], font=font(44, True), fill=INK)
            for j, ln in enumerate(wrap(dr, 'Passes on: ' + s['handsOver'], font(30), box_w - 60)[:2]):
                dr.text((x + 30, by + 112 + j * 38), ln, font=font(30), fill=MUTED)
            dr.text((x + 30, by + box_h - 52), 'You work on it in: ' + s['tab'], font=font(28, True), fill=col)
            # arrow to the next box
            if i < len(items) - 1 and c == 0:
                ax, ay = x + box_w + 14, by + box_h / 2
                dr.line((ax, ay, ax + col_gap - 28, ay), fill=col, width=8)
                dr.polygon([(ax + col_gap - 28, ay - 18), (ax + col_gap - 28, ay + 18), (ax + col_gap - 2, ay)], fill=col)
            elif i < len(items) - 1 and c == 1:
                ax = x + box_w / 2
                dr.line((ax, by + box_h + 4, ax, by + box_h + row_gap - 4), fill=col, width=0)
        y += ((len(items) + 1) // 2) * (box_h + row_gap) + 10
        # arrow down to the next phase
        if ph is not d['phases'][-1]:
            dr.polygon([(W // 2 - 28, y - 6), (W // 2 + 28, y - 6), (W // 2, y + 28)], fill=LINE)
            y += 20

    y += 40
    dr.rounded_rectangle((70, y, W - 70, y + 250), radius=36, fill='#EAF1FF', outline='#1D4ED8', width=4)
    dr.text((120, y + 28), 'How it helps you', font=font(42, True), fill=NAVY)
    tips = [
        'Open AI agents. The What to do next list puts urgent items first, then the earliest step in the chain.',
        'Press Run all now to run the agents in this order. Hand-off tasks then reach the next team, once each.',
        'A strip at the top of each touch-point page shows where its work came from and where it goes next.',
    ]
    for i, t in enumerate(tips):
        dr.text((120, y + 100 + i * 42), '•  ' + t, font=font(31), fill=INK)
    full = img.crop((0, 0, W, y + 290))
    full.save(path, optimize=True)
    # Two halves, cut between phases, so each fits a printed page at a readable size.
    full.crop((0, 0, W, split)).save(path.replace('.png', '-1.png'), optimize=True)
    full.crop((0, split, W, full.size[1])).save(path.replace('.png', '-2.png'), optimize=True)


mind_map(f'{OUT}/mind-map.png')
infographic(f'{OUT}/infographic.png')
print('drew', OUT)
