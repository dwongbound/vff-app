// Is the airplane legal to navigate IFR today: the VOR check and the GPS
// database. Neither stops a VFR flight, so nothing here grounds anything.
//
//   VOR check   14 CFR 91.171: checked within the preceding 30 days, and within
//               the limit for the way it was checked.
//   Database    a new one takes effect every 28 days, on a fixed calendar.
//
// Everything is counted in calendar DAYS at the club, as "YYYY-MM-DD", never in
// instants: both rules count days, and an instant read in another zone slides.
import type { BadgeTone } from "@/components/common/Badge";

const DAY_MS = 86_400_000;

/** Whole days since 1970 for a "YYYY-MM-DD", or null when it isn't a real one. */
function dayNumber(day: string): number | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) return null;
  const ms = Date.parse(`${day}T00:00:00Z`);
  // Feb 30 parses in some engines as Mar 2, so it has to read back the same.
  if (Number.isNaN(ms) || new Date(ms).toISOString().slice(0, 10) !== day) return null;
  return ms / DAY_MS;
}

function dayFrom(n: number): string {
  return new Date(n * DAY_MS).toISOString().slice(0, 10);
}

/** "Dec 18", with the year once it's far enough from `today` to be unclear. */
export function shortDay(day: string, today: string): string {
  const daysAway = Math.abs(dayNumber(day)! - dayNumber(today)!);
  return new Date(`${day}T00:00:00Z`).toLocaleDateString(undefined, {
    month: "short",
    day: "numeric",
    year: daysAway < 180 ? undefined : "numeric",
    timeZone: "UTC",
  });
}

// --- VOR checks -------------------------------------------------------------

export type VorCheckKind = "VOT" | "GROUND" | "AIRBORNE" | "DUAL_VOR";

/** Each way of checking, and the most error 91.171 allows it. */
export const VOR_KINDS: Record<VorCheckKind, { label: string; limitDeg: number }> = {
  VOT: { label: "VOT", limitDeg: 4 },
  GROUND: { label: "Ground point", limitDeg: 4 },
  AIRBORNE: { label: "Airborne", limitDeg: 6 },
  DUAL_VOR: { label: "Dual VOR", limitDeg: 4 },
};

/**
 * What the form offers. N8318B has one VOR receiver as far as the club knows
 * (Dylan, 2026-12-29), so there is no second one to compare it with. If it turns
 * out to have two, add "DUAL_VOR" here and nothing else changes.
 */
export const OFFERED_VOR_KINDS: VorCheckKind[] = ["VOT", "GROUND", "AIRBORNE"];

export const VOR_CHECK_DAYS = 30;
const MAX_PLACE_CHARS = 120;

export interface VorCheckFacts {
  checkedOn: string;
  kind: VorCheckKind;
  errorDeg: number;
}

export function passed(check: Pick<VorCheckFacts, "kind" | "errorDeg">): boolean {
  return check.errorDeg <= VOR_KINDS[check.kind].limitDeg;
}

/** A new check off a request body, or why it can't be logged. */
export function vorCheckFromBody(
  body: Record<string, unknown>,
  today: string
): { data: VorCheckFacts & { place: string } } | { error: string } {
  const kind = OFFERED_VOR_KINDS.find((k) => k === body.kind);
  if (!kind) return { error: "Pick how it was checked." };

  const checkedOn = String(body.checkedOn ?? "");
  if (dayNumber(checkedOn) === null) return { error: "Pick the day it was checked." };
  if (checkedOn > today) return { error: "That day hasn't happened yet." };

  const { errorDeg } = body;
  if (typeof errorDeg !== "number" || !(errorDeg >= 0 && errorDeg <= 180)) {
    return { error: "Enter the error in degrees." };
  }

  const place = typeof body.place === "string" ? body.place.trim() : "";
  if (!place) return { error: "Enter where it was checked." };
  if (place.length > MAX_PLACE_CHARS) return { error: "That place is too long." };

  return { data: { kind, checkedOn, errorDeg, place } };
}

// --- The database -----------------------------------------------------------

export const CYCLE_DAYS = 28;
/** Any real effective date pins the whole calendar; this is one the FAA lists. */
const CYCLE_ANCHOR = dayNumber("2026-12-24")!;

/** The first day of the cycle in effect on `day`. */
function cycleStart(day: string): string {
  const n = dayNumber(day)!;
  return dayFrom(CYCLE_ANCHOR + Math.floor((n - CYCLE_ANCHOR) / CYCLE_DAYS) * CYCLE_DAYS);
}

function shift(day: string, days: number): string {
  return dayFrom(dayNumber(day)! + days);
}

export interface Cycle {
  /** What the GPS calls it: year, then which cycle of the year. "2613". */
  id: string;
  from: string;
  /** The last day it's good for. */
  through: string;
}

export function cycleFrom(from: string): Cycle {
  const dayOfYear = dayNumber(from)! - dayNumber(`${from.slice(0, 4)}-01-01`)!;
  const nth = Math.floor(dayOfYear / CYCLE_DAYS) + 1;
  return {
    id: `${from.slice(2, 4)}${String(nth).padStart(2, "0")}`,
    from,
    through: shift(from, CYCLE_DAYS - 1),
  };
}

/** The cycles worth offering: next (it can be loaded early), current, last. */
export function cyclesAround(today: string): Cycle[] {
  const current = cycleStart(today);
  return [CYCLE_DAYS, 0, -CYCLE_DAYS].map((days) => cycleFrom(shift(current, days)));
}

/** Why `from` can't be recorded as the loaded cycle, or null. */
export function cycleError(from: unknown, today: string): string | null {
  if (typeof from !== "string" || dayNumber(from) === null || cycleStart(from) !== from) {
    return "Pick a database cycle.";
  }
  if (from > cyclesAround(today)[0].from) return "That cycle isn't out yet.";
  return null;
}

// --- Where each one stands --------------------------------------------------

/** Days left at which the card turns amber: time to do something about it. */
const SOON_DAYS = 7;

export interface IfrStatus {
  /** Legal to use today. */
  current: boolean;
  /** Whether it wants attention: run out, never recorded, or nearly out. */
  tone: "good" | "warning";
  /** "19 days left" */
  value: string;
  /** "Good through Jan 17" */
  note: string;
  /** 0 to 1 of the clock left, null when there's nothing to measure. */
  fraction: number | null;
}

function countdown(through: string, span: number, today: string): IfrStatus {
  const left = dayNumber(through)! - dayNumber(today)!;
  const current = left >= 0;
  return {
    current,
    tone: left > SOON_DAYS ? "good" : "warning",
    value: !current
      ? "Expired"
      : left === 0
        ? "Last day"
        : `${left} ${left === 1 ? "day" : "days"} left`,
    note: `${current ? "Good through" : "Ran out"} ${shortDay(through, today)}`,
    fraction: Math.max(0, Math.min(1, left / span)),
  };
}

/** The 30 days run from the newest check that PASSED, whatever came after it. */
export function vorStatus(checks: VorCheckFacts[], today: string): IfrStatus {
  const newest = checks
    .filter(passed)
    .map((c) => c.checkedOn)
    .sort()
    .at(-1);
  if (!newest) {
    return {
      current: false,
      tone: "warning",
      value: "No check",
      note: checks.length > 0 ? "None within limits" : "Nothing logged yet",
      fraction: null,
    };
  }
  return countdown(shift(newest, VOR_CHECK_DAYS), VOR_CHECK_DAYS, today);
}

export function databaseStatus(from: string | null, today: string): IfrStatus {
  if (!from) {
    return {
      current: false,
      tone: "warning",
      value: "Not set",
      note: "Nobody has recorded it yet",
      fraction: null,
    };
  }
  if (from > today) {
    return {
      current: false,
      tone: "warning",
      value: "Not yet",
      note: `Starts ${shortDay(from, today)}`,
      fraction: 0,
    };
  }
  return countdown(cycleFrom(from).through, CYCLE_DAYS, today);
}

/** One line for the preflight card, and whether all of it is good news. */
export function ifrSummary(
  checks: VorCheckFacts[],
  databaseFrom: string | null,
  today: string
): { tone: BadgeTone & ("green" | "amber"); text: string } {
  const vor = vorStatus(checks, today);
  const database = databaseStatus(databaseFrom, today);
  const lower = (s: string) => s.charAt(0).toLowerCase() + s.slice(1);
  return {
    tone: vor.current && database.current ? "green" : "amber",
    text: `VOR: ${lower(vor.note)} · Database: ${lower(database.note)}`,
  };
}
