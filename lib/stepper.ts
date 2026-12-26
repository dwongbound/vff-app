// The arithmetic behind components/common/Stepper.tsx.

/**
 * The box's string after one press. An empty or unreadable box counts from 0,
 * nothing goes below 0, and the sum is rounded to hundredths so quarter quarts
 * can't drift into 0.30000000000000004.
 */
export function stepValue(value: string, by: number): string {
  const current = Number(value);
  const from = Number.isFinite(current) ? current : 0;
  return String(Math.max(0, Math.round((from + by) * 100) / 100));
}
