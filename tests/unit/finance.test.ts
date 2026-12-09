import { describe, expect, it } from "vitest";
import {
  balanceAdjustment,
  chargesForFlight,
  clubPosition,
  outstandingContribution,
  paidContribution,
  periodsBetween,
  splitCents,
  chargeShares,
  balanceContribution,
  cleanMoneyInput,
  finishMoneyInput,
  owedContribution,
  currentPeriod,
  flightCharge,
  formatMoney,
  formatPeriod,
  fuelCredit,
  isBillablePeriod,
  isPayback,
  isPeriod,
  membersBilledBy,
  clubRuleLine,
  parseDollars,
  periodEnd,
  periodOf,
  servicingCredit,
  periodStart,
  recurringKind,
  ruleAppliesTo,
  shiftPeriod,
  totals,
  type RecurringRule,
} from "@/lib/finance";

describe("periods", () => {
  it("recognises a period and rejects nonsense", () => {
    expect(isPeriod("2026-08")).toBe(true);
    expect(isPeriod("2026-13")).toBe(false);
    expect(isPeriod("2026-00")).toBe(false);
    expect(isPeriod("august")).toBe(false);
    expect(isPeriod(8)).toBe(false);
  });

  // Local month, not UTC: a flight at 6pm on the 31st belongs to that month on
  // the club's calendar even though it's already the 1st in UTC.
  it("uses the local month", () => {
    expect(periodOf(new Date(2026, 7, 31, 18, 0))).toBe("2026-08");
    expect(periodOf(new Date(2026, 0, 1, 0, 0))).toBe("2026-01");
  });

  it("brackets a month", () => {
    expect(periodStart("2026-08").getMonth()).toBe(7);
    expect(periodStart("2026-08").getDate()).toBe(1);
    // Exclusive end = the first instant of September.
    expect(periodEnd("2026-08").getMonth()).toBe(8);
    expect(periodEnd("2026-12").getFullYear()).toBe(2027);
  });

  it("shifts across year boundaries", () => {
    expect(shiftPeriod("2026-01", -1)).toBe("2025-12");
    expect(shiftPeriod("2026-12", 1)).toBe("2027-01");
    expect(shiftPeriod("2026-08", 0)).toBe("2026-08");
  });

  it("formats a heading", () => {
    expect(formatPeriod("2026-08")).toBe("August 2026");
  });

  // The page can look at next month; the books must not be written for it.
  it("never bills the future", () => {
    const now = new Date(2026, 7, 4);
    expect(isBillablePeriod("2026-08", now)).toBe(true);
    expect(isBillablePeriod("2026-07", now)).toBe(true);
    expect(isBillablePeriod("2026-09", now)).toBe(false);
    expect(currentPeriod(now)).toBe("2026-08");
  });
});

describe("money", () => {
  it("formats dollars and credits", () => {
    expect(formatMoney(25_000)).toBe("$250.00");
    expect(formatMoney(-6_500)).toBe("-$65.00");
    expect(formatMoney(0)).toBe("$0.00");
    expect(formatMoney(123_456_78)).toBe("$123,456.78");
  });

  it("parses dollars into whole cents, rounding", () => {
    expect(parseDollars("250")).toBe(25_000);
    expect(parseDollars("65.49")).toBe(6_549);
    // Round, don't truncate — 12.345 is 1235 cents.
    expect(parseDollars("12.345")).toBe(1_235);
    expect(parseDollars("-40")).toBe(-4_000);
    expect(parseDollars("")).toBeNull();
    expect(parseDollars("abc")).toBeNull();
    expect(parseDollars(null)).toBeNull();
  });
});

describe("totals", () => {
  const line = (amountCents: number, voided = false) => ({ amountCents, voided });

  it("splits charges from credits and nets them", () => {
    const sums = totals([line(25_000), line(29_700), line(-6_500)]);
    expect(sums.chargedCents).toBe(54_700);
    expect(sums.creditedCents).toBe(6_500);
    expect(sums.balanceCents).toBe(48_200);
  });

  // A voided line stays on the statement for the audit trail but must not
  // move the balance.
  it("ignores voided lines", () => {
    const sums = totals([line(25_000), line(10_000, true), line(-6_500, true)]);
    expect(sums.chargedCents).toBe(25_000);
    expect(sums.creditedCents).toBe(0);
    expect(sums.balanceCents).toBe(25_000);
  });

  it("can go negative when the club owes the member", () => {
    expect(totals([line(-6_500)]).balanceCents).toBe(-6_500);
  });

  it("is zero for an empty month", () => {
    expect(totals([])).toEqual({
      chargedCents: 0,
      creditedCents: 0,
      balanceCents: 0,
      paidCents: 0,
      outstandingCents: 0,
    });
  });

  // Paying is not voiding, and the difference is what these two assert: a
  // voided line never happened, a paid one happened and has been settled.
  it("counts a paid line toward what's settled, not out of the month", () => {
    const settled = totals([
      { amountCents: 25_000, voided: false, paidAt: "2026-08-09T00:00:00.000Z" },
      { amountCents: 13_500, voided: false, paidAt: null },
    ]);
    // The month still cost what it cost…
    expect(settled.chargedCents).toBe(38_500);
    expect(settled.balanceCents).toBe(38_500);
    // …and only one of the two lines is still owed.
    expect(settled.paidCents).toBe(25_000);
    expect(settled.outstandingCents).toBe(13_500);
  });

  it("nets a settled credit the same way the balance does", () => {
    // A member paid their dues and took the fuel credit off it in one go: the
    // pair nets to what actually changed hands.
    const netted = totals([
      { amountCents: 25_000, voided: false, paidAt: "2026-08-09T00:00:00.000Z" },
      { amountCents: -7_000, voided: false, paidAt: "2026-08-09T00:00:00.000Z" },
    ]);
    expect(netted.balanceCents).toBe(18_000);
    expect(netted.paidCents).toBe(18_000);
    expect(netted.outstandingCents).toBe(0);
  });

  it("ignores a paid flag on a voided line", () => {
    // Nothing was owed, so nothing can have been settled.
    const voided = totals([
      { amountCents: 25_000, voided: true, paidAt: "2026-08-09T00:00:00.000Z" },
    ]);
    expect(voided.balanceCents).toBe(0);
    expect(voided.paidCents).toBe(0);
    expect(voided.outstandingCents).toBe(0);
  });
});

describe("what a flight costs", () => {
  const flight = {
    id: "f1",
    tachStart: 4819.4,
    tachEnd: 4821.6,
    flownOn: new Date(2026, 7, 1, 12),
    fuelCostCents: 6_500,
  };

  it("bills tach hours at the club's rate", () => {
    const charge = flightCharge(flight, 13_500, "N8318B");
    // 2.2 tach hours x $135
    expect(charge?.amountCents).toBe(29_700);
    expect(charge?.kind).toBe("FLIGHT");
    expect(charge?.period).toBe("2026-08");
    expect(charge?.description).toContain("N8318B");
    expect(charge?.description).toContain("2.2");
  });

  it("bills nothing when the airplane has no rate", () => {
    expect(flightCharge(flight, null, "N8318B")).toBeNull();
    expect(flightCharge(flight, 0, "N8318B")).toBeNull();
  });

  it("bills nothing for a flight that logged no time", () => {
    expect(
      flightCharge({ ...flight, tachEnd: flight.tachStart }, 13_500, "N8318B")
    ).toBeNull();
  });

  it("credits fuel back as a negative line", () => {
    const credit = fuelCredit(flight, "N8318B");
    expect(credit?.amountCents).toBe(-6_500);
    expect(credit?.kind).toBe("FUEL_CREDIT");
  });

  it("has no credit when the pilot bought no fuel", () => {
    expect(fuelCredit({ ...flight, fuelCostCents: null }, "N8318B")).toBeNull();
    expect(fuelCredit({ ...flight, fuelCostCents: 0 }, "N8318B")).toBeNull();
  });

  // Fuel on the CLUB's card is the club buying its own fuel: the fill-up is
  // worth recording, but nobody is owed anything. Before this the cost alone
  // raised a credit, which paid members back for the club's own purchases.
  it("has no credit when the fuel went on the club's card", () => {
    expect(
      fuelCredit({ ...flight, fuelPaidPersonally: false }, "N8318B")
    ).toBeNull();
  });

  // Absent-means-true, matching the column default. Every flight filed before
  // there was a toggle meant "pay me back" — recording a cost was the only way
  // to ask — so a caller that omits the field must bill exactly as it always
  // did, and a fixture written before this existed must not lose its credit.
  it("still credits a flight that says nothing about whose card it was", () => {
    expect(fuelCredit(flight, "N8318B")?.amountCents).toBe(-6_500);
    expect(
      fuelCredit({ ...flight, fuelPaidPersonally: true }, "N8318B")?.amountCents
    ).toBe(-6_500);
  });

  // The example from the club: $65 of gas comes off what you owe.
  it("nets the hours charge against the fuel credit", () => {
    const lines = chargesForFlight(flight, 13_500, "N8318B");
    expect(lines).toHaveLength(2);
    expect(totals(lines.map((l) => ({ ...l, voided: false }))).balanceCents).toBe(
      29_700 - 6_500
    );
  });
});

describe("recurring rules", () => {
  const rule: RecurringRule = {
    id: "r1",
    label: "Monthly membership",
    amountCents: 25_000,
    memberId: null,
    startsOn: new Date(2026, 5, 15), // mid-June
    endsOn: null,
    active: true,
  };

  // A rule starting on the 15th still bills the whole of that month — clubs
  // charge dues by the month, not pro rata.
  it("applies from its starting month, whole", () => {
    expect(ruleAppliesTo(rule, "2026-05")).toBe(false);
    expect(ruleAppliesTo(rule, "2026-06")).toBe(true);
    expect(ruleAppliesTo(rule, "2026-08")).toBe(true);
  });

  it("stops at its end month and when switched off", () => {
    const ended = { ...rule, endsOn: new Date(2026, 6, 3) };
    expect(ruleAppliesTo(ended, "2026-07")).toBe(true);
    expect(ruleAppliesTo(ended, "2026-08")).toBe(false);
    expect(ruleAppliesTo({ ...rule, active: false }, "2026-08")).toBe(false);
  });

  const roster = [
    { id: "old", joinedAt: new Date(2025, 0, 1) },
    { id: "new", joinedAt: new Date(2026, 7, 20) },
    { id: "future", joinedAt: new Date(2026, 11, 1) },
  ];

  it("bills every member for a club-wide rule", () => {
    expect(membersBilledBy(rule, "2026-08", roster).sort()).toEqual(["new", "old"]);
  });

  // Back-filling an old statement must not invent dues for someone who wasn't
  // in the club yet.
  it("skips members who hadn't joined", () => {
    expect(membersBilledBy(rule, "2026-06", roster)).toEqual(["old"]);
  });

  // A removed member: billed through the month they left, never after.
  it("stops billing a removed member after the month they left", () => {
    const left = [...roster, { id: "gone", joinedAt: new Date(2025, 0, 1), leftAt: new Date(2026, 6, 15) }];
    expect(membersBilledBy(rule, "2026-07", left)).toContain("gone");
    expect(membersBilledBy(rule, "2026-08", left)).not.toContain("gone");
    expect(membersBilledBy({ ...rule, memberId: "gone" }, "2026-09", left)).toEqual([]);
  });

  it("bills only the named member for a private rule", () => {
    const personal = { ...rule, memberId: "old" };
    expect(membersBilledBy(personal, "2026-08", roster)).toEqual(["old"]);
    const gone = { ...rule, memberId: "nobody" };
    expect(membersBilledBy(gone, "2026-08", roster)).toEqual([]);
  });

  it("bills nobody when the rule doesn't apply", () => {
    expect(membersBilledBy({ ...rule, active: false }, "2026-08", roster)).toEqual([]);
  });
});

// Fuel that went in with no flight attached. The one thing this can ask that
// the flight version can't is whose card it went on.
describe("servicingCredit", () => {
  const base = {
    id: "s1",
    servicedAt: new Date(2026, 7, 9, 12),
    fuelCostCents: 8_400,
    paidPersonally: true,
  };

  it("credits fuel bought on the member's own card", () => {
    const line = servicingCredit(base, "N8318B")!;
    expect(line.kind).toBe("FUEL_CREDIT");
    // Stored negative, like every other credit, so a balance is one addition.
    expect(line.amountCents).toBe(-8_400);
    expect(line.description).toBe("Fuel bought for N8318B");
    expect(line.period).toBe("2026-08");
    // No flight produced it.
    expect(line.flightId).toBeNull();
  });

  // The club buying its own fuel is a real event worth recording and nobody's
  // debt — this is the distinction the flight-borne version cannot make, and
  // the reason the club's sheet has the column at all.
  it("credits nothing when the club's card paid", () => {
    expect(servicingCredit({ ...base, paidPersonally: false }, "N8318B")).toBeNull();
  });

  it("credits nothing when no cost was recorded", () => {
    // Fuel added but no receipt entered — a real entry, just not a debt.
    expect(servicingCredit({ ...base, fuelCostCents: null }, "N8318B")).toBeNull();
    expect(servicingCredit({ ...base, fuelCostCents: 0 }, "N8318B")).toBeNull();
  });

  it("lands on the statement for the month it was bought", () => {
    const december = servicingCredit(
      { ...base, servicedAt: new Date(2026, 11, 31, 23) },
      "N8318B"
    )!;
    expect(december.period).toBe("2026-12");
  });
});

// ── Monthly paybacks ────────────────────────────────────────────────────────
//
// A payback is a RecurringCharge with a negative amount — the club paying $50
// a month to whoever runs the website. Same rule shape as dues; the SIGN is
// the only difference, and these pin that the sign is what decides the kind.
describe("paybacks", () => {
  const base: RecurringRule = {
    id: "r1",
    label: "Website upkeep",
    amountCents: -5_000,
    memberId: "sam",
    startsOn: new Date(2026, 0, 1),
    endsOn: null,
    active: true,
  };

  it("reads the direction off the sign of the amount", () => {
    expect(isPayback(base)).toBe(true);
    expect(isPayback({ ...base, amountCents: 25_000 })).toBe(false);
    // Zero is not a payback. It bills nothing either way, and calling it a
    // credit would put a $0.00 "Monthly payback" line on a statement.
    expect(isPayback({ ...base, amountCents: 0 })).toBe(false);
  });

  // A statement showing the club paying somebody $50 under "Dues" would be
  // wrong on the line a member reads AND in the dues half of every total that
  // groups by kind. That's why it's a separate kind rather than negative dues.
  it("writes a PAYBACK line rather than a negative due", () => {
    expect(recurringKind(base)).toBe("PAYBACK");
    expect(recurringKind({ ...base, amountCents: 25_000 })).toBe("DUES");
    expect(recurringKind({ ...base, amountCents: 0 })).toBe("DUES");
  });

  // Everything else about a payback is a dues rule: the same window, the same
  // roster filtering, the same "never restate a month already billed".
  it("applies over its window exactly as a charge does", () => {
    expect(ruleAppliesTo(base, "2026-08")).toBe(true);
    expect(ruleAppliesTo(base, "2025-12")).toBe(false);
    expect(ruleAppliesTo({ ...base, active: false }, "2026-08")).toBe(false);
    expect(
      ruleAppliesTo({ ...base, endsOn: new Date(2026, 5, 30) }, "2026-08")
    ).toBe(false);
  });

  it("credits only the member it names", () => {
    const roster = [
      { id: "sam", joinedAt: new Date(2025, 0, 1) },
      { id: "alex", joinedAt: new Date(2025, 0, 1) },
    ];
    expect(membersBilledBy(base, "2026-08", roster)).toEqual(["sam"]);
  });

  // Credits are stored negative, so a payback lands in the same addition every
  // other credit does and a member's balance needs no special case.
  it("nets against what the member owes", () => {
    const month = totals([
      { amountCents: 25_000, voided: false },
      { amountCents: -5_000, voided: false },
    ]);
    expect(month.balanceCents).toBe(20_000);
  });
});

describe("the all-months ledger", () => {
  it("lists periods newest first, inclusive, across a year boundary", () => {
    expect(periodsBetween("2026-02", "2025-11")).toEqual([
      "2026-02",
      "2026-01",
      "2025-12",
      "2025-11",
    ]);
    expect(periodsBetween("2026-02", "2026-02")).toEqual(["2026-02"]);
    expect(periodsBetween("2026-01", "2026-02")).toEqual([]);
  });

  it("counts a line toward what's owed only while it stands unsettled", () => {
    expect(outstandingContribution({ amountCents: 2500, voided: false })).toBe(2500);
    expect(outstandingContribution({ amountCents: -900, voided: false })).toBe(-900);
    expect(
      outstandingContribution({ amountCents: 2500, voided: false, paidAt: "2026-08-02" })
    ).toBe(0);
    expect(outstandingContribution({ amountCents: 2500, voided: true })).toBe(0);
  });

  it("counts a line toward the club's worth only once it's paid", () => {
    expect(paidContribution({ amountCents: 2500, voided: false })).toBe(0);
    expect(
      paidContribution({ amountCents: 2500, voided: false, paidAt: "2026-08-02" })
    ).toBe(2500);
    // A paid credit is money that left the club.
    expect(
      paidContribution({ amountCents: -900, voided: false, paidAt: "2026-08-02" })
    ).toBe(-900);
    expect(
      paidContribution({ amountCents: 2500, voided: true, paidAt: "2026-08-02" })
    ).toBe(0);
    // Every standing line is in exactly one half.
    for (const line of [
      { amountCents: 700, voided: false },
      { amountCents: 700, voided: false, paidAt: "2026-08-02" },
    ]) {
      expect(paidContribution(line) + outstandingContribution(line)).toBe(700);
    }
  });

  it("counts a club line (no member) toward the balance at once, never as owed", () => {
    const club = { member: null, amountCents: -120_000, voided: false };
    expect(balanceContribution(club)).toBe(-120_000);
    expect(owedContribution(club)).toBe(0);
    // Its paid flag means nothing — there is nobody to have paid.
    expect(balanceContribution({ ...club, paidAt: "2026-10-01" })).toBe(-120_000);
    expect(balanceContribution({ ...club, voided: true })).toBe(0);

    const member = { member: { id: "m" }, amountCents: 5000, voided: false };
    expect(balanceContribution(member)).toBe(0);
    expect(owedContribution(member)).toBe(5000);
    expect(balanceContribution({ ...member, paidAt: "2026-10-01" })).toBe(5000);
    expect(owedContribution({ ...member, paidAt: "2026-10-01" })).toBe(0);
    // The db shape (memberId) reads the same way.
    expect(balanceContribution({ memberId: null, amountCents: 700, voided: false })).toBe(700);
  });

  it("keeps a money box to digits and two decimal places", () => {
    expect(cleanMoneyInput("$1,2a3.456")).toBe("123.45");
    expect(cleanMoneyInput("12.")).toBe("12.");
    expect(cleanMoneyInput("1.2.3")).toBe("1.23");
    expect(cleanMoneyInput("")).toBe("");
  });

  it("fills in the cents when a money box is left", () => {
    expect(finishMoneyInput("590")).toBe("590.00");
    expect(finishMoneyInput("12.5")).toBe("12.50");
    expect(finishMoneyInput("0.5")).toBe("0.50");
    expect(finishMoneyInput(".")).toBe("");
    expect(finishMoneyInput("")).toBe("");
  });

  it("splits a total to the cent, odd cents to the first shares", () => {
    expect(splitCents(10000, 3)).toEqual([3334, 3333, 3333]);
    expect(splitCents(25000, 8)).toEqual(Array(8).fill(3125));
    expect(splitCents(2, 3)).toEqual([1, 1, 0]);
    expect(splitCents(-10000, 3)).toEqual([-3334, -3333, -3333]);
    for (const [total, n] of [[9999, 7], [1, 4], [123457, 11]]) {
      expect(splitCents(total, n).reduce((a, b) => a + b, 0)).toBe(total);
    }
    expect(splitCents(10000, 0)).toEqual([]);
  });

  it("charges either a shared total or the same amount each", () => {
    expect(chargeShares(9000, 3, "split")).toEqual([3000, 3000, 3000]);
    expect(chargeShares(9000, 3, "each")).toEqual([9000, 9000, 9000]);
    expect(chargeShares(9000, 0, "each")).toEqual([]);
  });

  it("keeps what members owe and what the club owes apart", () => {
    expect(clubPosition([5000, -2000, 0, 1500])).toEqual({
      owedToClubCents: 6500,
      owedByClubCents: 2000,
    });
    expect(clubPosition([])).toEqual({ owedToClubCents: 0, owedByClubCents: 0 });
  });
});

describe("setting the club balance", () => {
  it("writes the difference, in the right direction", () => {
    expect(balanceAdjustment(100_00, 250_00)).toEqual({
      amountCents: 150_00,
      description: "Club balance set to $250.00 (was $100.00)",
    });
    expect(balanceAdjustment(250_00, 100_00)?.amountCents).toBe(-150_00);
  });

  it("writes nothing when the books already agree", () => {
    expect(balanceAdjustment(4_321_00, 4_321_00)).toBeNull();
  });

  it("lands exactly on the figure typed, whatever the books said", () => {
    const current = -12_34;
    const adj = balanceAdjustment(current, 5_000_00)!;
    expect(current + adj.amountCents).toBe(5_000_00);
  });
});

// Dylan, 2026-12-08: the aircraft lease ($1,400/mo) and the engine reserve
// ($35/tach hr) are the club's own costs, booked once a month is over.
describe("club rules", () => {
  const lease: RecurringRule = {
    id: "lease",
    label: "Aircraft lease",
    amountCents: -140_000,
    memberId: null,
    startsOn: new Date(2026, 9, 15), // October
    endsOn: null,
    active: true,
    club: true,
    aircraftId: null,
  };
  const reserve: RecurringRule = {
    ...lease,
    id: "reserve",
    label: "Engine reserve",
    amountCents: -3_500,
    aircraftId: "n8318b",
  };
  const dec9 = new Date(2026, 11, 9);
  const roster = [{ id: "m", joinedAt: new Date(2025, 0, 1) }];

  it("never bills a member", () => {
    expect(membersBilledBy(lease, "2026-11", roster)).toEqual([]);
  });

  it("books the flat amount once the month is over, dated its last day", () => {
    const line = clubRuleLine(lease, "2026-11", 0, dec9);
    expect(line?.amountCents).toBe(-140_000);
    expect(line?.description).toBe("Aircraft lease");
    expect(line?.incurredOn.getMonth()).toBe(10);
    expect(line?.incurredOn.getDate()).toBe(30);
  });

  it("books nothing for the month still running, or before it started", () => {
    expect(clubRuleLine(lease, "2026-12", 0, dec9)).toBeNull();
    expect(clubRuleLine(lease, "2026-12", 0, new Date(2026, 11, 30, 23, 59))).toBeNull();
    expect(clubRuleLine(lease, "2026-09", 0, dec9)).toBeNull();
  });

  it("books ON the month's last day, from its first minute", () => {
    const line = clubRuleLine(lease, "2026-12", 0, new Date(2026, 11, 31, 0, 1));
    expect(line?.amountCents).toBe(-140_000);
    expect(line?.incurredOn.getDate()).toBe(31);
    expect(clubRuleLine(lease, "2027-02", 0, new Date(2027, 1, 28, 8))).not.toBeNull();
  });

  it("prices the engine reserve off the month's tach hours", () => {
    const line = clubRuleLine(reserve, "2026-11", 12.34, dec9);
    expect(line?.amountCents).toBe(-43_190);
    expect(line?.description).toBe("Engine reserve — 12.34 tach hr @ $35.00/hr");
    expect(clubRuleLine(reserve, "2026-10", 0, dec9)).toBeNull();
  });

  it("leaves member rules alone", () => {
    expect(clubRuleLine({ ...lease, club: false }, "2026-11", 0, dec9)).toBeNull();
  });
});
