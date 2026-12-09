import { describe, expect, it } from "vitest";
import { formatQuarts, oilReport, type OilEntry } from "@/lib/oilReport";

const now = new Date(2026, 11, 9, 12);
const entry = (on: Date, quarts: number, source: OilEntry["source"] = "flight"): OilEntry => ({
  on,
  who: "Alex",
  quarts,
  source,
});

describe("oilReport", () => {
  it("lists every month newest first, empty ones at 0", () => {
    const months = oilReport([], 3, now);
    expect(months.map((m) => m.period)).toEqual(["2026-12", "2026-11", "2026-10"]);
    expect(months.every((m) => m.quarts === 0)).toBe(true);
  });

  it("adds flights and fill-ups into their month, newest entry first", () => {
    const months = oilReport(
      [
        entry(new Date(2026, 10, 3), 1),
        entry(new Date(2026, 10, 20), 0.5, "servicing"),
        entry(new Date(2026, 11, 1), 2),
      ],
      3,
      now
    );
    expect(months[0].quarts).toBe(2);
    expect(months[1].quarts).toBe(1.5);
    expect(months[1].entries.map((e) => e.source)).toEqual(["servicing", "flight"]);
  });

  it("skips zero entries and anything outside the window", () => {
    const months = oilReport([entry(new Date(2026, 11, 2), 0), entry(new Date(2025, 0, 1), 3)], 2, now);
    expect(months[0].entries).toHaveLength(0);
    expect(months.reduce((sum, m) => sum + m.quarts, 0)).toBe(0);
  });

  it("formats quarts", () => {
    expect(formatQuarts(1.5)).toBe("1.5 qt");
    expect(formatQuarts(0.1 + 0.2)).toBe("0.3 qt");
  });
});
