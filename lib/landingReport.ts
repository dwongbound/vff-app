// How many landings the club made at each airport, month by month.
//
// It exists for one job: claiming landing fees back. Whoever reimburses the
// club wants "in October we landed at KTOA 41 times and at KSMO twice", so the
// report is a month × airport table of landings, plus the flights that made
// them and the fees pilots recorded, and it exports as the spreadsheet that
// goes with the claim.
//
// Where each landing was comes from what the pilot LOGGED, and nothing else
// (Dylan, 2026-12-07: "don't do assumed, just do it based off what people
// have logged"). `Flight.landingAirports` first — one entry per landing,
// KTOA → KSMO → KTOA being three landings at two fields. An entry that predates
// that list is read off the ROUTE its pilot typed, exactly as if it had been
// typed into Landed at — Dylan: "that's the same thing as landed at" — so
// "KTOA -> KLGB -> KTOA" is three landings, KTOA twice. An entry with neither says nowhere, so it adds nothing here: the
// report never puts a landing at an airport nobody wrote down.
import { parseLandingAirports, withoutDeparture } from "./landingAirports";
import { periodOf, type Period } from "./finance";

/** The columns of one flight this report reads. */
export interface LandingReportFlight {
  /** The calendar day flown (local midnight / midday — see `periodOf`). */
  flownOn: Date | string;
  /** One entry per landing, in order; empty when the pilot didn't say. */
  landingAirports: string[];
  /** The route as the pilot typed it, read when there's no list. */
  route: string | null;
  /** What the pilot recorded paying to land, in cents. Null = nothing recorded. */
  landingFeeCents: number | null;
}

/** One airport's line inside a month. */
export interface AirportLandings {
  airport: string;
  /** Every landing logged here. */
  landings: number;
  /** Flights that landed here at least once. */
  flights: number;
  /** Landing fees recorded on flights that ENDED here, in cents. */
  feeCents: number;
}

/** One month of the report. */
export interface LandingMonth {
  period: Period;
  /** Busiest airport first, then alphabetical. */
  airports: AirportLandings[];
  landings: number;
  flights: number;
  feeCents: number;
}

/** Where a fee goes when its flight logged no airport at all. */
export const UNKNOWN_AIRPORT = "Not recorded";

/** An airport identifier, loosely — the same shape the Landed-at box takes. */
const IDENTIFIER = /^[A-Z0-9]{3,5}$/;

/**
 * Where one flight's landings were, one airport per landing, from what the
 * pilot logged: the Landed-at list, else every airport in the route, read
 * the same way except that a route's leading KTOA was where the flight left
 * from (`withoutDeparture`). Anything in a route that isn't an identifier is skipped. Nothing logged ⇒ no landings here.
 */
export function landingsOf(flight: LandingReportFlight): string[] {
  if (flight.landingAirports.length > 0) return flight.landingAirports;
  const codes = parseLandingAirports(flight.route ?? "").codes.filter((code) =>
    IDENTIFIER.test(code)
  );
  return withoutDeparture(codes);
}

/**
 * The report: every month that has a landing or a fee in it, newest first.
 */
export function landingReport(flights: LandingReportFlight[]): LandingMonth[] {
  const months = new Map<Period, Map<string, AirportLandings>>();

  /** The airport's line in a month, made on first use. */
  function lineFor(period: Period, airport: string): AirportLandings {
    let month = months.get(period);
    if (!month) {
      month = new Map();
      months.set(period, month);
    }
    let line = month.get(airport);
    if (!line) {
      line = { airport, landings: 0, flights: 0, feeCents: 0 };
      month.set(airport, line);
    }
    return line;
  }

  for (const flight of flights) {
    const period = periodOf(new Date(flight.flownOn));
    const seen = new Set<string>();
    const airports = landingsOf(flight);
    for (const airport of airports) {
      const line = lineFor(period, airport);
      line.landings += 1;
      if (!seen.has(airport)) {
        line.flights += 1;
        seen.add(airport);
      }
    }
    // The fee box sits beside the arrival field and is prefilled from it
    // (lib/landingFees.ts), so a fee belongs to the last field landed at.
    if (flight.landingFeeCents != null && flight.landingFeeCents > 0) {
      const last = airports[airports.length - 1] ?? UNKNOWN_AIRPORT;
      lineFor(period, last).feeCents += flight.landingFeeCents;
    }
  }

  // Flight count for the month as a whole: a flight that landed at two
  // airports is one flight, so it can't be the sum of the airport lines.
  const flightsPerMonth = new Map<Period, number>();
  for (const flight of flights) {
    if (landingsOf(flight).length === 0) continue;
    const period = periodOf(new Date(flight.flownOn));
    flightsPerMonth.set(period, (flightsPerMonth.get(period) ?? 0) + 1);
  }

  return [...months.entries()]
    .sort(([a], [b]) => (a < b ? 1 : a > b ? -1 : 0))
    .map(([period, lines]) => {
      const airports = [...lines.values()].sort(byBusiest);
      return {
        period,
        airports,
        landings: sum(airports, (line) => line.landings),
        flights: flightsPerMonth.get(period) ?? 0,
        feeCents: sum(airports, (line) => line.feeCents),
      };
    });
}

/** Most landings first; ties alphabetical, with "Not recorded" always last. */
function byBusiest(a: AirportLandings, b: AirportLandings): number {
  if (a.airport === UNKNOWN_AIRPORT) return 1;
  if (b.airport === UNKNOWN_AIRPORT) return -1;
  if (a.landings !== b.landings) return b.landings - a.landings;
  return a.airport.localeCompare(b.airport);
}

/** Adds up one number off each line. */
function sum<T>(rows: T[], pick: (row: T) => number): number {
  return rows.reduce((total, row) => total + pick(row), 0);
}
