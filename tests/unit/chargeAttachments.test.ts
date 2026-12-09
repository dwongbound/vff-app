import { describe, expect, it } from "vitest";
import { canAttachToCharge, canSeeChargeAttachment } from "@/lib/chargeAttachments";

const member = { id: "m1", isAdmin: false, positions: [] as never[], clubMember: true };
const other = { ...member, id: "m2" };
const officer = { ...member, id: "fo", positions: ["FINANCE_OFFICER"] as never[] };
const president = { ...member, id: "p", positions: ["PRESIDENT"] as never[] };
const line = { memberId: "m1", createdById: "fo" };

describe("charge attachments", () => {
  it("lets the line's member, its filer and the Finance Officer attach", () => {
    expect(canAttachToCharge(member, line)).toBe(true);
    expect(canAttachToCharge(officer, line)).toBe(true);
    expect(canAttachToCharge(other, { memberId: "m1", createdById: "m2" })).toBe(true);
    expect(canAttachToCharge(other, line)).toBe(false);
    expect(canAttachToCharge(president, line)).toBe(false);
  });

  it("lets a club-wide reader see but not attach", () => {
    expect(canSeeChargeAttachment(president, line)).toBe(true);
    expect(canSeeChargeAttachment(other, line)).toBe(false);
  });

  it("keeps a club line's attachment to officers and its filer", () => {
    const club = { memberId: null, createdById: "fo" };
    expect(canAttachToCharge(member, club)).toBe(false);
    expect(canAttachToCharge(officer, club)).toBe(true);
  });
});
