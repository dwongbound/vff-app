// Quarts of oil put into an airplane, month by month (Dylan, 2026-12-09:
// "another section in the overview for quarts of oil added … the same as"
// landings — a monthly figure that opens on a month picker).
//
// Oil goes in two ways and both count: after a flight, on the post-flight
// form (`Flight.oilAddedQts`, filed flights only), and on its own from
// Checkouts › Add Fuel (`Servicing.oilAddedQts`). Pure: the route reads the
// rows, this shapes them.
import { currentPeriod, periodOf, shiftPeriod, type Period } from "./finance";

/** One time oil went in. */
export interface OilEntry {
  /** When: the flight's day, or the fill-up's own time. ISO on the wire. */
  on: Date | string;
  /** Who put it in (the pilot, or whoever logged the fill-up). */
  who: string;
  quarts: number;
  /** After a flight, or a fill-up with no flight. */
  source: "flight" | "servicing";
}

/** One month of the report. */
export interface OilMonth {
  period: Period;
  quarts: number;
  /** Newest first. */
  entries: OilEntry[];
}

/** Quarts to one decimal, the precision anyone pours to. */
function roundQuarts(quarts: number): number {
  return Math.round(quarts * 10) / 10;
}

/**
 * Every month from `months - 1` months ago through this one, NEWEST FIRST,
 * each with its quarts and entries. Months with no oil are kept (at 0) so the
 * picker reads as a calendar rather than skipping; entries with no or zero
 * quarts, or outside the window, are left out.
 */
export function oilReport(entries: OilEntry[], months: number, now: Date = new Date()): OilMonth[] {
  const thisPeriod = currentPeriod(now);
  const byPeriod = new Map<Period, OilMonth>();
  for (let i = 0; i < months; i++) {
    const period = shiftPeriod(thisPeriod, -i);
    byPeriod.set(period, { period, quarts: 0, entries: [] });
  }
  for (const entry of entries) {
    if (!(entry.quarts > 0)) continue;
    const month = byPeriod.get(periodOf(new Date(entry.on)));
    if (!month) continue;
    month.entries.push(entry);
    month.quarts += entry.quarts;
  }
  const result = [...byPeriod.values()];
  for (const month of result) {
    month.quarts = roundQuarts(month.quarts);
    month.entries.sort((a, b) => new Date(b.on).getTime() - new Date(a.on).getTime());
  }
  return result;
}

/** "3 qt", "1.5 qt", "0 qt". */
export function formatQuarts(quarts: number): string {
  return `${roundQuarts(quarts)} qt`;
}
