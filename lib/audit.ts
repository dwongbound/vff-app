// The admins' audit: did anybody fly without logging it, and do the fuel and
// oil numbers look right (Dylan, 2026-12-31). Pure: the route reads the rows,
// this turns them into three cards of figures and FINDINGS.
//
// A finding is something to look at, never a verdict: an admin opens it and
// either fixes the entry or marks it OK. Being OK'd is remembered by KEY
// (the AuditOk table), and a key carries the figures it was OK'd at, so a
// later correction to the same entry brings the finding back.
import { CLUB_TIME_ZONE, type Purpose } from "./constants";
import { clubDateKey } from "./dates";
import { formatMoney } from "./finance";

// --- what "reasonable" means -------------------------------------------------

/** A gap this long is a flight; a shorter one is more likely a misread digit. */
export const GAP_RED_HOURS = 0.1;
/** Gallons per tach hour a 1958 172 normally burns. */
export const USUAL_GPH = { low: 6, high: 8 } as const;
/** How far a fill-up's price may sit from the club's usual one. */
const PRICE_AMBER = 0.15;
const PRICE_RED = 0.3;
/** Gallons this close to the usual price ($1) were probably the price. */
const MISTYPED_CENTS = 100;
/** Fewer tach hours than this and a month's average means nothing. */
const MIN_HOURS_FOR_BAR = 5;
/** The tank carries over between months, so judging one takes more flying. */
const MIN_HOURS_TO_JUDGE_FUEL = 15;
const MIN_HOURS_FOR_OIL_TREND = 10;
/** Below `addOil` it wants a quart; below `minimum` it doesn't fly. */
export const OIL_LEVEL = { addOil: 6, minimum: 4 } as const;
const MAX_BARS = 12;

// --- what goes in ------------------------------------------------------------

export interface AuditFlight {
  id: string;
  userId: string;
  who: string;
  on: Date;
  tachStart: number | null;
  tachEnd: number | null;
  hobbsStart: number | null;
  hobbsEnd: number | null;
  fuelGal: number | null;
  fuelCents: number | null;
  oilAdded: number | null;
}

/** Fuel or oil put in with no flight attached. */
export interface AuditFill {
  id: string;
  userId: string;
  who: string;
  on: Date;
  fuelGal: number | null;
  fuelCents: number | null;
  oilAdded: number | null;
}

export interface AuditBooking {
  userId: string | null;
  who: string | null;
  title: string | null;
  purpose: Purpose;
  startsAt: Date;
  endsAt: Date;
  allDay: boolean;
  /** A flight was filed against it. */
  flown: boolean;
}

export interface AuditOkMark {
  key: string;
  who: string;
  on: Date;
}

export interface AuditDipstick {
  who: string;
  on: Date;
  quarts: number;
  hot: boolean | null;
  flightId: string | null;
}

export interface AuditInput {
  flights: AuditFlight[];
  fills: AuditFill[];
  bookings: AuditBooking[];
  dipstick: AuditDipstick | null;
  oks: AuditOkMark[];
  now: Date;
}

// --- what comes out ----------------------------------------------------------

export type AuditTone = "red" | "amber" | "green";

/** One line inside an opened finding. */
export interface AuditRow {
  title: string;
  sub: string;
  value: string;
  valueSub?: string;
  /** The log entry it's about, when there is one. */
  flightId?: string;
}

/** What "Add flight" starts from: the meters either side of the gap. */
export interface AuditGap {
  day: string;
  tachStart: number;
  tachEnd: number;
  hobbsStart: number | null;
  hobbsEnd: number | null;
  /** The one member who had it booked in between, if exactly one did. */
  pilotId: string | null;
}

export interface AuditFinding {
  id: string;
  tone: AuditTone;
  title: string;
  sub: string;
  chip: string;
  /** The opened window's title and subtitle. */
  heading: string;
  intro: string;
  rows: AuditRow[];
  /** Bookings inside a gap with no flight to show for them. */
  booked: string[];
  gap: AuditGap | null;
  /** What Mark OK remembers. Empty = nothing to OK, it's only information. */
  keys: string[];
  /** "Dylan, Dec 31" once somebody marked it OK. */
  okBy: string | null;
}

export interface AuditStrip {
  from: { tach: number; day: string };
  to: { tach: number; day: string };
  flights: { start: number; end: number }[];
  gaps: { start: number; end: number; hours: number; findingId: string; ok: boolean }[];
}

export interface AuditBar {
  /** "Aug" */
  label: string;
  /** The figure on the bar; null when there's nothing to show. */
  value: number | null;
  /** Fuel only: how much of `value` came from typed gallons. */
  logged: number | null;
  /** Said where the bar would be. */
  empty: string | null;
}

export interface AuditCard {
  /** "0.42"; null when there isn't enough to say. */
  figure: string | null;
  unit: string;
  note: string;
  findings: AuditFinding[];
  okd: AuditFinding[];
}

export interface AuditReport {
  tach: AuditCard & { strip: AuditStrip | null };
  fuel: AuditCard & { bars: AuditBar[] };
  oil: AuditCard & { bars: AuditBar[] };
}

export type AuditRange = "month" | "quarter" | "all";
export type AuditReports = Record<AuditRange, AuditReport>;

// --- words -------------------------------------------------------------------

const first = (name: string) => name.trim().split(/\s+/)[0] || name;

function dateParts(on: Date) {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: CLUB_TIME_ZONE,
    month: "short",
    day: "numeric",
  }).formatToParts(on);
  const part = (type: string) => parts.find((p) => p.type === type)?.value ?? "";
  return { month: part("month"), day: part("day") };
}

/** "Oct 17" */
export function auditDay(on: Date): string {
  const { month, day } = dateParts(on);
  return `${month} ${day}`;
}

/** "Oct 17 to 19", "Aug 30 to Sep 2", or one day. */
export function auditDays(from: Date, to: Date): string {
  if (clubDateKey(from) === clubDateKey(to)) return auditDay(from);
  const a = dateParts(from);
  const b = dateParts(to);
  return `${a.month} ${a.day} to ${a.month === b.month ? "" : `${b.month} `}${b.day}`;
}

/** "8:00 to 10:30 AM", "11:00 AM to 1:00 PM" */
function clockRange(from: Date, to: Date): string {
  const time = (d: Date) =>
    d
      .toLocaleTimeString("en-US", {
        timeZone: CLUB_TIME_ZONE,
        hour: "numeric",
        minute: "2-digit",
      })
      .replace(/\s/g, " ");
  const [a, b] = [time(from), time(to)];
  return a.slice(-2) === b.slice(-2) ? `${a.slice(0, -3)} to ${b}` : `${a} to ${b}`;
}

const count = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const round = (n: number, places: number) => Number(n.toFixed(places));
const tach = (n: number) => n.toFixed(2);
/** Fuel as typed: "6.59", "10.6", "20". */
const gallons = (n: number) => String(round(n, 2));

function monthName(period: string, style: "long" | "short"): string {
  return new Date(`${period}-15T12:00:00Z`).toLocaleDateString("en-US", {
    month: style,
    timeZone: "UTC",
  });
}

const periodOf = (on: Date) => clubDateKey(on).slice(0, 7);

function shift(period: string, months: number): string {
  const [year, month] = period.split("-").map(Number);
  return new Date(Date.UTC(year, month - 1 + months, 1)).toISOString().slice(0, 7);
}

/** Every period from `from` through `to`. */
function periodsBetween(from: string, to: string): string[] {
  const all: string[] = [];
  for (let p = from; p <= to; p = shift(p, 1)) all.push(p);
  return all;
}

const flownHours = (f: AuditFlight) =>
  f.tachStart != null && f.tachEnd != null ? Math.max(0, f.tachEnd - f.tachStart) : 0;

const sum = <T>(items: T[], of: (item: T) => number) => items.reduce((n, i) => n + of(i), 0);

// --- marked OK ---------------------------------------------------------------

type OkBook = Map<string, AuditOkMark>;
type Dated = AuditFinding & { on: Date };

const TONE_ORDER: Record<AuditTone, number> = { red: 0, amber: 1, green: 2 };

/** Worst first, then newest. */
const byUrgency = (a: Dated, b: Dated) =>
  TONE_ORDER[a.tone] - TONE_ORDER[b.tone] || b.on.getTime() - a.on.getTime();

function okBy(keys: string[], oks: OkBook): string | null {
  if (keys.length === 0 || !keys.every((k) => oks.has(k))) return null;
  const mark = oks.get(keys[keys.length - 1])!;
  return `${first(mark.who)}, ${auditDay(mark.on)}`;
}

function finding(
  parts: Omit<Dated, "booked" | "gap" | "okBy" | "id"> & Partial<Pick<AuditFinding, "booked" | "gap">>,
  oks: OkBook
): Dated {
  return {
    booked: [],
    gap: null,
    ...parts,
    id: parts.keys[0] ?? parts.title,
    okBy: okBy(parts.keys, oks),
  };
}

/** A finding about many entries at once: the OK'd ones and the rest, apart. */
function grouped<T>(items: T[], keyOf: (item: T) => string, oks: OkBook, build: (items: T[]) => Dated) {
  const done = items.filter((i) => oks.has(keyOf(i)));
  const open = items.filter((i) => !oks.has(keyOf(i)));
  return [open, done].filter((group) => group.length > 0).map(build);
}

function split(findings: Dated[]): Pick<AuditCard, "findings" | "okd"> {
  const wire = (group: Dated[]): AuditFinding[] => group.map(({ on: _on, ...rest }) => rest);
  return {
    findings: wire(findings.filter((f) => f.okBy === null)),
    okd: wire(findings.filter((f) => f.okBy !== null)),
  };
}

// --- tach --------------------------------------------------------------------

/** The bookings between two flights that nobody logged a flight for. */
function unloggedBookings(
  from: Date,
  to: Date,
  input: AuditInput
): { label: string; userId: string | null }[] {
  const [firstDay, lastDay] = [clubDateKey(from), clubDateKey(to)];
  return input.bookings
    .filter((b) => {
      const start = clubDateKey(b.startsAt);
      const end = clubDateKey(b.endsAt);
      if (b.flown || b.endsAt > input.now || end < firstDay || start > lastDay) return false;
      return !input.flights.some((f) => {
        const day = clubDateKey(f.on);
        if (day < start || day > end) return false;
        // An event typed into Google has no account on it, only its words.
        return b.userId
          ? f.userId === b.userId
          : (b.title ?? "").toLowerCase().includes(first(f.who).toLowerCase());
      });
    })
    .sort((a, b) => a.startsAt.getTime() - b.startsAt.getTime())
    .map((b) => {
      const training = b.purpose === "TRAINING" || b.purpose === "TRAINING_SOLO";
      const what =
        b.purpose === "MAINTENANCE"
          ? "Maintenance"
          : b.who
            ? `${first(b.who)}’s ${training ? "lesson" : "booking"}`
            : (b.title ?? "A booking");
      const when =
        b.allDay || clubDateKey(b.startsAt) !== clubDateKey(b.endsAt)
          ? // An all-day booking ends at the next midnight.
            auditDays(b.startsAt, new Date(b.endsAt.getTime() - 1))
          : `${auditDay(b.startsAt)}, ${clockRange(b.startsAt, b.endsAt)}`;
      return { label: `${what}, ${when}`, userId: b.purpose === "MAINTENANCE" ? null : b.userId };
    });
}

function flightRow(f: AuditFlight, when: "end" | "start"): AuditRow {
  const reading = when === "end" ? f.tachEnd : f.tachStart;
  const hobbs = when === "end" ? f.hobbsEnd : f.hobbsStart;
  return {
    title: first(f.who),
    sub: `${auditDay(f.on)}, ${when === "end" ? "shut down at" : "started at"}`,
    value: reading == null ? "Blank" : tach(reading),
    valueSub: hobbs == null ? undefined : `Hobbs ${hobbs.toFixed(1)}`,
    flightId: f.id,
  };
}

interface TachGap {
  start: number;
  end: number;
  hours: number;
  finding: Dated;
}

/** Walk the log in tach order: every flight should start where the last ended. */
function checkTach(input: AuditInput, oks: OkBook): { gaps: TachGap[]; others: Dated[] } {
  const gaps: TachGap[] = [];
  const others: Dated[] = [];
  const at = (f: AuditFlight) => f.tachStart ?? f.tachEnd ?? 0;
  const chain = input.flights
    .filter((f) => f.tachStart != null || f.tachEnd != null)
    .sort((a, b) => at(a) - at(b) || a.on.getTime() - b.on.getTime());

  for (const f of input.flights) {
    if (f.tachStart != null && f.tachEnd != null) continue;
    const missing =
      f.tachStart == null && f.tachEnd == null
        ? "tach readings"
        : f.tachStart == null
          ? "tach at the start"
          : "tach at the end";
    others.push(
      finding(
        {
          tone: "red",
          on: f.on,
          title: `${auditDay(f.on)}, ${first(f.who)}`,
          sub: `No ${missing}, so nothing was billed`,
          chip: "No tach",
          heading: `No ${missing}`,
          intro: "Its hours aren’t counted or billed",
          rows: [flightRow(f, "start"), flightRow(f, "end")],
          keys: [`tach-missing:${f.id}`],
        },
        oks
      )
    );
  }

  // The flight that left the tach highest so far, or null after one with no
  // end reading, when nobody can say where the next should begin.
  let last: AuditFlight | null = null;
  for (const f of chain) {
    if (last?.tachEnd != null && f.tachStart != null) {
      const hours = round(f.tachStart - last.tachEnd, 2);
      const days = f.on < last.on ? auditDays(f.on, last.on) : auditDays(last.on, f.on);
      const title = `${days}, ${first(last.who)} then ${first(f.who)}`;
      const rows = [flightRow(last, "end"), flightRow(f, "start")];
      const tone = Math.abs(hours) >= GAP_RED_HOURS ? ("red" as const) : ("amber" as const);
      const [from, to] = [tach(last.tachEnd), tach(f.tachStart)];
      if (hours > 0) {
        const hobbs =
          last.hobbsEnd != null && f.hobbsStart != null ? round(f.hobbsStart - last.hobbsEnd, 1) : 0;
        const booked = unloggedBookings(last.on, f.on, input);
        const pilots = [...new Set(booked.flatMap((b) => (b.userId ? [b.userId] : [])))];
        gaps.push({
          start: last.tachEnd,
          end: f.tachStart,
          hours,
          finding: finding(
            {
              tone,
              on: f.on,
              title,
              sub: `${from} to ${to}${hobbs > 0 ? `. Hobbs jumps ${hobbs.toFixed(1)} too.` : ""}`,
              chip: `${tach(hours)} hr`,
              heading: `${tach(hours)} hours not logged`,
              intro: "Between these two flights",
              rows,
              booked: booked.map((b) => b.label),
              gap: {
                day: clubDateKey(f.on),
                tachStart: last.tachEnd,
                tachEnd: f.tachStart,
                hobbsStart: hobbs > 0 ? last.hobbsEnd : null,
                hobbsEnd: hobbs > 0 ? f.hobbsStart : null,
                pilotId: pilots.length === 1 ? pilots[0] : null,
              },
              keys: [`tach-gap:${last.id}:${f.id}:${from}:${to}`],
            },
            oks
          ),
        });
      } else if (hours < 0) {
        others.push(
          finding(
            {
              tone,
              on: f.on > last.on ? f.on : last.on,
              title,
              sub: `Ended at ${from}, next started at ${to}`,
              chip: "Overlap",
              heading: `${tach(-hours)} hours logged twice`,
              intro: "These two flights overlap",
              rows,
              keys: [`tach-overlap:${last.id}:${f.id}:${from}:${to}`],
            },
            oks
          )
        );
      }
    }
    if (f.tachEnd == null) last = null;
    else if (last?.tachEnd == null || f.tachEnd > last.tachEnd) last = f;
  }
  return { gaps, others };
}

function tachCard(
  checks: ReturnType<typeof checkTach>,
  flights: AuditFlight[],
  inRange: (on: Date) => boolean
): AuditReport["tach"] {
  const gaps = checks.gaps.filter((g) => inRange(g.finding.on));
  const open = gaps.filter((g) => g.finding.okBy === null);
  const findings = [...gaps.map((g) => g.finding), ...checks.others.filter((f) => inRange(f.on))];
  const hours = sum(flights, flownHours);
  const flown = `${hours < 10 ? round(hours, 1) : Math.round(hours)} hours, ${count(flights.length, "flight")}`;

  const spans = flights
    .flatMap((f) =>
      f.tachStart != null && f.tachEnd != null && f.tachEnd > f.tachStart
        ? [{ start: f.tachStart, end: f.tachEnd, on: f.on }]
        : []
    )
    .sort((a, b) => a.start - b.start);
  const ends = spans.reduce((top, s) => (s.end > top.end ? s : top), spans[0]);
  const starts = Math.min(spans[0]?.start ?? 0, ...gaps.map((g) => g.start));

  return {
    figure: flights.length === 0 ? null : open.length === 0 ? "0" : tach(sum(open, (g) => g.hours)),
    unit: flights.length === 0 ? "No flights yet" : "hours not logged",
    note:
      flights.length === 0
        ? ""
        : open.length === 0
          ? `No gaps in ${flown}`
          : `${count(open.length, "gap")} in ${flown}`,
    strip:
      spans.length === 0
        ? null
        : {
            from: { tach: starts, day: auditDay(spans[0].on) },
            to: { tach: ends.end, day: auditDay(ends.on) },
            flights: spans.map(({ start, end }) => ({ start, end })),
            gaps: gaps.map((g) => ({
              start: g.start,
              end: g.end,
              hours: g.hours,
              findingId: g.finding.id,
              ok: g.finding.okBy !== null,
            })),
          },
    ...split(findings.sort(byUrgency)),
  };
}

// --- fuel --------------------------------------------------------------------

interface Fuelling {
  id: string;
  userId: string;
  who: string;
  on: Date;
  gal: number | null;
  cents: number | null;
  source: "flight" | "servicing";
}

function fuellings(input: AuditInput): Fuelling[] {
  const of = (source: Fuelling["source"]) => (r: AuditFlight | AuditFill) => ({
    id: r.id,
    userId: r.userId,
    who: r.who,
    on: r.on,
    gal: r.fuelGal != null && r.fuelGal > 0 ? r.fuelGal : null,
    cents: r.fuelCents != null && r.fuelCents > 0 ? r.fuelCents : null,
    source,
  });
  return [...input.flights.map(of("flight")), ...input.fills.map(of("servicing"))]
    .filter((f) => f.gal != null || f.cents != null)
    .sort((a, b) => a.on.getTime() - b.on.getTime());
}

function median(values: number[]): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

const daysApart = (a: Date, b: Date) =>
  Math.abs(Date.parse(clubDateKey(a)) - Date.parse(clubDateKey(b))) / 86_400_000;

/** The same fill-up typed twice: after the flight, and again in Add Fuel. */
function sameFuelling(a: Fuelling, b: Fuelling): boolean {
  if (a.source === b.source || a.userId !== b.userId || daysApart(a.on, b.on) > 1) return false;
  const agree = (x: number | null, y: number | null) => x == null || y == null || x === y;
  const oneInCommon =
    (a.gal != null && a.gal === b.gal) || (a.cents != null && a.cents === b.cents);
  return oneInCommon && agree(a.gal, b.gal) && agree(a.cents, b.cents);
}

function fuellingRow(f: Fuelling): AuditRow {
  return {
    title: `${auditDay(f.on)}, ${first(f.who)}`,
    sub: f.source === "flight" ? "On the flight" : "In Add Fuel",
    value: f.cents == null ? "No cost" : formatMoney(f.cents),
    valueSub: f.gal == null ? "No gallons" : `${gallons(f.gal)} gal`,
    flightId: f.source === "flight" ? f.id : undefined,
  };
}

function checkFuel(all: Fuelling[], oks: OkBook) {
  const usual = median(all.flatMap((f) => (f.gal && f.cents ? [f.cents / f.gal] : [])));
  const findings: Dated[] = [];
  const repeats = new Set<Fuelling>();

  for (const f of all) {
    if (repeats.has(f)) continue;
    const twin = all.find((o) => o !== f && !repeats.has(o) && sameFuelling(f, o));
    if (twin) {
      repeats.add(f.gal == null || f.cents == null ? f : twin);
      const pair = f.source === "flight" ? [f, twin] : [twin, f];
      const gal = f.gal ?? twin.gal;
      const amount = gal != null ? `${gallons(gal)} gal` : formatMoney((f.cents ?? twin.cents)!);
      findings.push(
        finding(
          {
            tone: "amber",
            on: pair[0].on,
            title: `${auditDay(pair[0].on)}, ${first(f.who)}`,
            sub: `${amount} on the flight and again in Add Fuel`,
            chip: "Twice",
            heading: "Same fuel, logged twice",
            intro: "Counted once here",
            rows: pair.map(fuellingRow),
            keys: [`fuel-twice:${pair[0].id}:${pair[1].id}`],
          },
          oks
        )
      );
    }
  }

  const counted = all.filter((f) => !repeats.has(f));
  for (const f of counted) {
    if (!f.gal || !f.cents || usual == null) continue;
    const price = f.cents / f.gal;
    const off = Math.abs(price / usual - 1);
    if (off <= PRICE_AMBER) continue;
    const perGallon = `${formatMoney(Math.round(price))}/gal`;
    // Gallons that look like a price per gallon went in the wrong box.
    const hint =
      Math.abs(f.gal * 100 - usual) < MISTYPED_CENTS
        ? "Price typed as gallons?"
        : `Usual is ${formatMoney(Math.round(usual))}.`;
    findings.push(
      finding(
        {
          tone: off > PRICE_RED ? "red" : "amber",
          on: f.on,
          title: `${auditDay(f.on)}, ${first(f.who)}`,
          sub: `${gallons(f.gal)} gal for ${formatMoney(f.cents)}. ${hint}`,
          chip: perGallon,
          heading: `${formatMoney(Math.round(price))} a gallon`,
          intro: `The club’s usual is ${formatMoney(Math.round(usual))}`,
          rows: [fuellingRow(f)],
          keys: [`fuel-price:${f.id}:${f.gal}:${f.cents}`],
        },
        oks
      )
    );
  }
  return { counted, usual, findings };
}

function noGallons(items: Fuelling[], oks: OkBook): Dated[] {
  return grouped(items, (f) => `fuel-nogal:${f.id}:${f.cents}`, oks, (group) => {
    const total = formatMoney(sum(group, (f) => f.cents ?? 0));
    const names = new Map<string, number>();
    for (const f of group) names.set(first(f.who), (names.get(first(f.who)) ?? 0) + 1);
    const [name, most] = [...names].sort((a, b) => b[1] - a[1])[0];
    const whose =
      names.size === 1
        ? group.length === 1
          ? `, ${name}, ${auditDay(group[0].on)}`
          : `, all ${name}’s`
        : most > group.length / 2
          ? ` in all. ${most} are ${name}’s.`
          : " in all";
    return finding(
      {
        tone: "amber",
        on: group[group.length - 1].on,
        title: `${count(group.length, "fill-up")} with no gallons`,
        sub: `${total}${whose}`,
        chip: "No gallons",
        heading: `${count(group.length, "fill-up")} with no gallons`,
        intro: "Gallons are worked out from the cost",
        rows: [...group].reverse().map(fuellingRow),
        keys: group.map((f) => `fuel-nogal:${f.id}:${f.cents}`),
      },
      oks
    );
  });
}

interface Month {
  period: string;
  flights: AuditFlight[];
  hours: number;
}

function monthsOf(flights: AuditFlight[], periods: string[]): Month[] {
  const months = periods.map((period) => {
    const mine = flights.filter((f) => periodOf(f.on) === period);
    return { period, flights: mine, hours: sum(mine, flownHours) };
  });
  // The club's first few days aren't a month worth a bar.
  while (months.length > 1 && months[0].hours < MIN_HOURS_FOR_BAR) months.shift();
  return months.slice(-MAX_BARS);
}

/** "in December", "since August" */
function overMonths(months: Month[]): string {
  const from = monthName(months[0].period, "long");
  return months.length === 1 ? `in ${from}` : `since ${from}`;
}

function fuelCard(
  checks: ReturnType<typeof checkFuel>,
  months: Month[],
  inRange: (on: Date) => boolean,
  oks: OkBook,
  thisPeriod: string
): AuditReport["fuel"] {
  const { counted, usual } = checks;
  const worked = (f: Fuelling) => (f.gal != null ? 0 : usual ? (f.cents ?? 0) / usual : 0);
  const findings = checks.findings.filter((f) => inRange(f.on));

  const totals = months.map((m) => {
    const mine = counted.filter((f) => periodOf(f.on) === m.period);
    const logged = sum(mine, (f) => f.gal ?? 0);
    const cents = sum(mine, (f) => f.cents ?? (f.gal ?? 0) * (usual ?? 0));
    return { ...m, logged, gal: logged + sum(mine, worked), cents };
  });

  const bars = totals.map((m): AuditBar => {
    const label = monthName(m.period, "short");
    if (m.hours < MIN_HOURS_FOR_BAR) {
      return { label, value: null, logged: null, empty: "Too few hours" };
    }
    if (m.gal === 0) return { label, value: null, logged: null, empty: "None logged" };
    return {
      label,
      value: round(m.gal / m.hours, 1),
      logged: round(m.logged / m.hours, 1),
      empty: null,
    };
  });

  for (const m of totals) {
    // This month's last fill-up may not have happened yet.
    if (m.period === thisPeriod || m.hours < MIN_HOURS_TO_JUDGE_FUEL) continue;
    const rate = round(m.gal / m.hours, 1);
    if (rate >= USUAL_GPH.low && rate <= USUAL_GPH.high) continue;
    const name = monthName(m.period, "long");
    findings.push(
      finding(
        {
          tone: "amber",
          on: new Date(`${m.period}-28T20:00:00Z`),
          title: `${name}, ${rate} gal per tach hour`,
          sub: `Usual is ${USUAL_GPH.low} to ${USUAL_GPH.high}. ${
            rate < USUAL_GPH.low ? "Fuel not logged?" : "Flights not logged?"
          }`,
          chip: rate < USUAL_GPH.low ? "Low" : "High",
          heading: `${rate} gal per tach hour`,
          intro: `${name}: ${Math.round(m.gal)} gal over ${Math.round(m.hours)} tach hours`,
          rows: counted
            .filter((f) => periodOf(f.on) === m.period)
            .reverse()
            .map(fuellingRow),
          keys: [`fuel-month:${m.period}:${rate}`],
        },
        oks
      )
    );
  }

  const hours = sum(totals, (m) => m.hours);
  const gal = sum(totals, (m) => m.gal);
  const known = hours >= MIN_HOURS_FOR_BAR && gal > 0;
  const dollars = Math.round(sum(totals, (m) => m.cents) / hours / 100);
  const missing = counted.filter((f) => f.gal == null && inRange(f.on));
  return {
    figure: known ? (gal / hours).toFixed(1) : null,
    unit: known ? "gal per tach hour" : "Not enough flying yet",
    note: known ? `$${dollars} of fuel per tach hour ${overMonths(months)}` : "",
    bars: known ? bars : [],
    ...split([...findings.sort(byUrgency), ...noGallons(missing, oks)]),
  };
}

// --- oil ---------------------------------------------------------------------

function oilCard(
  input: AuditInput,
  flights: AuditFlight[],
  months: Month[],
  oks: OkBook
): AuditReport["oil"] {
  const pours = [...input.flights, ...input.fills].filter((r) => (r.oilAdded ?? 0) > 0);
  const byMonth = months.map((m) => {
    const quarts = sum(
      pours.filter((r) => periodOf(r.on) === m.period),
      (r) => r.oilAdded ?? 0
    );
    const enough = m.hours >= MIN_HOURS_FOR_BAR;
    return { ...m, quarts, rate: enough && quarts > 0 ? round(m.hours / quarts, 1) : null };
  });
  const bars = byMonth.map(
    (m): AuditBar => ({
      label: monthName(m.period, "short"),
      value: m.rate,
      logged: null,
      empty: m.rate != null ? null : m.quarts === 0 ? "None logged" : "Too few hours",
    })
  );
  const measured = byMonth.filter((m) => m.rate != null);
  const latest = measured[measured.length - 1];
  const findings: Dated[] = [];

  const trend = measured.filter((m) => m.hours >= MIN_HOURS_FOR_OIL_TREND).slice(-3);
  if (trend.length === 3 && trend[0].rate! > trend[1].rate! && trend[1].rate! > trend[2].rate!) {
    const [from, , to] = trend;
    findings.push(
      finding(
        {
          tone: "amber",
          on: input.now,
          title: "More oil added each month",
          sub: `${from.rate} hours a quart in ${monthName(from.period, "long")}, ${to.rate} ${
            to === byMonth[byMonth.length - 1] ? "now" : `in ${monthName(to.period, "long")}`
          }`,
          chip: "Rising",
          heading: "More oil added each month",
          intro: "Tach hours flown for each quart",
          rows: [...trend].reverse().map((m) => ({
            title: monthName(m.period, "long"),
            sub: `${round(m.quarts, 1)} qt over ${Math.round(m.hours)} tach hours`,
            value: `${m.rate} hr`,
          })),
          keys: [`oil-rising:${to.period}`],
        },
        oks
      )
    );
  }

  // Before anybody logged oil, a blank box says nothing about the flight.
  const since = pours.map((r) => clubDateKey(r.on)).sort()[0];
  const asked = since ? flights.filter((f) => clubDateKey(f.on) >= since) : [];
  const blank = asked.filter((f) => f.oilAdded == null);
  findings.push(
    ...grouped(blank, (f) => `oil-blank:${f.id}`, oks, (group) => {
      const per = new Map<string, number>();
      for (const f of group) per.set(periodOf(f.on), (per.get(periodOf(f.on)) ?? 0) + 1);
      const said = [...per].sort((a, b) => a[0].localeCompare(b[0]));
      const say = ([period, n]: [string, number]) => `${n} in ${monthName(period, "long")}`;
      const spread = said.length > 1 ? `. ${say(said[0])}, ${say(said[said.length - 1])}.` : "";
      const title = `${count(group.length, "flight")} left oil blank`;
      return finding(
        {
          tone: "amber",
          on: new Date(0),
          title,
          sub: `Out of ${asked.length}${spread}`,
          chip: "Blank",
          heading: title,
          intro: "Nobody said how much oil went in, even none",
          rows: [...group]
            .sort((a, b) => b.on.getTime() - a.on.getTime())
            .map((f) => ({
              title: `${auditDay(f.on)}, ${first(f.who)}`,
              sub: "Oil added left blank",
              value: `${round(flownHours(f), 1)} hr`,
              flightId: f.id,
            })),
          keys: group.map((f) => `oil-blank:${f.id}`),
        },
        oks
      );
    })
  );

  const dip = input.dipstick;
  if (dip) {
    const engine = dip.hot == null ? "" : dip.hot ? ", hot" : ", cold";
    findings.push(
      finding(
        {
          tone:
            dip.quarts >= OIL_LEVEL.addOil ? "green" : dip.quarts >= OIL_LEVEL.minimum ? "amber" : "red",
          on: dip.on,
          title: `Dipstick on ${auditDay(dip.on)}`,
          sub: `${first(dip.who)}${engine}. Add oil below ${OIL_LEVEL.addOil}.`,
          chip: `${dip.quarts} qt`,
          heading: `${dip.quarts} quarts on the dipstick`,
          intro: `The newest reading. Don’t fly below ${OIL_LEVEL.minimum}.`,
          rows: [
            {
              title: first(dip.who),
              sub: `${auditDay(dip.on)}${dip.flightId ? ", on the flight" : ", on the preflight"}`,
              value: `${dip.quarts} qt`,
              valueSub: dip.hot == null ? undefined : dip.hot ? "Hot" : "Cold",
              flightId: dip.flightId ?? undefined,
            },
          ],
          keys: [],
        },
        oks
      )
    );
  }

  return {
    figure: latest ? latest.rate!.toFixed(1) : null,
    unit: latest ? "tach hours per quart" : "No oil logged yet",
    note: latest ? `${monthName(latest.period, "long")}. A shorter bar means more oil burned.` : "",
    bars: latest ? bars : [],
    ...split(findings),
  };
}

// --- the whole thing -----------------------------------------------------------

/** All three ranges at once: they share every check, and switching is instant. */
export function auditReports(input: AuditInput): AuditReports {
  const oks: OkBook = new Map(input.oks.map((o) => [o.key, o]));
  const thisPeriod = periodOf(input.now);
  const firstPeriod = input.flights.map((f) => periodOf(f.on)).sort()[0] ?? thisPeriod;
  const tachChecks = checkTach(input, oks);
  const fuelChecks = checkFuel(fuellings(input), oks);

  const report = (from: string): AuditReport => {
    const inRange = (on: Date) => periodOf(on) >= from;
    const flights = input.flights.filter((f) => inRange(f.on));
    const months = monthsOf(flights, periodsBetween(from, thisPeriod));
    return {
      tach: tachCard(tachChecks, flights, inRange),
      fuel: fuelCard(fuelChecks, months, inRange, oks, thisPeriod),
      oil: oilCard(input, flights, months, oks),
    };
  };
  return {
    month: report(thisPeriod),
    quarter: report(shift(thisPeriod, -2)),
    all: report(firstPeriod < thisPeriod ? firstPeriod : thisPeriod),
  };
}

const MAX_KEYS = 2000;
const MAX_KEY_CHARS = 200;

/** The keys a Mark OK (or its undo) names, or null when they aren't any. */
export function auditKeysFromBody(body: unknown): string[] | null {
  const keys = (body as { keys?: unknown } | null)?.keys;
  if (!Array.isArray(keys) || keys.length === 0 || keys.length > MAX_KEYS) return null;
  const valid = keys.every((k) => typeof k === "string" && k.length > 0 && k.length <= MAX_KEY_CHARS);
  return valid ? [...new Set(keys as string[])] : null;
}
