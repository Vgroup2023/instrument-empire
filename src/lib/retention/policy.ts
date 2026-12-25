import { ValidationError } from '@/lib/validation';

// How long the organization commits to keep its records. Seven years is the common floor for accounting, tax and payroll
// records; ten covers the longest periods in common use. Nothing in the app deletes records on a timer, whatever is chosen.

export const MIN_YEARS = 7;
export const MAX_YEARS = 10;
export const DEFAULT_YEARS = 7;

export function parseYears(value: unknown): number {
  const n = typeof value === 'string' && value.trim() !== '' ? Number(value) : value;
  if (typeof n !== 'number' || !Number.isInteger(n) || n < MIN_YEARS || n > MAX_YEARS) {
    throw new ValidationError(`Choose a retention period of ${MIN_YEARS} to ${MAX_YEARS} whole years.`);
  }
  return n;
}

/** The last day a record made (or archived) on `from` is to be kept: the same date, `years` later, as YYYY-MM-DD. */
export function retainUntil(from: Date, years: number): string {
  const d = new Date(Date.UTC(from.getUTCFullYear() + years, from.getUTCMonth(), from.getUTCDate()));
  // 29 February plus a non-leap number of years lands on 1 March in Date; keep it as the last day of February instead.
  if (from.getUTCMonth() === 1 && from.getUTCDate() === 29 && d.getUTCMonth() !== 1) d.setUTCDate(0);
  return d.toISOString().slice(0, 10);
}
