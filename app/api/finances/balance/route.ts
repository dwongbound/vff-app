// POST /api/finances/balance — the Finance Officer sets the club balance.
//
// Body: { balanceDollars } — what the club actually holds, as the officer
// reads it off the bank. Needs `finance:manage`.
//
// The balance stays a SUM of the books (see `clubBalanceCents`); setting it
// writes one club line for the difference (`balanceAdjustment`), dated today.
// That line is the new source of truth every later payment and club line
// moves from, and it stays on the books as the record of the reset — who, from
// what, to what — so an officer can void it to undo one. Computed here rather
// than sent by the page so two officers can't each subtract a stale figure.
import { NextResponse } from "next/server";
import { getSessionUser } from "@/lib/auth";
import { balanceAdjustment, parseDollars, periodOf } from "@/lib/finance";
import { clubBalanceCents } from "@/lib/ledger";
import { can } from "@/lib/positions";
import { prisma } from "@/lib/prisma";

/** Set the club balance; answers with the balance as it now stands. */
export async function POST(req: Request) {
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ error: "Not signed in." }, { status: 401 });
  if (!can(user, "finance:manage")) {
    return NextResponse.json(
      { error: "Only the Finance Officer or an admin can set the club balance." },
      { status: 403 }
    );
  }

  const body = await req.json().catch(() => null);
  const targetCents = parseDollars(body?.balanceDollars);
  if (targetCents === null) {
    return NextResponse.json({ error: "Enter the club balance." }, { status: 400 });
  }

  const currentCents = await clubBalanceCents();
  const adjustment = balanceAdjustment(currentCents, targetCents);
  if (adjustment) {
    const today = new Date();
    await prisma.charge.create({
      data: {
        memberId: null,
        kind: "ONE_OFF",
        amountCents: adjustment.amountCents,
        description: adjustment.description,
        period: periodOf(today),
        incurredOn: today,
        createdById: user.id,
      },
    });
  }

  return NextResponse.json({ balanceCents: targetCents, changed: adjustment !== null });
}
