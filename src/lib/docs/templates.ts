import { longDate, totalsOf } from './render';
import { REVIEW_NOTE, type Company, type DocField, type DocModel, type DocSection, type LineItem, type Party, type TemplateDef, type Values } from './types';

const v = (vals: Values, k: string, fallback = '') => (vals[k] ?? '').trim() || fallback;
const lines = (s: string) => s.split(/\r?\n/).map((x) => x.trim()).filter(Boolean);
const bullets = (s: string) => lines(s).map((x) => (x.startsWith('- ') ? x : `- ${x}`));
const blank = (s: string, label: string) => s || `[${label}]`;
const addr = (s: string) => lines(s);
const today = () => new Date().toISOString().slice(0, 10);
const plusDays = (n: number) => new Date(Date.now() + n * 86_400_000).toISOString().slice(0, 10);
const section = (heading: string, ...body: string[]): DocSection => ({ heading, body: body.filter(Boolean) });
const optional = (heading: string, text: string): DocSection[] => (text ? [section(heading, ...lines(text))] : []);

const PAYMENT_TERMS = ['Net 15', 'Net 30', 'Net 45', 'Net 60', 'Due on receipt', '50% deposit, balance on delivery', '100% in advance'];
const STATES = ['', 'Alabama', 'Alaska', 'Arizona', 'Arkansas', 'California', 'Colorado', 'Connecticut', 'Delaware', 'Florida', 'Georgia', 'Hawaii', 'Idaho', 'Illinois', 'Indiana', 'Iowa', 'Kansas', 'Kentucky', 'Louisiana', 'Maine', 'Maryland', 'Massachusetts', 'Michigan', 'Minnesota', 'Mississippi', 'Missouri', 'Montana', 'Nebraska', 'Nevada', 'New Hampshire', 'New Jersey', 'New Mexico', 'New York', 'North Carolina', 'North Dakota', 'Ohio', 'Oklahoma', 'Oregon', 'Pennsylvania', 'Rhode Island', 'South Carolina', 'South Dakota', 'Tennessee', 'Texas', 'Utah', 'Vermont', 'Virginia', 'Washington', 'West Virginia', 'Wisconsin', 'Wyoming'];

const f = (key: string, label: string, type: DocField['type'], extra: Partial<DocField> = {}): DocField => ({ key, label, type, ...extra });
const CURRENCY = f('currency', 'Currency', 'select', { options: ['USD', 'CAD', 'EUR', 'GBP'], default: 'USD', group: 'Pricing' });
const TAX = f('taxRate', 'Tax rate (%)', 'number', { default: '0', group: 'Pricing', help: 'Leave 0 if tax is not charged on this document.' });
const DISCOUNT = f('discount', 'Discount (amount)', 'number', { default: '0', group: 'Pricing' });

function ourParty(co: Company, label: string): Party {
  return { label, name: co.name, lines: [...co.addressLines, co.email, co.phone] };
}

function base(kind: DocModel['kind'], title: string, vals: Values, parties: Party[], intro: string[], sections: DocSection[], items: LineItem[] | null, signatures: string[], co: Company): DocModel {
  void co;
  const currency = v(vals, 'currency', 'USD');
  return {
    kind,
    title,
    number: v(vals, 'number'),
    date: v(vals, 'date', today()),
    parties,
    intro,
    items: items ? totalsOf(items, Number(v(vals, 'taxRate', '0')) || 0, Number(v(vals, 'discount', '0')) || 0, currency) : null,
    sections,
    itemsAt: 0,
    signatures: signatures.map((party) => ({ party })),
    footnote: kind === 'contract' ? REVIEW_NOTE : `${co.name}${co.website ? ` · ${co.website}` : ''}`,
  };
}

// ------------------------------------------------------------------------------------------------ Quote
const QUOTE: TemplateDef = {
  id: 'quote',
  kind: 'quote',
  title: 'Quote',
  blurb: 'A priced offer with terms the customer can accept by signing.',
  tabs: ['rfqs', 'estimates', 'crm'],
  hasItems: true,
  fields: [
    f('number', 'Quote number', 'text', { group: 'Document' }),
    f('date', 'Date', 'date', { default: today(), group: 'Document' }),
    f('validUntil', 'Valid until', 'date', { default: plusDays(30), group: 'Document' }),
    f('customerName', 'Customer', 'text', { group: 'Customer' }),
    f('customerContact', 'Attention (contact name)', 'text', { group: 'Customer' }),
    f('customerEmail', 'Customer email', 'text', { group: 'Customer' }),
    f('customerAddress', 'Customer address', 'textarea', { group: 'Customer', help: 'One line per row.' }),
    f('reference', 'Your reference (RFQ or PO number)', 'text', { group: 'Customer' }),
    CURRENCY,
    TAX,
    DISCOUNT,
    f('paymentTerms', 'Payment terms', 'select', { options: PAYMENT_TERMS, default: 'Net 30', group: 'Terms' }),
    f('leadTime', 'Lead time', 'text', { placeholder: 'For example 3 to 4 weeks from approved drawings', group: 'Terms' }),
    f('deliveryTerms', 'Delivery terms', 'text', { placeholder: 'For example FOB our dock, freight collect', group: 'Terms' }),
    f('notes', 'Notes to the customer', 'textarea', { group: 'Terms' }),
  ],
  build(vals, items, co) {
    const valid = v(vals, 'validUntil') ? longDate(v(vals, 'validUntil')) : '';
    const sections: DocSection[] = [
      section('Terms of this quote',
        `Prices are in ${v(vals, 'currency', 'USD')} and are valid${valid ? ` until ${valid}` : ' for 30 days from the date above'}. After that date the price, the lead time or both may change.`,
        `Payment terms: ${v(vals, 'paymentTerms', 'Net 30')}. Overdue amounts may carry a late charge of 1.5% per month, or the highest rate the law allows if lower.`,
        v(vals, 'leadTime') ? `Lead time: ${v(vals, 'leadTime')}.` : '',
        v(vals, 'deliveryTerms') ? `Delivery terms: ${v(vals, 'deliveryTerms')}.` : 'Delivery terms are as agreed in writing when the order is placed.',
        'Taxes, duties and freight are not included unless they appear as a line above.'),
      section('Scope and changes', 'This quote covers only the items listed above, to the specifications the customer gave us. A change to a quantity, drawing, material or specification may change the price and the lead time, and will be confirmed in writing before work starts.'),
      section('Warranty', 'Goods are warranted to match the agreed specification at delivery. A claim must be made in writing within 30 days of delivery. The remedy is repair, replacement or credit, at our choice. No other warranty, express or implied, applies.'),
      ...optional('Notes', v(vals, 'notes')),
      section('Acceptance', 'To accept this quote, sign below and return it, or send a purchase order that refers to this quote number. Acceptance confirms the prices, the quantities and the terms above.'),
    ];
    return base('quote', 'Quote', vals,
      [ourParty(co, 'From'), { label: 'Prepared for', name: blank(v(vals, 'customerName'), 'Customer'), lines: [v(vals, 'customerContact') && `Attn: ${v(vals, 'customerContact')}`, ...addr(v(vals, 'customerAddress')), v(vals, 'customerEmail'), v(vals, 'reference') && `Your reference: ${v(vals, 'reference')}`].filter(Boolean) }],
      [], sections, items, [`Accepted for ${blank(v(vals, 'customerName'), 'Customer')}`, `For ${co.name}`], co);
  },
};

// ------------------------------------------------------------------------------------------------ Proposal
const PROPOSAL: TemplateDef = {
  id: 'proposal',
  kind: 'proposal',
  title: 'Proposal',
  blurb: 'A business proposal: the problem, what you will do, when, and the investment.',
  tabs: ['crm', 'estimates', 'rfqs'],
  hasItems: true,
  fields: [
    f('number', 'Proposal number', 'text', { group: 'Document' }),
    f('date', 'Date', 'date', { default: today(), group: 'Document' }),
    f('validUntil', 'Valid until', 'date', { default: plusDays(30), group: 'Document' }),
    f('projectTitle', 'Proposal title', 'text', { group: 'Document' }),
    f('customerName', 'Customer', 'text', { group: 'Customer' }),
    f('customerContact', 'Attention (contact name)', 'text', { group: 'Customer' }),
    f('customerEmail', 'Customer email', 'text', { group: 'Customer' }),
    f('summary', 'Summary', 'textarea', { group: 'Content', help: 'Two or three sentences: what the customer needs and what you propose.' }),
    f('objectives', 'Goals (one per line)', 'textarea', { group: 'Content' }),
    f('scope', 'What we will do (one per line)', 'textarea', { group: 'Content' }),
    f('deliverables', 'What you receive (one per line)', 'textarea', { group: 'Content' }),
    f('timeline', 'Timeline (one milestone per line)', 'textarea', { group: 'Content' }),
    f('assumptions', 'Assumptions (one per line)', 'textarea', { group: 'Content' }),
    f('nextSteps', 'Next steps (one per line)', 'textarea', { group: 'Content', default: 'Review this proposal\nSign and return the acceptance below\nWe confirm the start date' }),
    CURRENCY,
    TAX,
    DISCOUNT,
    f('paymentTerms', 'Payment terms', 'select', { options: PAYMENT_TERMS, default: '50% deposit, balance on delivery', group: 'Terms' }),
  ],
  build(vals, items, co) {
    const valid = v(vals, 'validUntil') ? longDate(v(vals, 'validUntil')) : '';
    const sections: DocSection[] = [
      ...optional('Summary', v(vals, 'summary')),
      ...(v(vals, 'objectives') ? [section('Goals', ...bullets(v(vals, 'objectives')))] : []),
      ...(v(vals, 'scope') ? [section('What we will do', ...bullets(v(vals, 'scope')))] : []),
      ...(v(vals, 'deliverables') ? [section('What you receive', ...bullets(v(vals, 'deliverables')))] : []),
      ...(v(vals, 'timeline') ? [section('Timeline', ...bullets(v(vals, 'timeline')))] : []),
      section('Investment', `The investment for the work above is shown in the table. Prices are in ${v(vals, 'currency', 'USD')}. Payment terms: ${v(vals, 'paymentTerms', '50% deposit, balance on delivery')}.${valid ? ` This proposal is valid until ${valid}.` : ''}`),
      ...(v(vals, 'assumptions') ? [section('Assumptions', ...bullets(v(vals, 'assumptions')))] : []),
      ...(v(vals, 'nextSteps') ? [section('Next steps', ...bullets(v(vals, 'nextSteps')))] : []),
      section('Acceptance', 'Signing below accepts this proposal and authorises us to begin. A formal agreement, if needed, will follow and will take precedence over this document where they differ.'),
    ];
    const model = base('proposal', v(vals, 'projectTitle') || 'Proposal', vals,
      [ourParty(co, 'Prepared by'), { label: 'Prepared for', name: blank(v(vals, 'customerName'), 'Customer'), lines: [v(vals, 'customerContact') && `Attn: ${v(vals, 'customerContact')}`, v(vals, 'customerEmail')].filter(Boolean) }],
      [], sections, items, [`Accepted for ${blank(v(vals, 'customerName'), 'Customer')}`, `For ${co.name}`], co);
    // The table of prices follows the investment text.
    model.itemsAt = sections.findIndex((x) => x.heading === 'Investment') + 1;
    return model;
  },
};

// ------------------------------------------------------------------------------------------------ Contracts
const SIGNERS = (a: string, b: string) => [a, b];

const SUPPLY: TemplateDef = {
  id: 'supply',
  kind: 'contract',
  title: 'Supply agreement (goods)',
  blurb: 'Standard terms for a seller supplying goods to a buyer: price, delivery, inspection, warranty and liability.',
  tabs: ['counsel'],
  hasItems: true,
  fields: [
    f('number', 'Agreement number', 'text', { group: 'Document' }),
    f('date', 'Effective date', 'date', { default: today(), group: 'Document' }),
    f('sellerName', 'Seller (legal name)', 'text', { group: 'Parties' }),
    f('sellerAddress', 'Seller address', 'textarea', { group: 'Parties' }),
    f('buyerName', 'Buyer (legal name)', 'text', { group: 'Parties' }),
    f('buyerAddress', 'Buyer address', 'textarea', { group: 'Parties' }),
    f('goods', 'Description of the goods', 'textarea', { group: 'Deal' }),
    f('deliveryTerms', 'Delivery terms', 'text', { placeholder: 'For example FCA Houston, Incoterms 2020', group: 'Deal' }),
    f('paymentTerms', 'Payment terms', 'select', { options: PAYMENT_TERMS, default: 'Net 30', group: 'Deal' }),
    f('inspectionDays', 'Days to inspect and reject', 'number', { default: '10', group: 'Deal' }),
    f('warrantyMonths', 'Warranty (months)', 'number', { default: '12', group: 'Deal' }),
    f('termMonths', 'Term (months)', 'number', { default: '12', group: 'Deal' }),
    f('noticeDays', 'Notice to end early (days)', 'number', { default: '30', group: 'Deal' }),
    f('state', 'Governing law (state)', 'select', { options: STATES, group: 'Law' }),
    CURRENCY, TAX, DISCOUNT,
  ],
  build(vals, items, co) {
    const seller = blank(v(vals, 'sellerName'), 'Seller');
    const buyer = blank(v(vals, 'buyerName'), 'Buyer');
    const st = blank(v(vals, 'state'), 'State');
    const sections: DocSection[] = [
      section('Definitions and goods', `"Seller" is ${seller} and "Buyer" is ${buyer}. The "Goods" are ${blank(v(vals, 'goods'), 'description of the goods')}, as priced in Schedule A (the table above). Each order Buyer places for Goods under this agreement is governed by it.`),
      section('Orders and price', 'Buyer orders Goods by written purchase order. An order is binding when Seller accepts it in writing or ships. Prices are those in Schedule A. Prices exclude taxes, duties and freight unless stated.'),
      section('Delivery, title and risk', `Delivery terms: ${blank(v(vals, 'deliveryTerms'), 'delivery terms')}. Delivery dates are estimates unless Seller agrees otherwise in writing. Risk of loss passes to Buyer on delivery under those terms. Title passes to Buyer when Seller receives full payment.`),
      section('Payment', `Payment terms: ${v(vals, 'paymentTerms', 'Net 30')}. Late amounts bear interest at 1.5% per month or the highest lawful rate if lower. Buyer may not withhold payment of undisputed amounts. Seller may suspend delivery while any undisputed amount is overdue.`),
      section('Inspection and acceptance', `Buyer shall inspect Goods within ${v(vals, 'inspectionDays', '10')} days after delivery and give written notice of any non-conformity, with reasons. Goods not rejected in that time are accepted. Rejected Goods that do not conform to the specification shall be repaired, replaced or credited at Seller's choice.`),
      section('Warranty', `Seller warrants that the Goods will conform to the agreed specification and be free from defects in materials and workmanship for ${v(vals, 'warrantyMonths', '12')} months after delivery. This is Buyer's exclusive remedy for defects. EXCEPT AS STATED, SELLER DISCLAIMS ALL OTHER WARRANTIES, INCLUDING IMPLIED WARRANTIES OF MERCHANTABILITY AND FITNESS FOR A PARTICULAR PURPOSE.`),
      section('Limitation of liability', 'Neither party is liable to the other for indirect, incidental, special, consequential or punitive damages, or for lost profits, however caused. Seller\'s total liability under this agreement shall not exceed the amount Buyer paid for the Goods giving rise to the claim. These limits do not apply to a party\'s fraud, wilful misconduct or any liability that the law does not allow to be limited.'),
      section('Compliance', 'Each party shall comply with the laws that apply to it, including export-control, sanctions and anti-corruption laws. Buyer shall not resell or re-export Goods in breach of those laws, and shall give Seller the information it reasonably needs to meet its own compliance duties.'),
      section('Confidentiality', 'Each party shall keep the other\'s non-public business, technical and pricing information confidential, use it only to perform this agreement, and return or destroy it on request, except where the law requires disclosure.'),
      section('Term and termination', `This agreement runs for ${v(vals, 'termMonths', '12')} months from the effective date. Either party may end it on ${v(vals, 'noticeDays', '30')} days' written notice, or immediately if the other party materially breaches and does not cure within 15 days of written notice, or becomes insolvent. Orders already accepted continue on these terms. Sections that by their nature should survive do so.`),
      section('Force majeure', 'Neither party is in breach for delay caused by events beyond its reasonable control, including natural disaster, war, strike, government action, or failure of public utilities or transport. The affected party shall tell the other promptly and resume as soon as it can.'),
      section('General', `This agreement is governed by the laws of the State of ${st}, without regard to its conflict-of-laws rules. The courts in that State have exclusive jurisdiction. This is the entire agreement on its subject, replaces earlier discussions, and may be changed only in writing signed by both parties. Neither party may assign it without the other's written consent, except to a successor to its business. If a provision is unenforceable, the rest remains in force. It may be signed in counterparts, including electronically.`),
    ];
    return base('contract', 'Supply Agreement', vals,
      [{ label: 'Seller', name: seller, lines: addr(v(vals, 'sellerAddress')) }, { label: 'Buyer', name: buyer, lines: addr(v(vals, 'buyerAddress')) }],
      [`This Supply Agreement is made on the effective date above between the parties below.`], sections, items, SIGNERS(`Seller: ${seller}`, `Buyer: ${buyer}`), co);
  },
};

const SERVICES: TemplateDef = {
  id: 'services',
  kind: 'contract',
  title: 'Services agreement',
  blurb: 'Standard terms for a provider doing services for a client: scope, fees, ownership, confidentiality and liability.',
  tabs: ['counsel'],
  hasItems: true,
  fields: [
    f('number', 'Agreement number', 'text', { group: 'Document' }),
    f('date', 'Effective date', 'date', { default: today(), group: 'Document' }),
    f('providerName', 'Provider (legal name)', 'text', { group: 'Parties' }),
    f('providerAddress', 'Provider address', 'textarea', { group: 'Parties' }),
    f('clientName', 'Client (legal name)', 'text', { group: 'Parties' }),
    f('clientAddress', 'Client address', 'textarea', { group: 'Parties' }),
    f('services', 'Description of the services', 'textarea', { group: 'Deal' }),
    f('feeNotes', 'Fee basis', 'text', { placeholder: 'For example fixed fee per milestone, or hourly at the rates below', group: 'Deal' }),
    f('paymentTerms', 'Payment terms', 'select', { options: PAYMENT_TERMS, default: 'Net 30', group: 'Deal' }),
    f('ownership', 'Who owns the deliverables', 'select', { options: ['Client owns the deliverables once paid in full', 'Provider keeps ownership and licenses the deliverables to Client'], default: 'Client owns the deliverables once paid in full', group: 'Deal' }),
    f('termMonths', 'Term (months)', 'number', { default: '12', group: 'Deal' }),
    f('noticeDays', 'Notice to end early (days)', 'number', { default: '30', group: 'Deal' }),
    f('state', 'Governing law (state)', 'select', { options: STATES, group: 'Law' }),
    CURRENCY, TAX, DISCOUNT,
  ],
  build(vals, items, co) {
    const provider = blank(v(vals, 'providerName'), 'Provider');
    const client = blank(v(vals, 'clientName'), 'Client');
    const owns = v(vals, 'ownership', 'Client owns the deliverables once paid in full').startsWith('Client');
    const sections: DocSection[] = [
      section('Services', `${provider} ("Provider") shall perform for ${client} ("Client") the following services: ${blank(v(vals, 'services'), 'description of the services')}. Further work is added by a written statement of work signed by both parties.`),
      section('Fees and payment', `Client shall pay the fees in the table above${v(vals, 'feeNotes') ? ` (${v(vals, 'feeNotes')})` : ''}. Payment terms: ${v(vals, 'paymentTerms', 'Net 30')}. Late amounts bear interest at 1.5% per month or the highest lawful rate if lower. Client shall reimburse reasonable expenses it approved in advance in writing.`),
      section('Client responsibilities', 'Client shall give Provider the information, access and decisions it reasonably needs, on time. Delays caused by Client move the dates and may change the fees.'),
      section('Independent contractor', 'Provider is an independent contractor. Nothing here makes either party the employee, partner or agent of the other. Provider controls how the services are performed and is responsible for its own taxes, insurance and personnel.'),
      section('Ownership', owns
        ? 'On receipt of full payment, Provider assigns to Client its rights in the deliverables created specifically for Client. Provider keeps its pre-existing materials, tools and know-how and grants Client a non-exclusive, perpetual licence to use them as part of the deliverables.'
        : 'Provider keeps ownership of the deliverables and grants Client a non-exclusive, non-transferable licence to use them for its own business for as long as Client pays the fees. Client owns its own data and materials.'),
      section('Confidentiality', 'Each party shall keep the other\'s non-public information confidential, use it only to perform this agreement, and return or destroy it on request. This does not cover information that is public, already known, independently developed, or lawfully received from a third party, or that the law requires to be disclosed.'),
      section('Warranty', 'Provider shall perform the services in a professional and workmanlike manner. If Client reports a failure to do so within 30 days of the service, Provider shall re-perform it. EXCEPT AS STATED, PROVIDER DISCLAIMS ALL OTHER WARRANTIES, EXPRESS OR IMPLIED.'),
      section('Limitation of liability', 'Neither party is liable for indirect, incidental, special, consequential or punitive damages, or lost profits. Provider\'s total liability shall not exceed the fees Client paid in the 12 months before the claim. These limits do not apply to fraud, wilful misconduct, breach of confidentiality, or liability the law does not allow to be limited.'),
      section('Indemnity', 'Each party shall defend and compensate the other against third-party claims caused by its own gross negligence, wilful misconduct or breach of law, provided the other gives prompt notice and reasonable help.'),
      section('Term and termination', `This agreement runs for ${v(vals, 'termMonths', '12')} months from the effective date. Either party may end it on ${v(vals, 'noticeDays', '30')} days' written notice, or immediately if the other materially breaches and does not cure within 15 days of notice. Client shall pay for services performed up to the end date.`),
      section('General', `This agreement is governed by the laws of the State of ${blank(v(vals, 'state'), 'State')}, without regard to its conflict-of-laws rules, and the courts in that State have exclusive jurisdiction. It is the entire agreement on its subject and may be changed only in writing signed by both parties. Neither party may assign it without the other's written consent. If a provision is unenforceable, the rest remains in force. It may be signed in counterparts, including electronically.`),
    ];
    return base('contract', 'Services Agreement', vals,
      [{ label: 'Provider', name: provider, lines: addr(v(vals, 'providerAddress')) }, { label: 'Client', name: client, lines: addr(v(vals, 'clientAddress')) }],
      ['This Services Agreement is made on the effective date above between the parties below.'], sections, items, SIGNERS(`Provider: ${provider}`, `Client: ${client}`), co);
  },
};

const NDA: TemplateDef = {
  id: 'nda',
  kind: 'contract',
  title: 'Mutual non-disclosure agreement',
  blurb: 'Both parties protect what they share while they talk about doing business.',
  tabs: ['counsel'],
  hasItems: false,
  fields: [
    f('number', 'Agreement number', 'text', { group: 'Document' }),
    f('date', 'Effective date', 'date', { default: today(), group: 'Document' }),
    f('partyAName', 'First party (legal name)', 'text', { group: 'Parties' }),
    f('partyAAddress', 'First party address', 'textarea', { group: 'Parties' }),
    f('partyBName', 'Second party (legal name)', 'text', { group: 'Parties' }),
    f('partyBAddress', 'Second party address', 'textarea', { group: 'Parties' }),
    f('purpose', 'Purpose of sharing information', 'textarea', { group: 'Deal', placeholder: 'For example evaluating a possible supply relationship' }),
    f('termYears', 'Period for sharing (years)', 'number', { default: '2', group: 'Deal' }),
    f('survivalYears', 'Duty of confidence lasts after that (years)', 'number', { default: '3', group: 'Deal' }),
    f('state', 'Governing law (state)', 'select', { options: STATES, group: 'Law' }),
  ],
  build(vals, items, co) {
    void items;
    const a = blank(v(vals, 'partyAName'), 'First party');
    const b = blank(v(vals, 'partyBName'), 'Second party');
    const sections: DocSection[] = [
      section('Purpose', `The parties wish to share confidential information for this purpose: ${blank(v(vals, 'purpose'), 'purpose')} (the "Purpose"). Each may be a discloser and a recipient.`),
      section('Confidential information', '"Confidential Information" is non-public information a party discloses in any form that is marked confidential or that a reasonable person would understand to be confidential, including business plans, prices, customers, designs, software, and the existence and terms of any discussions.'),
      section('What is not covered', 'Confidential Information does not include information that is or becomes public through no fault of the recipient, was known to the recipient before disclosure, is received lawfully from a third party without a duty of confidence, or is independently developed without use of the Confidential Information.'),
      section('Duties of the recipient', 'The recipient shall use Confidential Information only for the Purpose, protect it with at least reasonable care, and share it only with its employees and advisers who need it and are bound by duties at least as protective as these. It shall not reverse engineer samples or materials.'),
      section('Required disclosure', 'If the law or a court requires disclosure, the recipient shall, where allowed, tell the discloser first and disclose only what is required.'),
      section('Return', 'On request, the recipient shall return or destroy Confidential Information and confirm that it has done so, except for copies it must keep by law or in routine backups, which stay protected under this agreement.'),
      section('Term', `Information may be shared under this agreement for ${v(vals, 'termYears', '2')} years from the effective date. The duty to protect Confidential Information continues for ${v(vals, 'survivalYears', '3')} years after that period ends, and for trade secrets for as long as they remain trade secrets.`),
      section('No licence or obligation', 'All Confidential Information stays the property of the discloser. Nothing here grants a licence, or obliges either party to share information or to enter into any other agreement. Information is provided as is, without warranty.'),
      section('Remedies', 'Unauthorised use or disclosure may cause harm that money cannot repair, so the discloser may seek an injunction in addition to other remedies, without having to post a bond where the law allows.'),
      section('Whistleblower notice', 'Under the Defend Trade Secrets Act, an individual is not liable under any federal or state trade secret law for disclosing a trade secret in confidence to a government official or an attorney solely to report or investigate a suspected violation of law, or in a sealed court filing.'),
      section('General', `This agreement is governed by the laws of the State of ${blank(v(vals, 'state'), 'State')}, without regard to its conflict-of-laws rules, and the courts in that State have exclusive jurisdiction. It is the entire agreement on its subject and may be changed only in writing signed by both parties. Neither party may assign it without the other's written consent. If a provision is unenforceable, the rest remains in force. It may be signed in counterparts, including electronically.`),
    ];
    return base('contract', 'Mutual Non-Disclosure Agreement', vals,
      [{ label: 'First party', name: a, lines: addr(v(vals, 'partyAAddress')) }, { label: 'Second party', name: b, lines: addr(v(vals, 'partyBAddress')) }],
      ['This Mutual Non-Disclosure Agreement is made on the effective date above between the parties below.'], sections, null, SIGNERS(a, b), co);
  },
};

export const DOC_TEMPLATES: TemplateDef[] = [QUOTE, PROPOSAL, SUPPLY, SERVICES, NDA];
export const docTemplate = (id: string) => DOC_TEMPLATES.find((t) => t.id === id) ?? null;
export const templatesForTab = (tab: TemplateDef['tabs'][number]) => DOC_TEMPLATES.filter((t) => t.tabs.includes(tab));

/** The starting answers for a template: its defaults, then whatever the record it was opened from knows. */
export function initialValues(t: TemplateDef, known: Values = {}): Values {
  const out: Values = {};
  for (const fd of t.fields) out[fd.key] = known[fd.key] ?? fd.default ?? '';
  return out;
}
