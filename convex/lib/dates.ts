// Loans are for calendar days in Abuja (WAT = UTC+1, no daylight saving),
// stored as "YYYY-MM-DD". Strings in that format compare correctly with < and >.
const WAT_OFFSET_MS = 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;

export const MAX_LOAN_DAYS = 30;

/** Today's date in Abuja, as "YYYY-MM-DD". */
export function todayIso(now: number = Date.now()): string {
  return new Date(now + WAT_OFFSET_MS).toISOString().slice(0, 10);
}

/** True only for a real calendar date in "YYYY-MM-DD" form (rejects 2026-02-30). */
export function isIsoDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const parsed = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
}

/** Whole days from `from` to `to` (both "YYYY-MM-DD"). */
export function daysBetween(from: string, to: string): number {
  return Math.round(
    (Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / DAY_MS,
  );
}
