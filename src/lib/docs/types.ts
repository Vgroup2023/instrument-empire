// Fixed business-document templates: quotes, proposals, contracts and agreements. A template is a list of fields and a function
// that turns the answers into a document model; the model is then drawn as a page, plain text or a Word file. No database and
// no AI, so the wording is the same every time and a lawyer can review it once.

export type FieldType = 'text' | 'textarea' | 'date' | 'number' | 'select';

export interface DocField {
  key: string;
  label: string;
  type: FieldType;
  options?: string[];
  placeholder?: string;
  default?: string;
  help?: string;
  group?: string;
}

export interface LineItem {
  description: string;
  qty: number;
  unitPrice: number;
}

export interface Company {
  name: string;
  slogan: string;
  addressLines: string[];
  phone: string;
  email: string;
  website: string;
}

export type Values = Record<string, string>;
export type DocKind = 'quote' | 'proposal' | 'contract';
export type DocTab = 'rfqs' | 'estimates' | 'crm' | 'counsel';

export interface Party {
  label: string;
  name: string;
  lines: string[];
}

export interface DocSection {
  heading: string;
  /** Paragraphs. A paragraph starting with "- " is drawn as a bullet. */
  body: string[];
}

export interface DocModel {
  kind: DocKind;
  title: string;
  number: string;
  date: string;
  parties: Party[];
  intro: string[];
  /** Where the table of items sits: before the section with this index (0 = right after the introduction). */
  itemsAt: number;
  items: { rows: (LineItem & { amount: number })[]; subtotal: number; discount: number; tax: number; taxRate: number; total: number; currency: string } | null;
  sections: DocSection[];
  signatures: { party: string }[];
  footnote: string;
}

export interface TemplateDef {
  id: string;
  kind: DocKind;
  title: string;
  blurb: string;
  /** The tabs that offer this template. */
  tabs: DocTab[];
  fields: DocField[];
  /** Whether it has a table of items and prices. */
  hasItems: boolean;
  build: (v: Values, items: LineItem[], co: Company) => DocModel;
}

export const REVIEW_NOTE = 'This document was prepared from a standard template for review. It is not legal advice. Have a licensed attorney review it before it is signed.';
