// The database half of the club's books. lib/finance.ts decides WHAT a line
// should be; this decides when to write it.
//
// Two kinds of line are derived rather than typed in, and both are kept in
// step here so the statement can never drift from the flight log:
//
//   • a filed flight's hours charge and fuel credit — rebuilt whenever the
//     flight is filed or corrected, deleted with it (cascade).
//   • the monthly dues — materialised the first time anyone reads a statement
//     for that month, idempotently, so the club needs no cron job.
//
// Lives in lib/ because a route module may only export Next's own handlers.
import {
  chargesForFlight,
  clubRuleLine,
  currentPeriod,
  isBillablePeriod,
  periodEnd,
  periodOf,
  periodStart,
  membersBilledBy,
  recurringKind,
  servicingCredit,
  shiftPeriod,
  type BillableServicing,
  type Period,
  type RecurringRule,
} from "./finance";
import { tachHours } from "./hours";
import type { Prisma } from "./generated/prisma/client";
import { prisma } from "./prisma";

/** Everything the derivation needs about a flight. */
export interface FlightForBilling {
  id: string;
  userId: string;
  /** Nullable: an open session has no end reading yet. See BillableFlight. */
  tachStart: number | null;
  tachEnd: number | null;
  flownOn: Date;
  fuelCostCents: number | null;
  /**
   * Whose card the fuel went on. REQUIRED here, unlike on `BillableFlight`
   * where it is optional-and-absent-means-true for compatibility with callers
   * that predate the column.
   *
   * The difference is deliberate. Absent-means-true is the right default for a
   * pure function with old fixtures behind it, but it is a trap for the two db
   * call sites: forget the field and the club silently credits a member for
   * its own fuel, with nothing on screen to say so. Requiring it here makes
   * that a compile error instead — which is how the omission that shipped in
   * the first version of this feature should have been caught, rather than by
   * an e2e test asserting on a statement.
   */
  fuelPaidPersonally: boolean;
  landingFeeCents?: number | null;
  arrival?: string | null;
  aircraft: { tailNumber: string; hourlyRateCents: number | null };
}

/**
 * Rewrite a flight's derived charges to match the flight as it now stands.
 *
 * Called on file and on every correction. Deleting and re-creating (rather
 * than updating in place) is deliberate: a correction can make a line vanish
 * entirely — a tach typo fixed to zero hours, or a fuel receipt removed — and
 * "delete then write whatever is right now" handles that without a special
 * case per field.
 *
 * Voided lines are left alone. If an officer has already unwound a flight's
 * charge by hand, a later edit to the flight must not quietly resurrect it.
 */
/** Everything the derivation needs about a fill-up. */
export interface ServicingForBilling extends BillableServicing {
  userId: string;
  aircraft: { tailNumber: string };
}

/**
 * Rebuild the fuel credit for one standalone fill-up.
 *
 * Same contract as `syncFlightCharges`: derived lines are rebuilt from the
 * source row on every write, and any line an officer has VOIDED is left alone
 * — unvoiding by editing the thing it came from would undo a deliberate
 * decision without anyone deciding it.
 *
 * Note this can legitimately end up writing nothing: a fill-up on the club's
 * card, or one with no cost recorded, owes the member nothing. Deleting first
 * and writing second is what makes "I ticked the wrong card" fix the books.
 */
export async function syncServicingCharges(servicing: ServicingForBilling) {
  const existing = await prisma.charge.findMany({
    where: { servicingId: servicing.id },
    select: { kind: true, voided: true, deletedAt: true },
  });
  // Voided or DELETED by an officer: a decision about this line, which a later
  // edit of the fill-up must not quietly reverse by writing it back.
  const voidedKinds = new Set(
    existing.filter((c) => c.voided || c.deletedAt).map((c) => c.kind)
  );

  const line = servicingCredit(servicing, servicing.aircraft.tailNumber);
  await replaceDerivedLines(
    { servicingId: servicing.id },
    line && !voidedKinds.has(line.kind)
      ? [
          {
            memberId: servicing.userId,
            kind: line.kind,
            amountCents: line.amountCents,
            description: line.description,
            period: line.period,
            incurredOn: line.incurredOn,
            servicingId: servicing.id,
          },
        ]
      : []
  );
}

/**
 * Swap a source row's derived lines for `rows`, in ONE transaction: a failure
 * between the delete and the write used to leave a flight on the log with
 * nothing billed for it, and nothing on screen to say so.
 */
async function replaceDerivedLines(
  source: { flightId: string } | { servicingId: string },
  rows: Prisma.ChargeCreateManyInput[]
) {
  await prisma.$transaction([
    prisma.charge.deleteMany({ where: { ...source, voided: false, deletedAt: null } }),
    prisma.charge.createMany({ data: rows }),
  ]);
}

export async function syncFlightCharges(flight: FlightForBilling) {
  const existing = await prisma.charge.findMany({
    where: { flightId: flight.id },
    select: { id: true, kind: true, voided: true, deletedAt: true },
  });
  // Voided or DELETED (tombstoned) by an officer — either way a decision a
  // later correction to the flight must not quietly undo.
  const voidedKinds = new Set(
    existing.filter((c) => c.voided || c.deletedAt).map((c) => c.kind)
  );

  const lines = chargesForFlight(
    flight,
    flight.aircraft.hourlyRateCents,
    flight.aircraft.tailNumber
  ).filter((line) => !voidedKinds.has(line.kind));

  await replaceDerivedLines(
    { flightId: flight.id },
    lines.map((line) => ({
      memberId: flight.userId,
      kind: line.kind,
      amountCents: line.amountCents,
      description: line.description,
      period: line.period,
      incurredOn: line.incurredOn,
      flightId: line.flightId,
    }))
  );
}

/**
 * Make sure every standing rule has produced its line for this month.
 *
 * Idempotent by construction: the unique index on
 * (memberId, recurringChargeId, period) means a second run inserts nothing, so
 * this can safely be called on every read of a statement. That's why the club
 * doesn't need a scheduled job to "run billing" — reading August's page IS
 * running August's billing, and reading it twice charges once.
 *
 * Future months are never materialised (see `isBillablePeriod`): you can look
 * ahead at next month, but nothing lands on the books until it's been reached.
 */
export async function ensureRecurringCharges(period: Period) {
  await ensureRecurringChargesFor([period]);
}

/**
 * The same, for many months in one pass — what the all-months ledger needs.
 *
 * The rules and the roster are read ONCE and every line goes out in a single
 * `createMany`, rather than two reads and a write per month: the ledger asks
 * for every month since the club's first standing rule started, on every
 * load, and that list only grows.
 */
export async function ensureRecurringChargesFor(periods: Period[]) {
  const billable = periods.filter((p) => isBillablePeriod(p));
  if (billable.length === 0) return;

  // The rules and the roster don't depend on each other, so they're read at
  // once; likewise the club's lines and the members' below, which are keyed by
  // different unique indexes and never touch the same row.
  const membersRead = prisma.user.findMany({
    select: { id: true, createdAt: true, removedAt: true },
  });
  const rulesRead = prisma.recurringCharge.findMany({
    where: { active: true },
    select: {
      id: true,
      label: true,
      amountCents: true,
      memberId: true,
      startsOn: true,
      endsOn: true,
      active: true,
      club: true,
      aircraftId: true,
    },
  });
  const [rules, members] = await Promise.all([rulesRead, membersRead]);
  if (rules.length === 0) return;

  // Removed members stay on this roster: the months they WERE here still
  // bill, and `membersBilledBy` stops them at the month they left.
  const roster = members.map((m) => ({
    id: m.id,
    joinedAt: m.createdAt,
    leftAt: m.removedAt,
  }));

  const rows: {
    memberId: string;
    kind: "DUES" | "PAYBACK";
    amountCents: number;
    description: string;
    period: string;
    incurredOn: Date;
    recurringChargeId: string;
  }[] = [];

  for (const period of billable) {
    // The first of the month is when dues are incurred, regardless of when
    // anyone happens to open the page.
    const [year, month] = period.split("-").map(Number);
    const incurredOn = new Date(year, month - 1, 1, 12, 0, 0, 0);

    for (const rule of rules as RecurringRule[]) {
      // The sign of the rule picks the kind: a negative standing amount is the
      // club paying a member monthly, not a negative due. See `recurringKind`.
      const kind = recurringKind(rule);
      for (const memberId of membersBilledBy(rule, period, roster)) {
        rows.push({
          memberId,
          kind,
          amountCents: rule.amountCents,
          description: rule.label,
          period,
          incurredOn,
          recurringChargeId: rule.id,
        });
      }
    }
  }

  await Promise.all([
    ensureClubRuleLines(
      rules.filter((r) => r.club),
      billable
    ),
    writeMissingLines(rows),
  ]);
}

/**
 * Write the standing-rule lines that aren't on the books yet.
 *
 * Nearly every read finds them all there, so it LOOKS first: offering Postgres
 * every line since the first rule and letting it refuse each one was the
 * slowest part of opening Finances, and grew by a month's lines every month.
 * Voided and tombstoned lines count as there — an officer's decision stands.
 *
 * skipDuplicates still has the last word: two people opening the page at once
 * can both find a line missing, and the unique index keeps the second out.
 */
async function writeMissingLines(
  rows: (Prisma.ChargeCreateManyInput & { memberId: string; recurringChargeId: string })[]
) {
  if (rows.length === 0) return;
  const booked = await prisma.charge.findMany({
    where: {
      memberId: { not: null },
      recurringChargeId: { in: [...new Set(rows.map((r) => r.recurringChargeId))] },
      period: { in: [...new Set(rows.map((r) => r.period))] },
    },
    select: { memberId: true, recurringChargeId: true, period: true },
  });
  const keyOf = (r: {
    memberId: string | null;
    recurringChargeId: string | null;
    period: string;
  }) => `${r.memberId}:${r.recurringChargeId}:${r.period}`;
  const have = new Set(booked.map(keyOf));
  const missing = rows.filter((r) => !have.has(keyOf(r)));
  if (missing.length === 0) return;
  await prisma.charge.createMany({ data: missing, skipDuplicates: true });
}

/**
 * Book each CLUB rule's line for every finished month asked about — the lease,
 * and the engine reserve off that month's filed tach hours (`clubRuleLine`).
 *
 * Idempotent through `clubRuleKey` ("<ruleId>:<period>", unique): once a
 * month's line exists — or has been deleted, which tombstones it — it is never
 * written again. The one exception is a per-tach line for this month or last,
 * which follows the hours filed (a flight on the last day, filed after the
 * line booked); a flight filed later than that does not restate it, and the
 * officer corrects that line with its pencil.
 */
async function ensureClubRuleLines(rules: RecurringRule[], periods: Period[]) {
  if (rules.length === 0 || periods.length === 0) return;

  // Every airplane-month's filed tach hours, in ONE read over the span asked.
  const hoursByKey = new Map<string, number>();
  const aircraftIds = [
    ...new Set(rules.map((r) => r.aircraftId).filter((id): id is string => !!id)),
  ];
  if (aircraftIds.length > 0) {
    const sorted = [...periods].sort();
    const flights = await prisma.flight.findMany({
      where: {
        aircraftId: { in: aircraftIds },
        filedAt: { not: null },
        flownOn: { gte: periodStart(sorted[0]), lt: periodEnd(sorted[sorted.length - 1]) },
      },
      select: { aircraftId: true, flownOn: true, tachStart: true, tachEnd: true },
    });
    for (const f of flights) {
      const hours = tachHours(f);
      if (hours == null || !(hours > 0)) continue;
      const key = `${f.aircraftId}:${periodOf(f.flownOn)}`;
      hoursByKey.set(key, (hoursByKey.get(key) ?? 0) + hours);
    }
  }

  const rows = [];
  for (const period of periods) {
    for (const rule of rules) {
      const hours = rule.aircraftId
        ? hoursByKey.get(`${rule.aircraftId}:${period}`) ?? 0
        : 0;
      const line = clubRuleLine(rule, period, hours);
      if (!line) continue;
      rows.push({
        memberId: null,
        kind: "CLUB_RECURRING" as const,
        amountCents: line.amountCents,
        description: line.description,
        period,
        incurredOn: line.incurredOn,
        recurringChargeId: rule.id,
        clubRuleKey: `${rule.id}:${period}`,
      });
    }
  }
  if (rows.length === 0) return;
  // Look before writing, as `writeMissingLines` does for the members' lines.
  const booked = await prisma.charge.findMany({
    where: { clubRuleKey: { in: rows.map((r) => r.clubRuleKey) } },
    select: { clubRuleKey: true, amountCents: true },
  });
  const amountByKey = new Map(booked.map((c) => [c.clubRuleKey, c.amountCents]));
  const missing = rows.filter((r) => !amountByKey.has(r.clubRuleKey));
  if (missing.length > 0) {
    await prisma.charge.createMany({ data: missing, skipDuplicates: true });
  }

  // A per-tach line is booked on the month's last day, often before that
  // day's flying is filed. So for the month just booked and the one before
  // it, bring the line up to the hours now on file; older months stay put.
  const fresh = new Set([currentPeriod(), shiftPeriod(currentPeriod(), -1)]);
  const restate = rows.filter(
    (r) =>
      fresh.has(r.period) &&
      r.description.includes(" tach hr @ ") &&
      amountByKey.get(r.clubRuleKey) !== r.amountCents
  );
  for (const r of restate) {
    await prisma.charge.updateMany({
      where: {
        clubRuleKey: r.clubRuleKey,
        voided: false,
        deletedAt: null,
        amountCents: { not: r.amountCents },
      },
      data: { amountCents: r.amountCents, description: r.description },
    });
  }
}

/**
 * The club's balance — its WORTH — summed by the database: every standing
 * club line (no member), plus what members have PAID in (their PAYMENT lines,
 * stored negative on their statements, so subtracted). Voided and tombstoned
 * lines never count. `balanceContribution` in lib/finance.ts is the
 * same rule for one line; the ledger's summary and the balance-setting route
 * both read this, so the figure on screen and the one a reset starts from are
 * the same number.
 */
export async function clubBalanceCents(): Promise<number> {
  const live = { deletedAt: null, voided: false };
  const [paid, club] = await Promise.all([
    prisma.charge.aggregate({
      where: { ...live, kind: "PAYMENT", memberId: { not: null } },
      _sum: { amountCents: true },
    }),
    prisma.charge.aggregate({
      where: { ...live, memberId: null },
      _sum: { amountCents: true },
    }),
  ]);
  return (club._sum.amountCents ?? 0) - (paid._sum.amountCents ?? 0);
}
