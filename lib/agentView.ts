// What an access key reads, as pure shaping (unit-tested in
// tests/unit/agentView.test.ts): rows in, the plain JSON an assistant reads out.
// The db half is agentSnapshot.ts.
//
// The output is written for a reader that ISN'T this app: every value says
// what it is in words ("GROUNDED", "Training"), money is in dollars, times
// are ISO instants with the club's time zone named alongside, and nothing here
// is a code the reader would have to look up.
import { CHARGE_KIND_LABELS, type ChargeKind } from "./finance";
import { PURPOSE_LABELS, type Purpose } from "./constants";
import {
  MAINTENANCE_STATE_LABELS,
  byUrgency,
  formatRemaining,
  maintenanceDue,
  type MaintenanceFacts,
} from "./maintenance";
import { SQUAWK_STATUS_LABELS, isGrounding, isInMaintenance, type SquawkStatus } from "./squawks";
import { hobbsHours, tachHours } from "./hours";
import { bookedBy } from "./reservations";

const dollars = (cents: number) => Math.round(cents) / 100;

// ── The airplane ───────────────────────────────────────────────────────────

export interface AgentAircraftRow {
  tailNumber: string;
  model: string;
  homeBase: string | null;
  hourlyRateCents: number | null;
  lastTach: number | null;
  lastHobbs: number | null;
  squawks: { title: string; status: SquawkStatus; createdAt: Date }[];
  maintenance: (MaintenanceFacts & { label: string })[];
}

/**
 * One airplane: can it fly, and why not. GROUNDED is the app's own two
 * reasons — a grounding squawk, or a legally required inspection past due —
 * and IN_MAINTENANCE is a squawk being worked, which the app is careful to say
 * is NOT a grounding. Open squawks and the maintenance sheet come with it,
 * most urgent first.
 */
export function agentAircraft(row: AgentAircraftRow, now: Date = new Date()) {
  const reasons: string[] = [];
  for (const s of row.squawks) {
    if (isGrounding(s.status)) reasons.push(`Squawk: ${s.title}`);
  }
  const maintenance = byUrgency(row.maintenance, row.lastTach, now).map((item) => {
    const due = maintenanceDue(item, row.lastTach, now);
    if (due.grounds) reasons.push(`Inspection overdue: ${item.label}`);
    return {
      item: item.label,
      state: MAINTENANCE_STATE_LABELS[due.state],
      remaining: formatRemaining(due),
      dueOn: due.dueOn?.toISOString() ?? null,
      dueAtTach: due.dueAtTach,
      requiredByRegulation: item.requiredByReg ?? false,
      groundsTheAirplane: due.grounds,
    };
  });

  let status = "AIRWORTHY";
  if (reasons.length > 0) status = "GROUNDED";
  else if (row.squawks.some((s) => isInMaintenance(s.status))) status = "IN_MAINTENANCE";

  return {
    tailNumber: row.tailNumber,
    model: row.model,
    homeBase: row.homeBase,
    hourlyRateDollars: row.hourlyRateCents == null ? null : dollars(row.hourlyRateCents),
    tach: row.lastTach,
    hobbs: row.lastHobbs,
    status,
    groundedBecause: reasons,
    openSquawks: row.squawks.map((s) => ({
      title: s.title,
      status: SQUAWK_STATUS_LABELS[s.status],
      reportedOn: s.createdAt.toISOString(),
    })),
    maintenance,
  };
}

// ── Bookings ───────────────────────────────────────────────────────────────

export interface AgentBookingRow {
  id: string;
  startsAt: Date;
  endsAt: Date;
  allDay: boolean;
  purpose: Purpose;
  title: string | null;
  notes: string | null;
  userId: string | null;
  instructorId: string | null;
  user: { name: string } | null;
  instructor: { name: string } | null;
  aircraft: { tailNumber: string };
}

/** One booking, saying whether it's the key holder's own (or their lesson to teach). */
export function agentBooking(row: AgentBookingRow, meId: string) {
  return {
    // What cancel_booking takes, for a key that may write.
    id: row.id,
    startsAt: row.startsAt.toISOString(),
    endsAt: row.endsAt.toISOString(),
    allDay: row.allDay,
    tailNumber: row.aircraft.tailNumber,
    bookedBy: bookedBy(row),
    purpose: PURPOSE_LABELS[row.purpose],
    instructor: row.instructor?.name ?? null,
    notes: row.notes,
    yours: row.userId === meId,
    youAreTheInstructor: row.instructorId === meId,
  };
}

// ── Flying ─────────────────────────────────────────────────────────────────

export interface AgentFlightRow {
  id: string;
  flownOn: Date;
  filedAt: Date | null;
  tachStart: number | null;
  tachEnd: number | null;
  hobbsStart: number | null;
  hobbsEnd: number | null;
  landings: number;
  nightLandings: number;
  purpose: Purpose | null;
  departure: string | null;
  arrival: string | null;
  route: string | null;
  notes: string | null;
  logEntry: string | null;
  aircraft: { tailNumber: string };
  instructor: { name: string } | null;
  signedAt: Date | null;
}

/** One log entry. `inProgress` is an airplane still out (no `filedAt`). */
export function agentFlight(row: AgentFlightRow) {
  return {
    // What update_flight takes, for a key that may write.
    id: row.id,
    flownOn: row.flownOn.toISOString(),
    tailNumber: row.aircraft.tailNumber,
    tachHours: tachHours(row),
    tachStart: row.tachStart,
    tachEnd: row.tachEnd,
    hobbsStart: row.hobbsStart,
    hobbsEnd: row.hobbsEnd,
    landings: row.landings,
    nightLandings: row.nightLandings,
    type: row.purpose ? PURPOSE_LABELS[row.purpose] : null,
    route: row.route ?? ([row.departure, row.arrival].filter(Boolean).join(" → ") || null),
    instructor: row.instructor?.name ?? null,
    instructorSigned: row.signedAt != null,
    inProgress: row.filedAt == null,
    notes: row.notes,
    // The pilot's own write-up, markdown.
    logEntry: row.logEntry,
  };
}

// ── The club (a club-data key only) ───────────────────────────────────────

/** How far back a pilot's landings and hours are counted. */
export const CLUB_RECENT_DAYS = 90;

export interface ClubPilotRow {
  name: string;
  certificate: string | null;
}

export interface ClubPilotFlight {
  flownOn: Date;
  /** Null or missing counts as one landing: every flight lands at least once. */
  landings: number | null | undefined;
  tachStart: number | null;
  tachEnd: number | null;
  hobbsStart: number | null;
  hobbsEnd: number | null;
}

/** Adds up hours, treating an unmeasured flight as contributing nothing. */
function sumHours(values: (number | null)[]): number {
  const total = values.reduce<number>((sum, h) => sum + (h ?? 0), 0);
  return Math.round(total * 10) / 10;
}

/**
 * One pilot, and only what the club officer asked for: their ratings (as
 * entered on their profile, null when blank) and what the club's OWN log shows
 * for them over the last 90 days: landings, Hobbs hours and tach hours. Hours
 * come from the meters on each filed flight, never from the profile's
 * self-declared total. No flight-by-flight detail leaves the app through this.
 * `flights` is this pilot's filed flights, any order.
 */
export function clubPilot(row: ClubPilotRow, flights: ClubPilotFlight[], now: Date) {
  const cutoff = now.getTime() - CLUB_RECENT_DAYS * 86_400_000;
  const recent = flights.filter((f) => f.flownOn.getTime() >= cutoff);
  return {
    name: row.name,
    certificate: row.certificate,
    landingsLast90Days: recent.reduce((sum, f) => sum + (f.landings ?? 1), 0),
    hobbsHoursLast90Days: sumHours(recent.map(hobbsHours)),
    tachHoursLast90Days: sumHours(recent.map(tachHours)),
  };
}

export interface ClubLastFlownRow {
  tailNumber: string;
  flight: { flownOn: Date; pilot: { name: string } } | null;
}

/**
 * Who flew an airplane last, and on which day: one line per airplane, nothing
 * else about the flight. Both null for an airplane nobody has flown here.
 */
export function clubLastFlown(row: ClubLastFlownRow) {
  return {
    tailNumber: row.tailNumber,
    pilot: row.flight?.pilot.name ?? null,
    flownOn: row.flight?.flownOn.toISOString() ?? null,
  };
}

// ── Money ──────────────────────────────────────────────────────────────────

export interface AgentChargeRow {
  kind: ChargeKind;
  amountCents: number;
  description: string;
  incurredOn: Date;
}

/**
 * What the member owes the club right now: their RUNNING balance, every
 * standing line with payments included (the caller selects standing rows) —
 * the Finances page's headline. Positive = they owe; negative = the club owes
 * them. `listed` picks the lines shown under it (recent ones); the field keeps
 * its old name, `unpaidLines`, so existing clients still read it.
 */
export function agentMoney<T extends AgentChargeRow>(
  lines: T[],
  listed: (line: T) => boolean = () => true
) {
  const total = lines.reduce((sum, c) => sum + c.amountCents, 0);
  const unpaid = lines.filter(listed);
  return {
    outstandingDollars: dollars(total),
    meaning:
      total > 0
        ? "The member owes the club this much."
        : total < 0
          ? "The club owes the member this much."
          : "Nothing is owed either way.",
    unpaidLines: [...unpaid]
      .sort((a, b) => b.incurredOn.getTime() - a.incurredOn.getTime())
      .map((c) => ({
        date: c.incurredOn.toISOString(),
        kind: CHARGE_KIND_LABELS[c.kind],
        description: c.description,
        amountDollars: dollars(c.amountCents),
      })),
  };
}
