import { describe, expect, it } from "vitest";
import {
  auditDays,
  auditKeysFromBody,
  auditReports,
  type AuditBooking,
  type AuditFill,
  type AuditFlight,
  type AuditInput,
} from "@/lib/audit";

/** Noon Pacific, the way a flight's day is stored. */
const day = (md: string) => new Date(`2026-${md}T12:00:00-08:00`);

let n = 0;
function flight(on: string, start: number | null, end: number | null, more: Partial<AuditFlight> = {}): AuditFlight {
  return {
    id: `f${++n}`,
    userId: "alex",
    who: "Alex Rivera",
    on: day(on),
    tachStart: start,
    tachEnd: end,
    hobbsStart: null,
    hobbsEnd: null,
    fuelGal: null,
    fuelCents: null,
    oilAdded: 0,
    creditGone: false,
    ...more,
  };
}

const fill = (on: string, more: Partial<AuditFill>): AuditFill => ({
  id: `s${++n}`,
  userId: "alex",
  who: "Alex Rivera",
  on: day(on),
  fuelGal: null,
  fuelCents: null,
  oilAdded: null,
  creditGone: false,
  ...more,
});

const booking = (more: Partial<AuditBooking>): AuditBooking => ({
  userId: "sam",
  who: "Sam Okafor",
  title: null,
  purpose: "TRAINING",
  startsAt: new Date("2026-12-04T08:00:00-08:00"),
  endsAt: new Date("2026-12-04T10:30:00-08:00"),
  allDay: false,
  flown: false,
  ...more,
});

const audit = (input: Partial<AuditInput>) =>
  auditReports({
    flights: [],
    fills: [],
    bookings: [],
    dipstick: null,
    oks: [],
    now: new Date("2026-12-31T12:00:00-08:00"),
    ...input,
  });

describe("tach", () => {
  const jo = { userId: "jo", who: "Jo Park" };

  it("has nothing to say when every flight starts where the last ended", () => {
    const { tach } = audit({ flights: [flight("12-01", 100, 101.1), flight("12-02", 101.1, 102)] }).all;
    expect(tach.figure).toBe("0");
    expect(tach.note).toBe("No gaps in 2 hours, 2 flights");
    expect(tach.findings).toEqual([]);
  });

  it("finds the hours between two flights, whatever order they were filed in", () => {
    const later = flight("12-05", 101.21, 102, { ...jo, hobbsStart: 50.2 });
    const { tach } = audit({ flights: [later, flight("12-03", 100, 101, { hobbsEnd: 50 })] }).all;
    expect(tach.figure).toBe("0.21");
    expect(tach.findings).toHaveLength(1);
    expect(tach.findings[0]).toMatchObject({
      tone: "red",
      title: "Dec 3 to 5, Alex then Jo",
      sub: "101.00 to 101.21. Hobbs jumps 0.2 too.",
      chip: "0.21 hr",
      gap: { day: "2026-12-05", tachStart: 101, tachEnd: 101.21, hobbsStart: 50, hobbsEnd: 50.2 },
    });
    expect(tach.strip?.gaps).toMatchObject([{ start: 101, end: 101.21, ok: false }]);
  });

  it("is only amber for a few hundredths", () => {
    const { tach } = audit({ flights: [flight("12-03", 100, 101), flight("12-05", 101.07, 102)] }).all;
    expect(tach.findings[0]).toMatchObject({ tone: "amber", chip: "0.07 hr" });
  });

  it("names a booking in the gap that nobody logged, and who to file it for", () => {
    const flights = [flight("12-03", 100, 101), flight("12-04", 101.5, 102, jo)];
    const bookings = [
      booking({}),
      booking({ userId: "jo", who: "Jo Park" }), // they did log theirs
      booking({ flown: true }),
    ];
    const [gap] = audit({ flights, bookings }).all.tach.findings;
    expect(gap.booked).toEqual(["Sam’s lesson, Dec 4, 8:00 to 10:30 AM"]);
    expect(gap.gap?.pilotId).toBe("sam");
  });

  it("flags an overlap and a missing reading, and doesn't guess past one", () => {
    const { tach } = audit({
      flights: [flight("12-01", 100, 101), flight("12-02", 100.8, 102), flight("12-03", 102, null), flight("12-04", 104, 105)],
    }).all;
    expect(tach.findings.map((f) => f.chip).sort()).toEqual(["No tach", "Overlap"]);
    expect(tach.figure).toBe("0");
  });

  it("dates a gap by the flight after it, so the ranges agree", () => {
    const reports = audit({ flights: [flight("09-03", 100, 101), flight("12-05", 101.5, 102)] });
    expect(reports.month.tach.figure).toBe("0.50");
    expect(reports.quarter.tach.note).toBe("1 gap in 0.5 hours, 1 flight");
  });
});

describe("marked OK", () => {
  const flights = [
    flight("12-03", 100, 101, { id: "a" }),
    flight("12-05", 101.5, 102, { id: "b" }),
  ];
  const ok = (key: string) => ({ key, who: "Dana Lee", on: day("12-30") });

  it("moves a finding out of the count until its figures change", () => {
    const [gap] = audit({ flights }).all.tach.findings;
    const oks = gap.keys.map(ok);
    const after = audit({ flights, oks }).all.tach;
    expect(after.figure).toBe("0");
    expect(after.findings).toEqual([]);
    expect(after.okd[0].okBy).toBe("Dana, Dec 30");

    const corrected = [flights[0], { ...flights[1], tachStart: 101.7 }];
    expect(audit({ flights: corrected, oks }).all.tach.findings).toHaveLength(1);
  });

  it("brings a group back for its new entries alone", () => {
    const blank = [
      flight("12-01", 90, 91, { oilAdded: 1 }),
      flight("12-02", 91, 92, { id: "x", oilAdded: null }),
      flight("12-03", 92, 93, { id: "y", oilAdded: null }),
    ];
    const { oil } = audit({ flights: blank, oks: [ok("oil-blank:x")] }).all;
    expect(oil.findings.map((f) => f.title)).toEqual(["1 flight left oil blank"]);
    expect(oil.okd.map((f) => f.title)).toEqual(["1 flight left oil blank"]);
  });
});

describe("fuel", () => {
  const usual = [1, 2, 3].map((d) =>
    flight(`12-0${d}`, 100 + d * 2, 102 + d * 2, { fuelGal: 14, fuelCents: 9800 })
  );

  it("works out gallons from the cost where nobody typed them", () => {
    const { fuel } = audit({ flights: [...usual, flight("12-08", 108, 110, { fuelCents: 7000 })] }).all;
    // 42 typed + 10 worked out, over 8 hours.
    expect(fuel.figure).toBe("6.5");
    expect(fuel.bars).toEqual([{ label: "Dec", value: 6.5, logged: 5.3, empty: null }]);
    // Leaving gallons out is fine, so there is nothing to look at.
    expect(fuel.findings).toEqual([]);
  });

  it("questions a price far from the usual, and guesses the wrong box", () => {
    const { fuel } = audit({
      flights: [...usual, flight("12-08", 108, 110, { fuelGal: 6.59, fuelCents: 6590 })],
      fills: [fill("12-09", { fuelGal: 20, fuelCents: 16600 })],
    }).all;
    expect(fuel.findings.map((f) => [f.tone, f.chip, f.sub])).toEqual([
      ["red", "$10.00/gal", "6.59 gal for $65.90. Price typed as gallons?"],
      ["amber", "$8.30/gal", "20 gal for $166.00. Usual is $7.00."],
    ]);
  });

  it("counts a fill-up logged in both places once", () => {
    const twice = [...usual, flight("12-08", 108, 110, { fuelGal: 10, fuelCents: 7000 })];
    const alone = audit({ flights: twice }).all.fuel;
    const { fuel } = audit({ flights: twice, fills: [fill("12-08", { fuelGal: 10, fuelCents: 7000 })] }).all;
    expect(fuel.figure).toBe(alone.figure);
    expect(fuel.findings.map((f) => f.chip)).toEqual(["Twice"]);

    // Its extra credit was taken back: still counted once, nothing to look at.
    const sorted = audit({
      flights: twice,
      fills: [fill("12-08", { fuelGal: 10, fuelCents: 7000, creditGone: true })],
    }).all.fuel;
    expect(sorted.figure).toBe(alone.figure);
    expect(sorted.findings).toEqual([]);
  });

  it("flags a whole month outside the usual band once it's over", () => {
    const thirsty = (md: string) => flight(md, 100, 120, { fuelGal: 200, fuelCents: 140000 });
    expect(audit({ flights: [thirsty("11-10")] }).all.fuel.findings[0]).toMatchObject({
      chip: "High",
      title: "November, 10 gal per tach hour",
    });
    expect(audit({ flights: [thirsty("12-10")] }).all.fuel.findings).toEqual([]);
  });
});

describe("oil", () => {
  it("notices oil going in faster each month", () => {
    const flights = [
      flight("10-10", 100, 120, { oilAdded: 2 }),
      flight("11-10", 120, 140, { oilAdded: 2 }),
      flight("12-10", 140, 160, { oilAdded: 4 }),
    ];
    // The extra November quart was a fill-up on its own.
    const { oil } = audit({ flights, fills: [fill("11-12", { oilAdded: 1 })] }).all;
    expect(oil.figure).toBe("5.0");
    expect(oil.bars.map((b) => b.value)).toEqual([10, 6.7, 5]);
    expect(oil.findings[0]).toMatchObject({
      chip: "Rising",
      sub: "10 hours a quart in October, 5 now",
    });
  });

  it("only calls oil blank once the club started logging it", () => {
    const flights = [
      flight("10-10", 100, 110, { oilAdded: null }),
      flight("11-10", 110, 120, { oilAdded: 1 }),
      flight("12-10", 120, 130, { oilAdded: null }),
    ];
    const { oil } = audit({ flights }).all;
    expect(oil.findings[0]).toMatchObject({ title: "1 flight left oil blank", sub: "Out of 2" });
  });

  it("colours the newest dipstick reading, with nothing to mark OK", () => {
    const dipstick = { who: "Alex Rivera", on: day("12-30"), quarts: 5.5, hot: false, flightId: null };
    const [dip] = audit({ dipstick }).month.oil.findings;
    expect(dip).toMatchObject({ tone: "amber", chip: "5.5 qt", keys: [] });
  });
});

it("says when a new month has too little flying to judge", () => {
  const { month } = audit({ now: new Date("2027-01-01T09:00:00-08:00"), flights: [flight("12-10", 1, 9)] });
  expect(month.tach).toMatchObject({ figure: null, unit: "No flights yet", strip: null });
  expect(month.fuel.bars).toEqual([]);
  expect(month.oil.figure).toBeNull();
});

it("writes a span of days without repeating the month", () => {
  expect(auditDays(day("10-17"), day("10-19"))).toBe("Oct 17 to 19");
  expect(auditDays(day("08-30"), day("09-02"))).toBe("Aug 30 to Sep 2");
  expect(auditDays(day("08-30"), day("08-30"))).toBe("Aug 30");
});

it("only accepts a list of real keys", () => {
  expect(auditKeysFromBody({ keys: ["a", "a", "b"] })).toEqual(["a", "b"]);
  for (const body of [null, {}, { keys: [] }, { keys: [1] }, { keys: ["x".repeat(201)] }]) {
    expect(auditKeysFromBody(body)).toBeNull();
  }
});
