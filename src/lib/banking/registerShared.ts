// Constants and small pure helpers for the insurance and lending registers. No database or server code in here, so
// the browser can import it (the pages use the lists for their drop-downs and the helper for yearly totals).

export const POLICY_KINDS = ['general_liability', 'property', 'auto', 'workers_comp', 'cyber', 'professional', 'health', 'life', 'umbrella', 'other'] as const;
export const LOAN_KINDS = ['term', 'line_of_credit', 'equipment', 'mortgage', 'sba', 'other'] as const;
export const FREQUENCIES = ['monthly', 'quarterly', 'annual'] as const;
export type PolicyKind = (typeof POLICY_KINDS)[number];
export type LoanKind = (typeof LOAN_KINDS)[number];
export type Frequency = (typeof FREQUENCIES)[number];

/** Whole days from today (UTC) to a date; negative when it has passed. */
export function daysUntil(date: string | null, now: Date = new Date()): number | null {
  if (!date) return null;
  const today = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
  const [y, m, d] = date.split('-').map(Number);
  return Math.round((Date.UTC(y!, m! - 1, d!) - today) / 86_400_000);
}

/** What a premium or payment adds up to over a year. */
export function perYear(amount: number | null, frequency: string): number {
  if (amount === null) return 0;
  return amount * (frequency === 'monthly' ? 12 : frequency === 'quarterly' ? 4 : 1);
}
