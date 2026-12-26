import { describe, expect, it } from "vitest";
import { formatOilLevel, latestOilReading, oilLevelFromBody } from "@/lib/oilLevel";

describe("oilLevelFromBody", () => {
  it("is cold unless the pilot said hot", () => {
    expect(oilLevelFromBody({ oilQuarts: 6 })).toEqual({ oilQuarts: 6, oilHot: false });
    expect(oilLevelFromBody({ oilQuarts: "5.5", oilHot: true })).toEqual({ oilQuarts: 5.5, oilHot: true });
  });

  it("records no temperature without a reading", () => {
    expect(oilLevelFromBody({ oilHot: true })).toEqual({ oilQuarts: null, oilHot: null });
    expect(oilLevelFromBody({ oilQuarts: "", oilHot: true })).toEqual({ oilQuarts: null, oilHot: null });
  });

  it("keeps a dry stick, and refuses nonsense", () => {
    expect(oilLevelFromBody({ oilQuarts: 0 })).toEqual({ oilQuarts: 0, oilHot: false });
    expect(oilLevelFromBody({ oilQuarts: -1 })).toHaveProperty("error");
    expect(oilLevelFromBody({ oilQuarts: "six" })).toHaveProperty("error");
  });
});

describe("formatOilLevel", () => {
  it("names the temperature only when it's known", () => {
    expect(formatOilLevel(6, false)).toBe("6 qt, cold engine");
    expect(formatOilLevel(6, true)).toBe("6 qt, hot engine");
    expect(formatOilLevel(6, null)).toBe("6 qt");
  });
});

describe("latestOilReading", () => {
  const at = (day: number, hour: number) => new Date(2026, 11, day, hour).toISOString();
  const walk = (createdAt: string, oilQuarts: number | null) => ({
    createdAt,
    oilQuarts,
    oilHot: oilQuarts == null ? null : false,
    user: { name: "Alex" },
  });
  const flight = (day: number, filedAt: string, oilQuarts: number | null) => ({
    flownOn: at(day, 12),
    filedAt,
    endedAt: null,
    oilQuarts,
    oilHot: true,
    pilot: { name: "Casey" },
  });

  it("takes whichever was read later", () => {
    const later = latestOilReading([walk(at(20, 14), 6)], [flight(20, at(20, 17), 5.5)]);
    expect(later).toMatchObject({ quarts: 5.5, hot: true, who: "Casey", source: "flight" });
    const nextDay = latestOilReading([walk(at(21, 8), 6)], [flight(20, at(20, 17), 5.5)]);
    expect(nextDay).toMatchObject({ quarts: 6, hot: false, source: "preflight" });
  });

  // Logged late: the reading is as old as the flight, not as the filing.
  it("doesn't let a flight filed days later outrank a newer preflight", () => {
    const reading = latestOilReading([walk(at(22, 8), 6)], [flight(20, at(23, 9), 5)]);
    expect(reading?.source).toBe("preflight");
  });

  it("skips rows with no reading", () => {
    expect(latestOilReading([walk(at(20, 8), null)], [flight(20, at(20, 9), null)])).toBeNull();
  });
});
