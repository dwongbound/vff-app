import { describe, expect, it } from "vitest";
import { flightChargeState, visibleFlightCharges } from "@/lib/flightCharges";

const row = (over: Partial<Parameters<typeof visibleFlightCharges>[0][number]> = {}) => ({
  id: "c1",
  memberId: "pilot",
  kind: "LANDING_FEE",
  amountCents: 600,
  description: "Landing fee — KTOA",
  voided: false,
  paidAt: null,
  ...over,
});

describe("visibleFlightCharges", () => {
  it("shows a member their own lines only", () => {
    const rows = [row(), row({ id: "c2", memberId: "someone-else" })];
    expect(visibleFlightCharges(rows, "pilot", false).map((c) => c.id)).toEqual(["c1"]);
    expect(visibleFlightCharges(rows, "stranger", false)).toEqual([]);
  });

  it("shows a club-wide finance reader every line", () => {
    const rows = [row(), row({ id: "c2", memberId: "someone-else" })];
    expect(visibleFlightCharges(rows, "officer", true)).toHaveLength(2);
  });

  it("sends the paid date as an ISO string", () => {
    const [line] = visibleFlightCharges([row({ paidAt: new Date("2026-12-01T00:00:00Z") })], "pilot", false);
    expect(line.paidAt).toBe("2026-12-01T00:00:00.000Z");
  });
});

describe("flightChargeState", () => {
  const [base] = visibleFlightCharges([row()], "pilot", false);
  it("reads Void over Paid over Unpaid", () => {
    expect(flightChargeState(base)).toBe("Unpaid");
    expect(flightChargeState({ ...base, paidAt: "2026-12-01T00:00:00.000Z" })).toBe("Paid");
    expect(flightChargeState({ ...base, voided: true, paidAt: "2026-12-01T00:00:00.000Z" })).toBe("Void");
  });
});
