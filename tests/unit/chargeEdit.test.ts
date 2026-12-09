import { describe, expect, it } from "vitest";
import { chargeEditData, parseLineDate } from "@/lib/chargeEdit";

const memberLine = {
  memberId: "m1",
  recurringChargeId: null,
  period: "2026-10",
  paidAt: new Date(2026, 9, 20, 12),
};

describe("parseLineDate", () => {
  it("reads a bare day as noon club time, so it stays in its month", () => {
    const d = parseLineDate("2026-10-31");
    expect(d && [d.getMonth(), d.getDate(), d.getHours()]).toEqual([9, 31, 12]);
  });

  it("refuses nothing and nonsense", () => {
    expect(parseLineDate("")).toBeNull();
    expect(parseLineDate("soon")).toBeNull();
    expect(parseLineDate(5)).toBeNull();
  });
});

describe("chargeEditData", () => {
  it("changes the amount, wording and date, moving the line's month", () => {
    const edit = chargeEditData(
      memberLine,
      { amountDollars: "-12.50", description: " Fuel ", incurredOn: "2026-11-02" },
      "o1"
    );
    expect(edit.ok && edit.data).toMatchObject({
      amountCents: -1250,
      description: "Fuel",
      period: "2026-11",
    });
  });

  it("keeps a monthly line in its month, but lets its day move", () => {
    const dues = { ...memberLine, recurringChargeId: "r1" };
    expect(chargeEditData(dues, { incurredOn: "2026-11-01" }, "o1").ok).toBe(false);
    expect(chargeEditData(dues, { incurredOn: "2026-10-15" }, "o1").ok).toBe(true);
  });

  it("sets when a paid line was paid, and who says so", () => {
    const edit = chargeEditData(memberLine, { paidOn: "2026-10-05" }, "o1");
    expect(edit.ok && edit.data).toMatchObject({ paidById: "o1" });
    expect(edit.ok && (edit.data.paidAt as Date).getDate()).toBe(5);
  });

  it("takes a paid date on an unpaid line and on a club line", () => {
    const unpaid = chargeEditData({ ...memberLine, paidAt: null }, { paidOn: "2026-10-05" }, "o1");
    expect(unpaid.ok && unpaid.data.paidAt).toBeInstanceOf(Date);
    const club = chargeEditData({ ...memberLine, memberId: null, paidAt: null }, { paidOn: "2026-10-05" }, "o1");
    expect(club.ok && club.data.paidAt).toBeInstanceOf(Date);
  });

  it("clears the paid date on a blank box", () => {
    const edit = chargeEditData(memberLine, { paidOn: "" }, "o1");
    expect(edit.ok && edit.data).toMatchObject({ paidAt: null, paidById: null });
  });

  it("refuses a paid date in the future", () => {
    expect(chargeEditData(memberLine, { paidOn: "2099-01-01" }, "o1").ok).toBe(false);
  });

  it("refuses a zero amount and a blank description", () => {
    expect(chargeEditData(memberLine, { amountDollars: "0" }, "o1").ok).toBe(false);
    expect(chargeEditData(memberLine, { description: "  " }, "o1").ok).toBe(false);
  });
});
