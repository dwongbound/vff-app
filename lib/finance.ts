// The club's books, as pure logic.
//
// A member's statement for a month is a list of Charge lines:
//
//   + dues        the monthly membership fee, from a RecurringCharge rule
//   + flight      tach hours x the aircraft's hourly rate, per filed flight
//   + one-off     whatever the Finance Officer adds (a checkout fee, a fine)
//   - fuel credit gas the member bought out of pocket, refunded to them
//
// and the balance is simply their sum. Credits are stored as NEGATIVE cents
// rather than as a separate "credits" list, so the balance is one addition and
// there is no way for the two halves to disagree about a sign.
//
// Everything here is arithmetic on plain objects: the database work lives in
// the API routes, which call these to decide what to write.
import { tachHours } from "./hours";

/** A statement period: a calendar month, as "YYYY-MM". */
export type Period = string;

const PERIOD_PATTERN = /^\d{4}-(0[1-9]|1[0-2])$/;

export function isPeriod(value: unknown): value is Period {
  return typeof value === "string" && PERIOD_PATTERN.test(value);
}

/**
 * The period a date falls in.
 *
 * Uses the date's LOCAL month, because the server runs in the club's timezone
 * (APP_TZ, see instrumentation.ts) and a flight flown at 6pm on the 31st
 * belongs to that month on the club's calendar, not UTC's.
 */
export function periodOf(date: Date): Period {
  const month = String(date.getMonth() + 1).padStart(2, "0");
  return `${date.getFullYear()}-${month}`;
}

/** The current period. */
export function currentPeriod(now: Date = new Date()): Period {
  return periodOf(now);
}

/**
 * Why a line dated `incurredOn` may NOT be added, or null when it may. Only
 * the Finance Officer and admins (`finance:manage`) touch a month that has
 * ended (Dylan, 2026-12-16); everyone else adds to this month or later.
 */
export function pastMonthError(
  incurredOn: Date,
  canManage: boolean,
  now: Date = new Date()
): string | null {
  if (canManage) return null;
  if (periodOf(incurredOn) >= currentPeriod(now)) return null;
  return "Only the Finance Officer or an admin can add to a past month.";
}

/** First instant of a period, local time. */
export function periodStart(period: Period): Date {
  const [year, month] = period.split("-").map(Number);
  return new Date(year, month - 1, 1, 0, 0, 0, 0);
}

/** First instant of the NEXT period — the exclusive end of this one. */
export function periodEnd(period: Period): Date {
  const [year, month] = period.split("-").map(Number);
  return new Date(year, month, 1, 0, 0, 0, 0);
}

/** Shift a period by n months (negative for earlier). */
export function shiftPeriod(period: Period, months: number): Period {
  const start = periodStart(period);
  return periodOf(new Date(start.getFullYear(), start.getMonth() + months, 1));
}

/** "August 2026" — the statement's heading. */
export function formatPeriod(period: Period): string {
  return periodStart(period).toLocaleDateString("en-US", {
    month: "long",
    year: "numeric",
  });
}

export type ChargeKind =
  | "DUES"
  | "FLIGHT"
  | "FUEL_CREDIT"
  | "ONE_OFF"
  | "LANDING_FEE"
  | "PAYBACK"
  | "REIMBURSEMENT"
  | "CLUB_RECURRING"
  | "PAYMENT";

export const CHARGE_KIND_LABELS: Record<ChargeKind, string> = {
  DUES: "Dues",
  FLIGHT: "Flight time",
  FUEL_CREDIT: "Fuel credit",
  ONE_OFF: "Charge",
  LANDING_FEE: "Landing fee",
  PAYBACK: "Monthly payback",
  REIMBURSEMENT: "Reimbursement",
  CLUB_RECURRING: "Monthly club cost",
  PAYMENT: "Payment",
};

/**
 * A PAYMENT line is money actually changing hands between a member and the
 * club (Dylan, 2026-12-09: a running balance, no "paid" ticks). Negative =
 * the member paid the club; positive = the club paid the member out. It is
 * its own entry on the statement, so a member's balance is simply the sum of
 * every standing line.
 */
export function isPayment(charge: { kind?: string }): boolean {
  return charge.kind === "PAYMENT";
}

/**
 * Written by a person rather than derived from a source row — an officer's
 * one-off, or a reimbursement. Deleting one REMOVES it; deleting anything else
 * tombstones it, since its source would only write it back (see the Charge
 * model's `deletedAt`).
 */
export function isHandEntered(kind: ChargeKind | string): boolean {
  return kind === "ONE_OFF" || kind === "REIMBURSEMENT" || kind === "PAYMENT";
}

/** The shape the totals below need — a subset of a Charge row. */
export interface ChargeLike {
  amountCents: number;
  voided: boolean;
  /** PAYMENT lines are money moving, not a charge — see `isPayment`. */
  kind?: string;
}

export interface Totals {
  /** Everything owed, before credits. */
  chargedCents: number;
  /** Credits, as a POSITIVE number — what's being handed back. */
  creditedCents: number;
  /** What the member actually owes: charged - credited. May be negative. */
  balanceCents: number;
  /**
   * Payments: what the member paid the club, less what the club paid them out
   * (the PAYMENT lines, sign flipped).
   */
  paidCents: number;
  /**
   * What's still owed: balance - paid. The number the Finance Officer chases,
   * and the one the club-wide figure shows.
   *
   * `balanceCents` deliberately still means "what this month came to",
   * unchanged by payments: the two answer different questions ("what did this
   * month cost" vs "what is left"), and collapsing them would make a settled
   * month look like a month with no flying in it.
   */
  outstandingCents: number;
}

/**
 * Add up a statement.
 *
 * Voided lines are skipped but kept in the list: the statement still shows them
 * struck through, because "this was charged and then unwound" is information a
 * member is entitled to see.
 */
export function totals(charges: ChargeLike[]): Totals {
  let chargedCents = 0;
  let creditedCents = 0;
  let paidCents = 0;
  for (const charge of charges) {
    if (charge.voided) continue;
    // A payment isn't what the month cost; it's what was paid against it.
    if (isPayment(charge)) {
      paidCents -= charge.amountCents;
      continue;
    }
    if (charge.amountCents >= 0) chargedCents += charge.amountCents;
    else creditedCents += -charge.amountCents;
  }
  const balanceCents = chargedCents - creditedCents;
  return {
    chargedCents,
    creditedCents,
    balanceCents,
    paidCents,
    outstandingCents: balanceCents - paidCents,
  };
}

/** Money, as the statement prints it: "$1,234.56", "-$65.00". */
export function formatMoney(cents: number): string {
  const sign = cents < 0 ? "-" : "";
  const amount = Math.abs(cents) / 100;
  return `${sign}$${amount.toLocaleString("en-US", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

/** Dollars typed into a form → whole cents. Null when it isn't a number. */
export function parseDollars(input: unknown): number | null {
  if (input === null || input === undefined || input === "") return null;
  const value = Number(input);
  if (!Number.isFinite(value)) return null;
  // Round rather than truncate: 12.345 dollars is 1235 cents, not 1234.
  return Math.round(value * 100);
}

/** The meter readings and money a flight contributes to the books. */
export interface BillableFlight {
  id: string;
  /**
   * Both ends are nullable now that a log entry can exist before the flight is
   * over. An entry with either end unknown has no measurable span, so it bills
   * no hours — see `flightCharge`. Fuel and landing fees are unaffected: those
   * are receipts, and a receipt is owed whether or not the meters were read.
   */
  tachStart: number | null;
  tachEnd: number | null;
  flownOn: Date;
  fuelCostCents: number | null;
  /**
   * Whose card that fuel went on. Optional and ABSENT-MEANS-TRUE, matching the
   * column's own default: every flight recorded before there was a choice
   * meant "the member paid", because recording a cost was the only way to
   * claim it back. A caller that forgets the field therefore bills exactly
   * what it billed before.
   */
  fuelPaidPersonally?: boolean;
  /**
   * What the destination charged to land, as recorded on the flight. Optional
   * so every caller that predates landing fees still type-checks and bills
   * exactly what it billed before — absent and null are both "no fee".
   */
  landingFeeCents?: number | null;
  /** Where it landed, so the statement line can name the field. */
  arrival?: string | null;
}

export interface DerivedCharge {
  kind: ChargeKind;
  amountCents: number;
  description: string;
  incurredOn: Date;
  period: Period;
  /** The flight that produced it — null for a standalone fill-up. */
  flightId: string | null;
}

/**
 * What a filed flight owes the club, at the rate in force.
 *
 * Billed on TACH time — engine hours, the club's stated basis — not Hobbs and
 * not block time. Returns null when the airplane has no rate set or the flight
 * logged no time, because a $0 line on a statement is noise.
 *
 * "Logged no time" now covers a third case: an entry whose span isn't KNOWN,
 * because the airplane is still out or because nobody read the panel before
 * they left. `tachHours` answers null for those, and a flight the club can't
 * measure is one it can't bill — the member's statement gets the line the day
 * the missing reading is filled in, from the same code, because every write to
 * a flight re-runs this.
 */
export function flightCharge(
  flight: BillableFlight,
  hourlyRateCents: number | null | undefined,
  tailNumber: string
): DerivedCharge | null {
  if (!hourlyRateCents || hourlyRateCents <= 0) return null;
  const hours = tachHours({
    tachStart: flight.tachStart,
    tachEnd: flight.tachEnd,
  });
  if (hours == null || !(hours > 0)) return null;
  const amountCents = Math.round(hours * hourlyRateCents);
  if (amountCents <= 0) return null;
  return {
    kind: "FLIGHT",
    amountCents,
    description: `${tailNumber} — ${hours.toFixed(1)} tach hr @ ${formatMoney(
      hourlyRateCents
    )}/hr`,
    incurredOn: flight.flownOn,
    period: periodOf(flight.flownOn),
    flightId: flight.id,
  };
}

/**
 * What the club owes the member for that flight's fuel.
 *
 * The pilot pays at the pump and the club pays them back, so this is stored as
 * a negative charge against the same statement the flight lands on.
 */
export function fuelCredit(
  flight: BillableFlight,
  tailNumber: string
): DerivedCharge | null {
  // Fuel on the CLUB's card is the club buying its own fuel: worth recording
  // — the airplane got fuel, and the club paid for it — but nobody is owed
  // anything, so there is no credit to write. Same rule `servicingCredit`
  // already applies to a fill-up with no flight attached.
  if (flight.fuelPaidPersonally === false) return null;
  const spent = flight.fuelCostCents;
  if (!spent || spent <= 0) return null;
  return {
    kind: "FUEL_CREDIT",
    amountCents: -spent,
    description: `Fuel bought for ${tailNumber}`,
    incurredOn: flight.flownOn,
    period: periodOf(flight.flownOn),
    flightId: flight.id,
  };
}

/**
 * What the field charged to land, passed on to the pilot.
 *
 * A pass-through rather than a lookup: the amount billed is the one recorded on
 * the flight, which is what the pilot says they were actually charged. The
 * table in lib/landingFees.ts only decides what the form OPENS at — see the
 * note there about why the two are deliberately different jobs.
 *
 * One line per flight, holding every landing's fee (Dylan, 2026-12-07: fees
 * are per LANDING, so two landings at KTOA is one $12.00 line).
 *
 * A recorded ZERO is meaningful and bills nothing: "they waived it" is a real
 * answer, and it should leave no line on the statement rather than a $0.00 one.
 */
export function landingFeeCharge(
  flight: BillableFlight,
  tailNumber: string
): DerivedCharge | null {
  const fee = flight.landingFeeCents;
  if (!fee || fee <= 0) return null;
  // The field is what a reader wants to see on a statement; the tail number is
  // the fallback, so the line still says which airplane put it there.
  const where = flight.arrival?.trim() || tailNumber;
  return {
    kind: "LANDING_FEE",
    amountCents: fee,
    description: `Landing fee — ${where}`,
    incurredOn: flight.flownOn,
    period: periodOf(flight.flownOn),
    flightId: flight.id,
  };
}

/**
 * What the club owes a member for a standalone fill-up.
 *
 * The same credit `fuelCredit` produces for a flight, for fuel that had no
 * flight attached — and gated on whose card it went on, which is the one thing
 * the flight version cannot ask. Fuel bought on the CLUB's card is the club
 * buying fuel: a real event worth recording, and nobody's debt.
 */
export function servicingCredit(
  servicing: BillableServicing,
  tailNumber: string
): DerivedCharge | null {
  if (!servicing.paidPersonally) return null;
  const spent = servicing.fuelCostCents;
  if (!spent || spent <= 0) return null;
  return {
    kind: "FUEL_CREDIT",
    amountCents: -spent,
    description: `Fuel bought for ${tailNumber}`,
    incurredOn: servicing.servicedAt,
    period: periodOf(servicing.servicedAt),
    flightId: null,
  };
}

/** A fill-up, as far as the books are concerned. */
export interface BillableServicing {
  id: string;
  servicedAt: Date;
  fuelCostCents: number | null;
  paidPersonally: boolean;
}

/**
 * All of a flight's derived lines, in statement order: what it cost to fly,
 * what it cost to land, and what the club owes back for fuel. Debits before the
 * credit, so a statement reads as the bill it is.
 */
export function chargesForFlight(
  flight: BillableFlight,
  hourlyRateCents: number | null | undefined,
  tailNumber: string
): DerivedCharge[] {
  return [
    flightCharge(flight, hourlyRateCents, tailNumber),
    landingFeeCharge(flight, tailNumber),
    fuelCredit(flight, tailNumber),
  ].filter((c): c is DerivedCharge => c !== null);
}

/** A standing rule, as far as this module is concerned. */
export interface RecurringRule {
  id: string;
  label: string;
  /**
   * POSITIVE is a monthly charge (dues); NEGATIVE is a monthly PAYBACK — a
   * standing credit for the member who runs the website, mows the tiedown or
   * keeps the books. Same rule shape either way, because it is the same rule:
   * an amount, somebody to apply it to, a start and an optional end,
   * materialised once a month and never restated.
   */
  amountCents: number;
  memberId: string | null;
  startsOn: Date;
  endsOn: Date | null;
  active: boolean;
  /**
   * A CLUB rule bills no member: it is the club paying out (the lease, the
   * engine reserve), booked by `clubRuleLine`. Optional so every rule written
   * before club rules existed reads as a member rule.
   */
  club?: boolean;
  /** Set on a club rule priced per TACH HOUR on this airplane. */
  aircraftId?: string | null;
}

/**
 * Which kind of statement line a rule writes, from the sign of its amount.
 *
 * The SIGN is the whole distinction, and keeping the kinds separate is what
 * stops a payback reading as a negative due. A statement that showed the club
 * paying somebody $50 under "Dues" would be wrong twice over: wrong on the
 * line, and wrong in the dues half of every total that groups by kind.
 */
export function recurringKind(
  rule: Pick<RecurringRule, "amountCents">
): "DUES" | "PAYBACK" {
  return rule.amountCents < 0 ? "PAYBACK" : "DUES";
}

/** True for a rule that pays a member rather than billing them. */
export function isPayback(rule: Pick<RecurringRule, "amountCents">): boolean {
  return rule.amountCents < 0;
}

/**
 * Does this rule apply to the given month?
 *
 * Compared period-to-period rather than date-to-date: a rule starting on the
 * 15th still bills the whole of that month, which is how a club actually
 * charges dues. An inactive rule bills nothing going forward but the lines it
 * already produced stay put.
 */
export function ruleAppliesTo(rule: RecurringRule, period: Period): boolean {
  if (!rule.active) return false;
  if (period < periodOf(rule.startsOn)) return false;
  if (rule.endsOn && period > periodOf(rule.endsOn)) return false;
  return true;
}

/**
 * Which members a rule bills for a month, given the club's roster.
 *
 * A rule with no member is the club-wide one (dues); a rule with one is a
 * private arrangement. Members who joined after the month ended are skipped,
 * so back-filling an old statement doesn't invent dues for someone who wasn't
 * in the club yet.
 *
 * The other end works the same way: a member an admin REMOVED (`leftAt`) is
 * billed through the month they were removed in and never after. That month
 * stays billed because it may already be on the books — dues materialise on
 * the first read of a month — and a removal is not a refund.
 */
export function membersBilledBy(
  rule: RecurringRule,
  period: Period,
  members: { id: string; joinedAt: Date; leftAt?: Date | null }[]
): string[] {
  // A club rule is the club's own cost — it must never land on a member.
  if (rule.club) return [];
  if (!ruleAppliesTo(rule, period)) return [];
  const start = periodStart(period);
  const end = periodEnd(period);
  const eligible = members.filter(
    (m) => m.joinedAt < end && (!m.leftAt || m.leftAt >= start)
  );
  if (rule.memberId) {
    return eligible.some((m) => m.id === rule.memberId) ? [rule.memberId] : [];
  }
  return eligible.map((m) => m.id);
}

/**
 * The one line a CLUB rule books for a month, or null when there is nothing
 * to book.
 *
 * Booked ON the month's LAST DAY (Dylan, 2026-12-08: "slapped on at the end
 * of each month vs per flight" — and "it should book on the last day of the
 * month"), dated that day. A flat rule (the
 * lease) books its amount; a per-tach-hour rule (the engine reserve) books
 * `tachHoursFlown` × its rate, and nothing for a month the airplane didn't
 * fly. The rule's amount is stored negative, so the line is too: money out.
 */
export function clubRuleLine(
  rule: RecurringRule,
  period: Period,
  tachHoursFlown: number,
  now: Date = new Date()
): { amountCents: number; description: string; incurredOn: Date } | null {
  if (!rule.club || !ruleAppliesTo(rule, period)) return null;
  // Booked ON the month's last day (Dylan, 2026-12-08), not the day after:
  // from that day's local midnight on, the month's line exists.
  const end = periodEnd(period);
  const lastDayStart = new Date(end.getFullYear(), end.getMonth(), end.getDate() - 1);
  if (now < lastDayStart) return null;
  const lastDay = new Date(end.getTime() - 12 * 60 * 60 * 1000);
  if (!rule.aircraftId) {
    return { amountCents: rule.amountCents, description: rule.label, incurredOn: lastDay };
  }
  const hours = Math.round(tachHoursFlown * 100) / 100;
  const amountCents = Math.round(hours * rule.amountCents);
  if (amountCents === 0) return null;
  return {
    amountCents,
    description: `${rule.label} — ${hours.toFixed(2)} tach hr @ ${formatMoney(
      Math.abs(rule.amountCents)
    )}/hr`,
    incurredOn: lastDay,
  };
}

/**
 * Never bill the future.
 *
 * The statement page lets you look ahead, but materialising next month's dues
 * would put a charge on the books that hasn't been incurred yet.
 */
export function isBillablePeriod(
  period: Period,
  now: Date = new Date()
): boolean {
  return period <= currentPeriod(now);
}

// ── The ledger: every month at once ────────────────────────────────────────
//
// The Finances page used to be one month at a time, which meant the only way
// to learn that March's dues were never paid was to go and open March. It is
// now one long statement, newest first, loaded a few months at a time as you
// scroll — so the helpers below are the arithmetic that stays true across a
// list that is only ever PARTLY loaded.

/** Every period from `newest` back to `oldest`, inclusive, newest first. */
export function periodsBetween(newest: Period, oldest: Period): Period[] {
  const out: Period[] = [];
  for (let p = newest; p >= oldest; p = shiftPeriod(p, -1)) out.push(p);
  return out;
}

/**
 * What one line adds to a member's RUNNING balance: its amount unless voided.
 * Payments are lines too (negative when the member paid), so the balance is
 * just the sum. Stated per line so a change can be applied as a difference.
 */
export function outstandingContribution(charge: ChargeLike): number {
  if (charge.voided) return 0;
  return charge.amountCents;
}

/**
 * What one line has actually MOVED into the club's account: a member's
 * payment (stored negative on their statement, so the sign flips), nothing
 * for any other member line. The club's worth is club lines plus this.
 */
export function paidContribution(charge: ChargeLike): number {
  if (charge.voided || !isPayment(charge)) return 0;
  return -charge.amountCents;
}

/**
 * A line with NO member is the club's own money — a deposit, a grant, a bill
 * it paid. It has nobody to chase, so it has no paid/unpaid state: it counts
 * toward the club's balance the moment it exists (unless voided) and is never
 * outstanding. Member lines keep the two halves above.
 */
export function isClubLine(charge: { member?: unknown; memberId?: unknown }): boolean {
  return "member" in charge ? charge.member == null : charge.memberId == null;
}

/** What a line adds to what's still OWED — never anything for a club line. */
export function owedContribution(
  charge: ChargeLike & { member?: unknown; memberId?: unknown }
): number {
  return isClubLine(charge) ? 0 : outstandingContribution(charge);
}

/**
 * What a line adds to the CLUB BALANCE (its worth): a member line once it's
 * paid; a club line straight away. Voided lines never count.
 */
export function balanceContribution(
  charge: ChargeLike & { member?: unknown; memberId?: unknown }
): number {
  if (isClubLine(charge)) return charge.voided ? 0 : charge.amountCents;
  return paidContribution(charge);
}

/**
 * Tidy what's being typed into a money box: digits and ONE decimal point, at
 * most two places after it. "$1,2a3.456" → "123.45". Keeps a trailing "." so
 * "12." can still become "12.5" as it's typed.
 */
export function cleanMoneyInput(raw: string): string {
  const digits = raw.replace(/[^0-9.]/g, "");
  const dot = digits.indexOf(".");
  if (dot < 0) return digits;
  return digits.slice(0, dot + 1) + digits.slice(dot + 1).replace(/\./g, "").slice(0, 2);
}

/**
 * Finish a money box when it loses focus: "590" → "590.00", "12.5" → "12.50",
 * "." → "". What's typed stays what's meant; only the cents are filled in.
 */
export function finishMoneyInput(value: string): string {
  const cleaned = cleanMoneyInput(value);
  if (!/\d/.test(cleaned)) return "";
  return Number(cleaned).toFixed(2);
}

/**
 * Share a total out among `count` people, to the cent, with nothing lost.
 *
 * $100 three ways is $33.34 + $33.33 + $33.33, not three lines of $33.33 that
 * quietly bill the club a cent short. The odd cents go to the FIRST shares,
 * so a caller that orders its people (by name, say) always puts them on the
 * same people. Works the same for a negative total (a credit shared out).
 */
export function splitCents(totalCents: number, count: number): number[] {
  if (!Number.isInteger(count) || count <= 0) return [];
  const sign = totalCents < 0 ? -1 : 1;
  const magnitude = Math.abs(totalCents);
  const base = Math.floor(magnitude / count);
  const remainder = magnitude - base * count;
  return Array.from(
    { length: count },
    (_, i) => sign * (base + (i < remainder ? 1 : 0))
  );
}

/**
 * What each person is charged under "charge members": either a TOTAL shared
 * out among them (`splitCents`), or the same amount EACH.
 */
export function chargeShares(
  amountCents: number,
  count: number,
  mode: "split" | "each"
): number[] {
  if (mode === "each") return count > 0 ? Array(count).fill(amountCents) : [];
  return splitCents(amountCents, count);
}

/**
 * The club's position across its members: what members owe the club, and what
 * the club owes members. Kept as TWO figures rather than netted, because a
 * member owed $50 back doesn't cancel another member's unpaid $50 — both are
 * money somebody has to go and settle.
 */
export function clubPosition(memberOutstandingCents: number[]): {
  owedToClubCents: number;
  owedByClubCents: number;
} {
  let owedToClubCents = 0;
  let owedByClubCents = 0;
  for (const cents of memberOutstandingCents) {
    if (cents > 0) owedToClubCents += cents;
    else owedByClubCents += -cents;
  }
  return { owedToClubCents, owedByClubCents };
}

/**
 * Setting the club balance (Finances › Club balance › Change, Dylan
 * 2026-12-07): the officer types what the bank actually holds, and the books
 * are brought to it by ONE club line for the difference. That line is the
 * new starting point — every payment, credit and club line after it moves the
 * balance from there, exactly as before — and it stays on the books as the
 * record of who reset the figure, from what, and when. Null when the books
 * already agree, since a $0.00 line records nothing.
 */
export function balanceAdjustment(
  currentCents: number,
  targetCents: number
): { amountCents: number; description: string } | null {
  const amountCents = targetCents - currentCents;
  if (amountCents === 0) return null;
  return {
    amountCents,
    description: `Club balance set to ${formatMoney(targetCents)} (was ${formatMoney(currentCents)})`,
  };
}
