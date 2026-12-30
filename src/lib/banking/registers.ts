import { asc, eq } from 'drizzle-orm';
import { getDb } from '@/db/client';
import { insurancePolicies, loans } from '@/db/schema';
import { recordAuditLog } from '@/lib/accounting/auditLog';
import { FREQUENCIES, LOAN_KINDS, POLICY_KINDS, daysUntil, type Frequency, type LoanKind, type PolicyKind } from './registerShared';
import { NotFoundError, ValidationError, asRecord, oneOf, optIsoDate, optMoney, optText, round2, text, uuid } from '@/lib/validation';

// Two registers the company keeps by hand: the insurance policies it holds and the loans it owes. They are records to keep
// and be reminded of; they do not buy insurance, lend money or touch the books.

const MONEY_MAX = 999_999_999_999.99;
const money = (v: unknown, field: string) => optMoney(v, field, { min: 0, allowZero: true, max: MONEY_MAX });
const fixed = (n: number | undefined) => (n === undefined ? null : round2(n).toFixed(2));
const num = (v: string | null) => (v === null ? null : Number(v));
const iso = (d: string | null) => d;

// ---------------------------------------------------------------------------
// Insurance
// ---------------------------------------------------------------------------

export interface PolicyView {
  id: string;
  carrier: string;
  policyNumber: string | null;
  kind: PolicyKind;
  coverageAmount: number | null;
  premium: number | null;
  premiumFrequency: Frequency;
  startDate: string | null;
  renewalDate: string | null;
  status: 'active' | 'cancelled';
  contact: string | null;
  notes: string | null;
  daysToRenewal: number | null;
}

function policyView(r: typeof insurancePolicies.$inferSelect): PolicyView {
  return {
    id: r.id,
    carrier: r.carrier,
    policyNumber: r.policyNumber,
    kind: (POLICY_KINDS as readonly string[]).includes(r.kind) ? (r.kind as PolicyKind) : 'other',
    coverageAmount: num(r.coverageAmount),
    premium: num(r.premium),
    premiumFrequency: (FREQUENCIES as readonly string[]).includes(r.premiumFrequency) ? (r.premiumFrequency as Frequency) : 'annual',
    startDate: iso(r.startDate),
    renewalDate: iso(r.renewalDate),
    status: r.status === 'cancelled' ? 'cancelled' : 'active',
    contact: r.contact,
    notes: r.notes,
    daysToRenewal: r.status === 'cancelled' ? null : daysUntil(r.renewalDate),
  };
}

export async function listPolicies(): Promise<PolicyView[]> {
  const rows = await getDb().select().from(insurancePolicies).orderBy(asc(insurancePolicies.status), asc(insurancePolicies.renewalDate), asc(insurancePolicies.carrier)).limit(500);
  return rows.map(policyView);
}

function policyFields(b: Record<string, unknown>) {
  const startDate = optIsoDate(b.startDate, 'Start date');
  const renewalDate = optIsoDate(b.renewalDate, 'Renewal date');
  if (startDate && renewalDate && renewalDate < startDate) throw new ValidationError('The renewal date is before the start date.');
  return {
    carrier: text(b.carrier, 'Insurance company', { max: 120 }),
    policyNumber: optText(b.policyNumber, 'Policy number', 80) ?? null,
    kind: oneOf(b.kind ?? 'general_liability', 'Type of cover', POLICY_KINDS),
    coverageAmount: fixed(money(b.coverageAmount, 'Coverage amount')),
    premium: fixed(money(b.premium, 'Premium')),
    premiumFrequency: oneOf(b.premiumFrequency ?? 'annual', 'How often the premium is paid', FREQUENCIES),
    startDate: startDate ?? null,
    renewalDate: renewalDate ?? null,
    status: oneOf(b.status ?? 'active', 'Status', ['active', 'cancelled'] as const),
    contact: optText(b.contact, 'Contact', 200) ?? null,
    notes: optText(b.notes, 'Notes', 2000) ?? null,
  };
}

export async function createPolicy(raw: unknown): Promise<PolicyView> {
  const v = policyFields(asRecord(raw));
  const [row] = await getDb().insert(insurancePolicies).values(v).returning();
  await recordAuditLog({ entityType: 'insurance_policy', entityId: row!.id, action: 'create', after: policyView(row!) });
  return policyView(row!);
}

export async function updatePolicy(idRaw: unknown, raw: unknown): Promise<PolicyView> {
  const id = uuid(idRaw, 'Policy');
  const db = getDb();
  const [before] = await db.select().from(insurancePolicies).where(eq(insurancePolicies.id, id));
  if (!before) throw new NotFoundError('Policy not found.');
  const v = policyFields({ ...policyView(before), ...asRecord(raw) });
  const [row] = await db.update(insurancePolicies).set({ ...v, updatedAt: new Date() }).where(eq(insurancePolicies.id, id)).returning();
  await recordAuditLog({ entityType: 'insurance_policy', entityId: id, action: 'update', before: policyView(before), after: policyView(row!) });
  return policyView(row!);
}

export async function deletePolicy(idRaw: unknown): Promise<void> {
  const id = uuid(idRaw, 'Policy');
  const db = getDb();
  const [before] = await db.select().from(insurancePolicies).where(eq(insurancePolicies.id, id));
  if (!before) throw new NotFoundError('Policy not found.');
  await db.delete(insurancePolicies).where(eq(insurancePolicies.id, id));
  await recordAuditLog({ entityType: 'insurance_policy', entityId: id, action: 'delete', before: policyView(before) });
}

// ---------------------------------------------------------------------------
// Lending
// ---------------------------------------------------------------------------

export interface LoanView {
  id: string;
  lender: string;
  name: string;
  kind: LoanKind;
  originalAmount: number | null;
  balance: number;
  interestRate: number | null;
  paymentAmount: number | null;
  paymentFrequency: Frequency;
  nextPaymentDate: string | null;
  maturityDate: string | null;
  status: 'active' | 'paid_off';
  notes: string | null;
  daysToPayment: number | null;
}

function loanView(r: typeof loans.$inferSelect): LoanView {
  return {
    id: r.id,
    lender: r.lender,
    name: r.name,
    kind: (LOAN_KINDS as readonly string[]).includes(r.kind) ? (r.kind as LoanKind) : 'other',
    originalAmount: num(r.originalAmount),
    balance: Number(r.balance),
    interestRate: num(r.interestRate),
    paymentAmount: num(r.paymentAmount),
    paymentFrequency: (FREQUENCIES as readonly string[]).includes(r.paymentFrequency) ? (r.paymentFrequency as Frequency) : 'monthly',
    nextPaymentDate: iso(r.nextPaymentDate),
    maturityDate: iso(r.maturityDate),
    status: r.status === 'paid_off' ? 'paid_off' : 'active',
    notes: r.notes,
    daysToPayment: r.status === 'paid_off' ? null : daysUntil(r.nextPaymentDate),
  };
}

export async function listLoans(): Promise<LoanView[]> {
  const rows = await getDb().select().from(loans).orderBy(asc(loans.status), asc(loans.nextPaymentDate), asc(loans.lender)).limit(500);
  return rows.map(loanView);
}

function loanFields(b: Record<string, unknown>) {
  const rate = optMoney(b.interestRate, 'Interest rate', { min: 0, max: 100, decimals: 3, allowZero: true });
  const balance = money(b.balance, 'Balance') ?? 0;
  const status = oneOf(b.status ?? 'active', 'Status', ['active', 'paid_off'] as const);
  const next = optIsoDate(b.nextPaymentDate, 'Next payment date');
  const maturity = optIsoDate(b.maturityDate, 'Maturity date');
  if (next && maturity && next > maturity) throw new ValidationError('The next payment date is after the loan matures.');
  return {
    lender: text(b.lender, 'Lender', { max: 120 }),
    name: text(b.name, 'Loan name', { max: 120 }),
    kind: oneOf(b.kind ?? 'term', 'Type of loan', LOAN_KINDS),
    originalAmount: fixed(money(b.originalAmount, 'Original amount')),
    balance: round2(status === 'paid_off' ? 0 : balance).toFixed(2),
    interestRate: rate === undefined ? null : rate.toFixed(3),
    paymentAmount: fixed(money(b.paymentAmount, 'Payment amount')),
    paymentFrequency: oneOf(b.paymentFrequency ?? 'monthly', 'How often payments are due', FREQUENCIES),
    nextPaymentDate: status === 'paid_off' ? null : (next ?? null),
    maturityDate: maturity ?? null,
    status,
    notes: optText(b.notes, 'Notes', 2000) ?? null,
  };
}

export async function createLoan(raw: unknown): Promise<LoanView> {
  const v = loanFields(asRecord(raw));
  const [row] = await getDb().insert(loans).values(v).returning();
  await recordAuditLog({ entityType: 'loan', entityId: row!.id, action: 'create', after: loanView(row!) });
  return loanView(row!);
}

export async function updateLoan(idRaw: unknown, raw: unknown): Promise<LoanView> {
  const id = uuid(idRaw, 'Loan');
  const db = getDb();
  const [before] = await db.select().from(loans).where(eq(loans.id, id));
  if (!before) throw new NotFoundError('Loan not found.');
  const v = loanFields({ ...loanView(before), ...asRecord(raw) });
  const [row] = await db.update(loans).set({ ...v, updatedAt: new Date() }).where(eq(loans.id, id)).returning();
  await recordAuditLog({ entityType: 'loan', entityId: id, action: 'update', before: loanView(before), after: loanView(row!) });
  return loanView(row!);
}

export async function deleteLoan(idRaw: unknown): Promise<void> {
  const id = uuid(idRaw, 'Loan');
  const db = getDb();
  const [before] = await db.select().from(loans).where(eq(loans.id, id));
  if (!before) throw new NotFoundError('Loan not found.');
  await db.delete(loans).where(eq(loans.id, id));
  await recordAuditLog({ entityType: 'loan', entityId: id, action: 'delete', before: loanView(before) });
}

