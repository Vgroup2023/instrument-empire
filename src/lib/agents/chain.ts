// The order the agents work in, from the first message from a customer to the money arriving. Each agent hands its result to the
// next one, and every step names the page where a person does the part an agent cannot. Pure data and rules (no database), so the
// Agents page, the strip on every touch-point page and the tests all read the same chain.

export type ChainPhase = 'win' | 'quote' | 'order' | 'comply' | 'bill' | 'report';
export type ChainKind = 'crm' | 'quote' | 'desk' | 'trade';

export interface ChainStep {
  id: string;
  name: string;
  phase: ChainPhase;
  kind: ChainKind;
  /** What it picks up from the step before. */
  receives: string;
  /** What it does. */
  does: string;
  /** What it passes to the next step. */
  handsOver: string;
  /** The page where a person works on what this step needs. */
  tab: { label: string; href: string };
  /** The one thing to do when this step has items waiting. */
  userDoes: string;
  /** Pages that are touch points of this step; the workflow strip shows on them. */
  pages: string[];
}

export const PHASES: { id: ChainPhase; name: string; blurb: string }[] = [
  { id: 'win', name: 'Win the work', blurb: 'A customer reaches out and a deal is opened' },
  { id: 'quote', name: 'Quote it', blurb: 'The request is read, costed and approved' },
  { id: 'order', name: 'Take and ship the order', blurb: 'The order is checked, stocked and sent' },
  { id: 'comply', name: 'Stay compliant', blurb: 'Tariff, screening, filings and documents are checked' },
  { id: 'bill', name: 'Bill and collect', blurb: 'Invoices go out and money comes in' },
  { id: 'report', name: 'Report', blurb: 'Alerts and the daily and weekly picture' },
];

export const CHAIN: ChainStep[] = [
  { id: 'crm-inbox', name: 'Inbox agent', phase: 'win', kind: 'crm', receives: 'Every email, text, call and web form', does: 'Reads each message, matches the contact, tags the business and spots questions, meeting requests and complaints', handsOver: 'A task and a lead for the follow-up agent', tab: { label: 'CRM', href: '/dashboard/crm' }, userDoes: 'Answer the messages and meeting requests waiting', pages: ['/dashboard/crm'] },
  { id: 'crm-follow-up', name: 'Follow-up agent', phase: 'win', kind: 'crm', receives: 'Contacts and leads from the inbox agent', does: 'Finds people you have not spoken to for their follow-up period and writes a draft', handsOver: 'Approved drafts that move a lead towards a deal', tab: { label: 'CRM → Follow-ups', href: '/dashboard/crm' }, userDoes: 'Approve or edit the drafts waiting', pages: [] },
  { id: 'crm-pipeline', name: 'Pipeline agent', phase: 'win', kind: 'crm', receives: 'Open deals', does: 'Watches deals that went quiet or passed their close date and adds a check-in task', handsOver: 'A live pipeline; a request for quote goes on to quoting', tab: { label: 'CRM → Pipeline', href: '/dashboard/crm' }, userDoes: 'Move or close the deals gone quiet', pages: [] },
  { id: 'rfq-quoting', name: 'Quoting estimator', phase: 'quote', kind: 'quote', receives: 'A request for quote from a deal or the inbox', does: 'Reads the request and drawings, costs each part with your pricing rules and flags stale inputs', handsOver: 'A costed quote that waits for an estimator to approve', tab: { label: 'RFQs to quotes', href: '/dashboard/rfqs' }, userDoes: 'Review the flags and approve the quotes waiting', pages: ['/dashboard/rfqs', '/dashboard/quoting-rules', '/dashboard/estimates'] },
  { id: 'order-intake', name: 'Order Intake', phase: 'order', kind: 'desk', receives: 'An accepted quote or a customer order from any channel', does: 'Reads the order, checks it and confirms the clean ones', handsOver: 'A confirmed order for processing', tab: { label: 'Order desk', href: '/dashboard/orders' }, userDoes: 'Check the orders that need a look', pages: ['/dashboard/orders'] },
  { id: 'customer-service', name: 'Customer Service', phase: 'order', kind: 'desk', receives: 'Customer questions about orders', does: 'Answers from the order record and escalates the rest', handsOver: 'Answered customers, or an escalation for a person', tab: { label: 'Order desk → Messages', href: '/dashboard/orders' }, userDoes: 'Reply to the customer messages the agent could not answer', pages: [] },
  { id: 'order-processing', name: 'Order Processing', phase: 'order', kind: 'desk', receives: 'Confirmed orders', does: 'Checks credit and stock and reserves stock', handsOver: 'Orders ready to ship, or held with the reason', tab: { label: 'Order desk', href: '/dashboard/orders' }, userDoes: 'Clear the orders on hold (credit or stock)', pages: [] },
  { id: 'shipping-processing', name: 'Shipping Processing', phase: 'order', kind: 'desk', receives: 'Orders ready to ship', does: 'Picks the shipping method and ship-by date and watches late orders', handsOver: 'A shipment file for customs and compliance', tab: { label: 'Shipments', href: '/dashboard/shipments' }, userDoes: 'Ship the orders that are ready and record the tracking', pages: ['/dashboard/shipments', '/dashboard/operations'] },
  { id: 'hts-oracle', name: 'HTS Oracle', phase: 'comply', kind: 'trade', receives: 'The lines on each shipment file', does: 'Checks tariff codes and suggests starting points for lines without one', handsOver: 'Classified lines for screening and filing', tab: { label: 'AI agents', href: '/dashboard/agents' }, userDoes: 'Confirm or correct the tariff codes flagged', pages: [] },
  { id: 'export-shield', name: 'Export Shield', phase: 'comply', kind: 'trade', receives: 'Parties, destinations and classified lines', does: 'Screens parties and destinations and checks EEI timing', handsOver: 'A cleared or flagged file', tab: { label: 'AI agents', href: '/dashboard/agents' }, userDoes: 'Resolve the screening hits and export holds', pages: [] },
  { id: 'cbp-sentinel', name: 'CBP Sentinel', phase: 'comply', kind: 'trade', receives: 'Cleared files with arrival dates', does: 'Watches ISF and entry filing deadlines', handsOver: 'Filings on time, or an urgent flag', tab: { label: 'AI agents', href: '/dashboard/agents' }, userDoes: 'File the ISF and entry before the deadline', pages: [] },
  { id: 'docupilot', name: 'DocuPilot', phase: 'comply', kind: 'trade', receives: 'Documents uploaded to each file', does: 'Checks each file has its documents and that the values agree', handsOver: 'A complete document set', tab: { label: 'Shipments', href: '/dashboard/shipments' }, userDoes: 'Upload or fix the missing and mismatched documents', pages: [] },
  { id: 'risk-radar', name: 'Risk Radar', phase: 'comply', kind: 'trade', receives: 'Everything the other agents found', does: 'Scores each file by its open issues', handsOver: 'A ranked list of files by risk', tab: { label: 'AI agents', href: '/dashboard/agents' }, userDoes: 'Work the highest-risk files first', pages: [] },
  { id: 'billbot', name: 'BillBot', phase: 'bill', kind: 'trade', receives: 'Delivered files, invoices and bills', does: 'Flags overdue invoices, unbilled files, bills due and the CBP statement date', handsOver: 'Invoices to send and reminders to chase', tab: { label: 'Invoices', href: '/dashboard/invoices' }, userDoes: 'Invoice the delivered files and chase what is overdue', pages: ['/dashboard/invoices', '/dashboard/payments'] },
  { id: 'crm-alerts', name: 'Alert & Reporting agents', phase: 'report', kind: 'crm', receives: 'Won deals, overdue invoices and the whole day’s activity', does: 'Sends alerts by email, text and Teams, and writes the daily and weekly reports', handsOver: 'The picture you start the next day with', tab: { label: 'CRM → Reports', href: '/dashboard/crm' }, userDoes: 'Fix the alerts that could not be delivered', pages: [] },
];

export const chainStep = (id: string) => CHAIN.find((s) => s.id === id) ?? null;
export const chainIndex = (id: string) => CHAIN.findIndex((s) => s.id === id);

/** The steps a page is a touch point of, in chain order. */
export function stepsForPath(pathname: string): ChainStep[] {
  return CHAIN.filter((s) => s.pages.some((p) => pathname === p || pathname.startsWith(`${p}/`)));
}

/** The step before and after, so a page can say where its work came from and where it goes next. */
export function neighbours(id: string): { prev: ChainStep | null; next: ChainStep | null } {
  const i = chainIndex(id);
  return { prev: i > 0 ? CHAIN[i - 1] : null, next: i >= 0 && i < CHAIN.length - 1 ? CHAIN[i + 1] : null };
}

export interface StepCount {
  /** Items this step has left for a person. */
  waiting: number;
  /** Of those, how many are urgent (critical or high). */
  urgent: number;
}
export type ChainCounts = Record<string, StepCount>;

export interface Guidance {
  stepId: string;
  title: string;
  detail: string;
  href: string;
  urgent: boolean;
}

/** What to do next, in the order the work flows: urgent items first, then the earliest step with anything waiting. */
export function guidanceFrom(counts: ChainCounts, limit = 5): Guidance[] {
  const items: Guidance[] = [];
  for (const s of CHAIN) {
    const c = counts[s.id];
    if (!c || c.waiting <= 0) continue;
    const many = c.waiting === 1 ? '1 item' : `${c.waiting} items`;
    items.push({
      stepId: s.id,
      title: s.userDoes,
      detail: `${s.name}: ${many} waiting${c.urgent ? `, ${c.urgent} urgent` : ''}. When done it passes on: ${s.handsOver.charAt(0).toLowerCase()}${s.handsOver.slice(1)}.`,
      href: s.tab.href,
      urgent: c.urgent > 0,
    });
  }
  const rank = (g: Guidance) => (g.urgent ? 0 : 1);
  return items.map((g, i) => ({ g, i })).sort((a, b) => rank(a.g) - rank(b.g) || a.i - b.i).slice(0, limit).map((x) => x.g);
}
