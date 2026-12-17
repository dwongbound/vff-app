// Hand-entered lines: a checkout fee, a fine, a share of an unexpected bill, a
// receipt the club owes somebody for.
//
// POST /api/finances/charges
//
// Four shapes, and who may send each is the first thing decided:
//
//   payment: true         — money that changed hands (Dylan, 2026-12-09:
//                           running balances, no "paid" ticks). memberId,
//                           a POSITIVE amount, and `paidOut: true` when the
//                           CLUB paid the MEMBER. `finance:manage`. Stored
//                           negative when the member paid, positive when paid
//                           out, so a balance is the sum of every line.
//
//   reimbursement: true   — "the club owes this member for X". Amount is a
//                           POSITIVE number of dollars and is stored negative.
//                           A member may file one for THEMSELVES
//                           (`finance:claim-own`); for anyone else it takes
//                           `finance:manage`. The officer settles it with a
//                           payment line (Paid out), or voids it.
//   club: true            — the club's OWN money, no member: the "Club funds"
//                           form. `finance:manage`. Positive = money in,
//                           negative = money out. With nobody to chase it has
//                           no paid/unpaid state, and counts toward the club's
//                           balance the moment it's written (see the Charge
//                           model and `balanceContribution`).
//   memberId              — the original one-off against a member, signed:
//                           negative is a credit. Any flying member may
//                           CHARGE someone (`finance:charge`, positive only);
//                           a credit needs `finance:manage`.
//
// Amount is sent in dollars because that's what the form asks for and what
// the receipt says; it's stored in cents. Charging several members at once is
// its own route (./split), since it writes many lines in one go.
import { NextResponse } from "next/server";
import { getSessionUser } from "@/lib/auth";
import { parseDollars, pastMonthError, periodOf } from "@/lib/finance";
import { can } from "@/lib/positions";
import { prisma } from "@/lib/prisma";
import { serializeCharge } from "@/lib/serialize";

const INCLUDE = {
  member: { select: { id: true, name: true, email: true } },
  // Who ticked the line off as settled — money marked paid by nobody
  // in particular is how a statement loses an argument later.
  paidBy: { select: { id: true, name: true, email: true } },
  photos: { orderBy: { createdAt: "asc" as const } },
} as const;

export async function POST(req: Request) {
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ error: "Not signed in." }, { status: 401 });
  const officer = can(user, "finance:manage");

  const body = await req.json().catch(() => null);
  if (!body) {
    return NextResponse.json({ error: "Invalid request." }, { status: 400 });
  }
  if (body.payment === true) return addPayment(body, user.id, officer);

  const reimbursement = body.reimbursement === true;
  const clubLine = body.club === true;
  const memberId = typeof body.memberId === "string" ? body.memberId : "";

  // Permission first, before anything about the body is validated: a member
  // probing the route learns nothing from a 400 they'd have got a 403 for.
  if (reimbursement) {
    const forSelf = !memberId || memberId === user.id;
    if (forSelf ? !can(user, "finance:claim-own") : !officer) {
      return NextResponse.json(
        { error: "You can only claim a reimbursement for yourself." },
        { status: 403 }
      );
    }
  } else if (body.club === true || !memberId) {
    // Club funds stay the officer's: they move the club's own balance.
    if (!officer) {
      return NextResponse.json(
        { error: "Only the Finance Officer or an admin can add club funds." },
        { status: 403 }
      );
    }
  } else if (!can(user, "finance:charge")) {
    // A charge to a member: any flying member may (`finance:charge`).
    return NextResponse.json(
      { error: "Only club members can charge members." },
      { status: 403 }
    );
  }

  if (reimbursement && clubLine) {
    return NextResponse.json(
      { error: "A reimbursement is owed to a member, not to the club." },
      { status: 400 }
    );
  }
  if (!reimbursement && !clubLine && !memberId) {
    return NextResponse.json({ error: "Pick a member." }, { status: 400 });
  }
  if (clubLine && memberId) {
    return NextResponse.json(
      { error: "A club line belongs to no member — send one or the other." },
      { status: 400 }
    );
  }

  const description =
    typeof body.description === "string" ? body.description.trim() : "";
  if (!description) {
    return NextResponse.json(
      { error: reimbursement ? "Say what it was for." : "Say what the charge is for." },
      { status: 400 }
    );
  }

  const parsed = parseDollars(body.amountDollars);
  if (parsed === null || parsed === 0 || (reimbursement && parsed < 0)) {
    return NextResponse.json(
      {
        error: reimbursement
          ? "Enter what you spent, as a positive amount."
          : "Enter an amount (negative for a credit).",
      },
      { status: 400 }
    );
  }
  // A member who isn't an officer may only CHARGE: a credit is money the club
  // owes somebody, which is a reimbursement (their own) or the officer's call.
  if (!reimbursement && !officer && parsed < 0) {
    return NextResponse.json(
      { error: "Enter what they owe, as a positive amount." },
      { status: 400 }
    );
  }
  // A reimbursement is always money owed TO the member: stored negative,
  // whatever the form did with the sign.
  const amountCents = reimbursement ? -parsed : parsed;

  const target = reimbursement ? memberId || user.id : clubLine ? null : memberId;
  if (target) {
    // Nobody adds new lines to a removed member's statement. Their existing
    // lines can still be paid, voided or deleted through charges/[id].
    const member = await prisma.user.findFirst({
      where: { id: target, removedAt: null },
      select: { id: true },
    });
    if (!member) {
      return NextResponse.json({ error: "No such member." }, { status: 404 });
    }
  }

  const incurredOn = body.incurredOn ? new Date(String(body.incurredOn)) : new Date();
  if (Number.isNaN(incurredOn.getTime())) {
    return NextResponse.json({ error: "Invalid date." }, { status: 400 });
  }
  // A month that has ended is the Finance Officer's (and admins') alone.
  const lateError = pastMonthError(incurredOn, officer);
  if (lateError) return NextResponse.json({ error: lateError }, { status: 403 });

  const created = await prisma.charge.create({
    data: {
      memberId: target,
      kind: reimbursement ? "REIMBURSEMENT" : "ONE_OFF",
      amountCents,
      description,
      // The statement a charge lands on follows its date, so an officer can
      // back-date a charge into the month it actually belongs to.
      period: periodOf(incurredOn),
      incurredOn,
      createdById: user.id,
    },
    include: INCLUDE,
  });

  return NextResponse.json(serializeCharge(created, user.id), { status: 201 });
}

/**
 * A PAYMENT line: a member paid the club (stored negative) or the club paid a
 * member out (`paidOut`, stored positive). A removed member may still be paid
 * or pay — that's how their last bill is settled.
 */
async function addPayment(body: Record<string, unknown>, userId: string, officer: boolean) {
  if (!officer) {
    return NextResponse.json(
      { error: "Only the Finance Officer or an admin can record payments." },
      { status: 403 }
    );
  }
  const memberId = typeof body.memberId === "string" ? body.memberId : "";
  if (!memberId) return NextResponse.json({ error: "Pick a member." }, { status: 400 });
  const member = await prisma.user.findUnique({ where: { id: memberId }, select: { id: true } });
  if (!member) return NextResponse.json({ error: "No such member." }, { status: 404 });

  const parsed = parseDollars(body.amountDollars);
  if (parsed === null || parsed <= 0) {
    return NextResponse.json({ error: "Enter the amount paid." }, { status: 400 });
  }
  const paidOut = body.paidOut === true;
  const incurredOn = body.incurredOn ? new Date(String(body.incurredOn)) : new Date();
  if (Number.isNaN(incurredOn.getTime())) {
    return NextResponse.json({ error: "Invalid date." }, { status: 400 });
  }
  const typed = typeof body.description === "string" ? body.description.trim() : "";
  const description = typed || (paidOut ? "Paid out" : "Payment received");

  const created = await prisma.charge.create({
    data: {
      memberId,
      kind: "PAYMENT",
      amountCents: paidOut ? parsed : -parsed,
      description,
      period: periodOf(incurredOn),
      incurredOn,
      createdById: userId,
    },
    include: INCLUDE,
  });
  return NextResponse.json(serializeCharge(created, userId), { status: 201 });
}
