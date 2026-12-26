// The oil LEVEL: what the dipstick read, and whether the engine was hot or
// cold when it was read (Dylan, 2026-12-26).
//
// Not to be confused with oil ADDED (`oilAddedQts`, lib/oilReport.ts), which is
// what somebody poured in. The temperature matters because a warm engine still
// has oil up in it that hasn't drained back to the sump, so the same oil reads
// lower on the stick just after a flight than it does the next morning.
//
// Two places record it: the preflight card's oil item (`Checkout.oilQuarts`)
// and Quick Log (`Flight.oilQuarts`). `oilHot` beside each is null when there's
// no reading, or on a reading from before anybody was asked.

/** The airplane's own card: "Oil — minimum 4 quarts". */
export const OIL_MINIMUM_QTS = 4;

/** "cold" / "hot", or null when nobody said. */
export function engineWord(hot: boolean | null | undefined): "hot" | "cold" | null {
  if (hot == null) return null;
  return hot ? "hot" : "cold";
}

/** "6 qt, cold engine", or just "6 qt" when the temperature wasn't recorded. */
export function formatOilLevel(quarts: number, hot: boolean | null | undefined): string {
  const word = engineWord(hot);
  return word ? `${quarts} qt, ${word} engine` : `${quarts} qt`;
}

/** The two columns, as stored. */
export interface OilLevel {
  oilQuarts: number | null;
  oilHot: boolean | null;
}

/**
 * A request body's reading → the two columns, or why not. The temperature
 * belongs to a reading: with none it's null, and with one it's COLD unless the
 * pilot said hot.
 */
export function oilLevelFromBody(body: {
  oilQuarts?: unknown;
  oilHot?: unknown;
}): OilLevel | { error: string } {
  const raw = body.oilQuarts;
  if (raw == null || raw === "") return { oilQuarts: null, oilHot: null };
  const quarts = Number(raw);
  if (!Number.isFinite(quarts) || quarts < 0) {
    return { error: "The oil reading has to be a number of quarts, 0 or more." };
  }
  return { oilQuarts: quarts, oilHot: body.oilHot === true };
}

/** One dipstick reading, wherever it was recorded. */
export interface OilReading {
  quarts: number;
  hot: boolean | null;
  who: string;
  /** ISO. */
  at: string;
  source: "preflight" | "flight";
}

interface PreflightReading extends OilLevel {
  createdAt: string;
  user: { name: string };
}

interface FlightReading extends OilLevel {
  flownOn: string;
  filedAt: string | null;
  endedAt: string | null;
  pilot: { name: string };
}

/**
 * When a flight's reading was taken: when it ended, else when it was filed,
 * but never later than the day it was flown. A flight logged a week late must
 * not outrank this morning's preflight.
 */
function flightReadingAt(flight: FlightReading): string {
  if (flight.endedAt) return flight.endedAt;
  const endOfDay = new Date(flight.flownOn);
  endOfDay.setHours(23, 59, 59, 999);
  const filed = flight.filedAt ? new Date(flight.filedAt) : endOfDay;
  return (filed < endOfDay ? filed : endOfDay).toISOString();
}

/** The newest dipstick reading across preflight walks and logged flights. */
export function latestOilReading(
  preflights: PreflightReading[],
  flights: FlightReading[]
): OilReading | null {
  const readings: OilReading[] = [];
  for (const p of preflights) {
    if (p.oilQuarts == null) continue;
    readings.push({
      quarts: p.oilQuarts,
      hot: p.oilHot ?? null,
      who: p.user.name,
      at: p.createdAt,
      source: "preflight",
    });
  }
  for (const f of flights) {
    if (f.oilQuarts == null) continue;
    readings.push({
      quarts: f.oilQuarts,
      hot: f.oilHot ?? null,
      who: f.pilot.name,
      at: flightReadingAt(f),
      source: "flight",
    });
  }
  return readings.reduce<OilReading | null>(
    (best, r) => (!best || new Date(r.at) > new Date(best.at) ? r : best),
    null
  );
}
