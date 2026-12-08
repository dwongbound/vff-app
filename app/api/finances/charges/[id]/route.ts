// Correct one line on a statement.
//
// PATCH /api/finances/charges/[id] — finance:manage.
//   { voided, voidReason }             — unwind a line, keeping the record.
//   { paid }                           — tick it off as settled, or un-tick it.
//   { amountDollars, description,      — fix a line that was simply wrong:
//     incurredOn, paidOn }               its amount, wording, date (moving it
//                                        to that month) or when it was paid.
//
// Paying and voiding are different claims and are stored separately: a voided
// line should never have stood, a paid one stood and has been met. Only the
// second leaves the month's totals alone (see `totals` in lib/finance.ts).
//
// Voiding rather than deleting is the rule for anything derived: a flight's
// fuel credit that an officer voids stays voided even if the flight is later
// corrected (see lib/ledger.ts), so a decision to unwind something isn't
// silently reversed by an unrelated edit.
//
// DELETE works on every line. A hand-entered one (ONE_OFF, REIMBURSEMENT) is
// removed outright. A DERIVED one can't be — its source row would just write
// it back (dues on the next read of the month, a flight's charge on the next
// edit of the flight) — so it's TOMBSTONED instead: `deletedAt` is set, every
// read skips it, and the row keeps its place in the unique indexes so nothing
// rebuilds over it. Either way it's gone from every statement and total.
import { NextResponse } from "next/server";
import { getCapableUser } from "@/lib/auth";
import { chargeEditData } from "@/lib/chargeEdit";
import { isHandEntered } from "@/lib/finance";
import { isUniqueViolation } from "@/lib/idempotency";
import { prisma } from "@/lib/prisma";
import { serializeCharge } from "@/lib/serialize";

const INCLUDE = {
  member: { select: { id: true, name: true, email: true } },
  // Who ticked the line off as settled — money marked paid by nobody
  // in particular is how a statement loses an argument later.
  paidBy: { select: { id: true, name: true, email: true } },
} as const;

export async function PATCH(
  req: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const officer = await getCapableUser("finance:manage");
  if (!officer) {
    return NextResponse.json(
      { error: "Only the Finance Officer or an admin can change charges." },
      { status: 403 }
    );
  }

  const { id } = await params;
  const body = await req.json().catch(() => null);
  if (!body) {
    return NextResponse.json({ error: "Invalid request." }, { status: 400 });
  }

  const existing = await prisma.charge.findUnique({
    where: { id },
    select: {
      id: true,
      deletedAt: true,
      memberId: true,
      recurringChargeId: true,
      period: true,
      paidAt: true,
    },
  });
  if (!existing || existing.deletedAt) {
    return NextResponse.json({ error: "No such charge." }, { status: 404 });
  }

  const data: Record<string, unknown> = {};

  if (typeof body.voided === "boolean") {
    data.voided = body.voided;
    data.voidReason = body.voided
      ? typeof body.voidReason === "string" && body.voidReason.trim()
        ? body.voidReason.trim()
        : null
      : null;
  }

  // Settled, or un-settled if the officer ticked the wrong row. Deliberately
  // NOT the same write as voiding: this line stood and has been met, so it
  // keeps its amount and simply stops counting toward what's outstanding.
  if (typeof body.paid === "boolean") {
    data.paidAt = body.paid ? new Date() : null;
    data.paidById = body.paid ? officer.id : null;
  }

  // Amount, wording, the line's date (and so its month) and when it was paid
  // — the Edit pencil. The rules live in lib/chargeEdit.ts.
  const edit = chargeEditData(existing, body, officer.id);
  if (!edit.ok) {
    return NextResponse.json({ error: edit.error }, { status: 400 });
  }
  Object.assign(data, edit.data);

  if (Object.keys(data).length === 0) {
    return NextResponse.json({ error: "Nothing to change." }, { status: 400 });
  }

  let updated;
  try {
    updated = await prisma.charge.update({ where: { id }, data, include: INCLUDE });
  } catch (error) {
    // Moving a derived line into a month that already holds its twin trips a
    // unique index (see the Charge model) — say so rather than 500.
    if (isUniqueViolation(error)) {
      return NextResponse.json(
        { error: "That month already has this line — void one of them instead." },
        { status: 409 }
      );
    }
    throw error;
  }

  return NextResponse.json(serializeCharge(updated, officer.id));
}

export async function DELETE(
  _req: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const officer = await getCapableUser("finance:manage");
  if (!officer) {
    return NextResponse.json(
      { error: "Only the Finance Officer or an admin can remove charges." },
      { status: 403 }
    );
  }

  const { id } = await params;
  const existing = await prisma.charge.findUnique({
    where: { id },
    select: { id: true, kind: true, deletedAt: true },
  });
  if (!existing || existing.deletedAt) {
    return NextResponse.json({ error: "No such charge." }, { status: 404 });
  }

  // Hand-entered = written by a person rather than derived from a source row:
  // an officer's one-off, or a reimbursement somebody filed.
  if (isHandEntered(existing.kind)) {
    await prisma.charge.delete({ where: { id } });
  } else {
    await prisma.charge.update({
      where: { id },
      data: { deletedAt: new Date(), deletedById: officer.id },
    });
  }
  return NextResponse.json({ ok: true });
}
