import { describe, expect, it } from "vitest";
import {
  cycleError,
  cycleFrom,
  cyclesAround,
  databaseStatus,
  ifrSummary,
  shortDay,
  vorCheckFromBody,
  vorStatus,
  type VorCheckFacts,
} from "@/lib/ifr";

const check = (checkedOn: string, errorDeg = 2, kind: VorCheckFacts["kind"] = "GROUND") => ({
  checkedOn,
  errorDeg,
  kind,
});

describe("vorStatus", () => {
  it("is good through the 30th day after the check, and not the 31st", () => {
    const checks = [check("2026-12-18")];
    expect(vorStatus(checks, "2026-12-29")).toMatchObject({
      current: true,
      tone: "good",
      value: "19 days left",
      note: "Good through Jan 17",
    });
    expect(vorStatus(checks, "2027-01-16").value).toBe("1 day left");
    expect(vorStatus(checks, "2027-01-17")).toMatchObject({ current: true, value: "Last day" });
    expect(vorStatus(checks, "2027-01-18")).toMatchObject({
      current: false,
      value: "Expired",
      note: "Ran out Jan 17",
      fraction: 0,
    });
  });

  it("warns inside the last week while it's still legal", () => {
    expect(vorStatus([check("2026-12-01")], "2026-12-23").tone).toBe("good");
    expect(vorStatus([check("2026-12-01")], "2026-12-24")).toMatchObject({
      current: true,
      tone: "warning",
    });
  });

  it("counts from the newest check that passed, not a later one over its limit", () => {
    const checks = [check("2026-12-20", 4.5), check("2026-12-10", 4), check("2026-11-01", 0)];
    expect(vorStatus(checks, "2026-12-29").value).toBe("11 days left");
  });

  it("allows 6 degrees airborne and 4 every other way", () => {
    const on = (errorDeg: number, kind: VorCheckFacts["kind"]) =>
      vorStatus([check("2026-12-20", errorDeg, kind)], "2026-12-29").current;
    expect(on(6, "AIRBORNE")).toBe(true);
    expect(on(6.5, "AIRBORNE")).toBe(false);
    for (const kind of ["VOT", "GROUND", "DUAL_VOR"] as const) {
      expect(on(4, kind)).toBe(true);
      expect(on(4.5, kind)).toBe(false);
    }
  });

  it("says when there is nothing to count from", () => {
    expect(vorStatus([], "2026-12-29")).toMatchObject({ current: false, note: "Nothing logged yet" });
    expect(vorStatus([check("2026-12-20", 9)], "2026-12-29")).toMatchObject({
      current: false,
      note: "None within limits",
    });
  });
});

describe("database cycles", () => {
  it("names cycles by the year they start in", () => {
    expect(cycleFrom("2026-01-22").id).toBe("2601");
    expect(cycleFrom("2026-12-24")).toEqual({ id: "2613", from: "2026-12-24", through: "2027-01-20" });
    expect(cycleFrom("2027-01-21").id).toBe("2701");
  });

  it("offers next, current and last, turning over on the day", () => {
    const ids = (today: string) => cyclesAround(today).map((c) => c.id);
    expect(ids("2027-01-20")).toEqual(["2701", "2613", "2612"]);
    expect(ids("2027-01-21")).toEqual(["2702", "2701", "2613"]);
    expect(ids("2026-12-23")).toEqual(["2613", "2612", "2611"]);
  });

  it("runs out at the end of its 28 days, and one loaded early hasn't started", () => {
    expect(databaseStatus("2026-12-24", "2026-12-29")).toMatchObject({
      current: true,
      value: "22 days left",
    });
    expect(databaseStatus("2026-12-24", "2027-01-20").value).toBe("Last day");
    expect(databaseStatus("2026-12-24", "2027-01-21").current).toBe(false);
    expect(databaseStatus("2027-01-21", "2027-01-19")).toMatchObject({
      current: false,
      note: "Starts Jan 21",
    });
    expect(databaseStatus(null, "2026-12-29").current).toBe(false);
  });

  it("takes only a real cycle that's out", () => {
    expect(cycleError("2026-12-24", "2026-12-29")).toBeNull();
    expect(cycleError("2027-01-21", "2026-12-29")).toBeNull();
    for (const bad of ["2026-12-25", "2027-02-18", "2026-02-30", "soon", null, 5]) {
      expect(cycleError(bad, "2026-12-29"), String(bad)).not.toBeNull();
    }
  });
});

describe("vorCheckFromBody", () => {
  const good = { kind: "VOT", checkedOn: "2026-12-29", errorDeg: 0, place: " KTOA " };
  const read = (over: object) => vorCheckFromBody({ ...good, ...over }, "2026-12-29");

  it("reads a check, zero error included", () => {
    expect(read({})).toEqual({ data: { ...good, place: "KTOA" } });
  });

  it("refuses anything missing, impossible or in the future", () => {
    for (const bad of [
      { kind: "GUESS" },
      { kind: "DUAL_VOR" }, // one receiver: nothing to compare it with
      { checkedOn: "2026-12-30" },
      { checkedOn: "2026-02-30" },
      { checkedOn: undefined },
      { errorDeg: undefined },
      { errorDeg: "2" },
      { errorDeg: -1 },
      { errorDeg: 181 },
      { errorDeg: NaN },
      { place: "  " },
      { place: "x".repeat(121) },
    ]) {
      expect(read(bad), JSON.stringify(bad)).toHaveProperty("error");
    }
  });
});

it("puts both on one line for the preflight card", () => {
  expect(ifrSummary([check("2026-11-20")], "2026-12-24", "2026-12-29")).toEqual({
    tone: "amber",
    text: "VOR: ran out Dec 20 · Database: good through Jan 20",
  });
  expect(ifrSummary([check("2026-12-18")], "2026-12-24", "2026-12-29").tone).toBe("green");
});

it("adds the year only when the day is far off", () => {
  expect(shortDay("2026-12-18", "2027-01-02")).toBe("Dec 18");
  expect(shortDay("2025-12-18", "2027-01-02")).toBe("Dec 18, 2025");
});
