import { describe, expect, it } from "vitest";
import {
  UNKNOWN_AIRPORT,
  landingReport,
  landingsOf,
  type LandingReportFlight,
} from "@/lib/landingReport";
import { landingReportSheet } from "@/lib/exports";
import { landingAirportsFromBody } from "@/lib/landingAirports";

function flight(over: Partial<LandingReportFlight> = {}): LandingReportFlight {
  return {
    flownOn: new Date(2026, 9, 12, 12),
    landingAirports: [],
    route: null,
    landingFeeCents: null,
    ...over,
  };
}

describe("landingsOf", () => {
  it("counts every listed landing, repeats included", () => {
    expect(landingsOf(flight({ landingAirports: ["KSMO", "KTOA", "KSMO", "KTOA"] }))).toEqual([
      "KSMO",
      "KTOA",
      "KSMO",
      "KTOA",
    ]);
    expect(landingsOf(flight({ landingAirports: ["KTOA", "KTOA", "KTOA"] }))).toHaveLength(3);
  });

  // A Landed-at list is landings only (the box shows "KTOA →" in front), so
  // nothing in it is dropped.
  it("keeps a listed KTOA first as a landing", () => {
    expect(landingsOf(flight({ landingAirports: ["KTOA", "KLGB", "KTOA"] }))).toHaveLength(3);
  });

  // Dylan, 2026-12-07: every flight starts at KTOA, so an old route's leading
  // KTOA is the departure — "KTOA → KLGB → KTOA" is two landings.
  it("reads an unlisted entry's route as its landings, minus the departure", () => {
    expect(landingsOf(flight({ route: "KTOA->KLGB->KTOA" }))).toEqual(["KLGB", "KTOA"]);
    expect(landingsOf(flight({ route: "Ktoa KLGB" }))).toEqual(["KLGB"]);
  });

  it("never invents an airport: nothing logged is nothing counted", () => {
    expect(landingsOf(flight())).toEqual([]);
    expect(landingsOf(flight({ route: "practice maneuvers" }))).toEqual([]);
  });

  it("prefers the list to the route", () => {
    expect(landingsOf(flight({ landingAirports: ["KSMO"], route: "KTOA KCMA" }))).toEqual(["KSMO"]);
  });
});

describe("landingReport", () => {
  const october = (day: number) => new Date(2026, 9, day, 12);
  const november = (day: number) => new Date(2026, 10, day, 12);

  const report = landingReport([
    flight({ flownOn: october(3), landingAirports: ["KTOA", "KSMO", "KTOA"], landingFeeCents: 600 }),
    flight({ flownOn: october(10), landingAirports: Array(6).fill("KTOA") }),
    flight({ flownOn: october(20), route: "KTOA -> KLGB -> KTOA" }),
    flight({ flownOn: october(25) }),
    flight({ flownOn: november(1), landingAirports: ["KCMA"] }),
  ]);

  it("lists months newest first", () => {
    expect(report.map((m) => m.period)).toEqual(["2026-11", "2026-10"]);
  });

  it("adds a month up by airport, busiest first", () => {
    const oct = report[1];
    expect(oct.airports.map((a) => a.airport)).toEqual(["KTOA", "KLGB", "KSMO"]);
    // The old route's leading KTOA is its departure, not a landing.
    expect(oct.airports[0]).toEqual({ airport: "KTOA", landings: 9, flights: 3, feeCents: 600 });
    expect(oct.airports[1]).toMatchObject({ landings: 1, flights: 1, feeCents: 0 });
  });

  it("counts a flight once in the month's total, and skips one that logged nowhere", () => {
    expect(report[1]).toMatchObject({ landings: 11, flights: 3, feeCents: 600 });
  });

  it("charges a fee to the field the flight ended at", () => {
    const [nov] = landingReport([
      flight({ flownOn: november(2), landingAirports: ["KSMO", "KCMA"], landingFeeCents: 1500 }),
    ]);
    expect(nov.airports.find((a) => a.airport === "KCMA")?.feeCents).toBe(1500);
    expect(nov.airports.find((a) => a.airport === "KSMO")?.feeCents).toBe(0);
  });

  it("files a fee from a flight that logged no airport under 'Not recorded', last", () => {
    const [month] = landingReport([
      flight({ landingFeeCents: 600 }),
      flight({ landingAirports: ["KTOA"] }),
    ]);
    expect(month.airports.map((a) => a.airport)).toEqual(["KTOA", UNKNOWN_AIRPORT]);
    expect(month.airports[1]).toMatchObject({ landings: 0, feeCents: 600 });
  });

  it("is empty with no flights", () => {
    expect(landingReport([])).toEqual([]);
  });
});

describe("landingReportSheet", () => {
  it("writes one row per month and airport, oldest month first, fees in dollars", () => {
    const sheet = landingReportSheet(
      landingReport([
        flight({ flownOn: new Date(2026, 10, 1, 12), landingAirports: ["KCMA"] }),
        flight({ flownOn: new Date(2026, 9, 3, 12), landingAirports: ["KTOA", "KTOA"], landingFeeCents: 600 }),
      ])
    );
    expect(sheet.rows[0]).toEqual(["Month", "Airport", "Landings", "Flights", "Landing fees recorded"]);
    expect(sheet.rows.slice(1)).toEqual([
      ["October 2026", "KTOA", 2, 1, 6],
      ["November 2026", "KCMA", 1, 1, 0],
    ]);
  });
});

describe("landingAirportsFromBody", () => {
  it("takes a list or a line, and stores them the same way", () => {
    expect(landingAirportsFromBody(["ktoa", "KSMO"])).toEqual({ codes: ["KTOA", "KSMO"] });
    expect(landingAirportsFromBody("ktoa → ksmo")).toEqual({ codes: ["KTOA", "KSMO"] });
  });

  it("reads nothing as an empty list", () => {
    expect(landingAirportsFromBody(undefined)).toEqual({ codes: [] });
    expect(landingAirportsFromBody(null)).toEqual({ codes: [] });
    expect(landingAirportsFromBody([])).toEqual({ codes: [] });
  });

  it("refuses a token that isn't an airport, naming it", () => {
    const result = landingAirportsFromBody(["KTOA", "practice area"]);
    expect("error" in result && result.error).toMatch(/PRACTICE/);
    expect("error" in landingAirportsFromBody([1, 2])).toBe(true);
  });
});
