// What an officer's Edit (the pencil beside a line's trash can) may change on
// one statement line, as rules: the amount, the wording, the DATE it was
// incurred (which also moves the line to that date's month) and the date it
// was PAID. Pure, so the route stays a thin wrapper and the rules are tested.
//
// One refusal is the point of this file: a dues or payback line can't be
// moved to another MONTH. It exists because its rule bills that month, so
// moving it away would have the next read of the month write it straight
// back — the member billed twice. Its day within the month is free to change.
//
// A CLUB line may carry a paid date (Dylan, 2026-12-09): when the club paid
// another party — a record only, the club balance counts it either way. A
// member line has none: balances run, and money paid is its own PAYMENT line.
import { parseDollars, periodOf } from "@/lib/finance";

/** The stored line, as far as the rules need it. */
export interface EditableCharge {
  memberId: string | null;
  recurringChargeId: string | null;
  period: string;
  paidAt: Date | null;
}

export type ChargeEdit =
  | { ok: true; data: Record<string, unknown> }
  | { ok: false; error: string };

/**
 * A day from the form ("YYYY-MM-DD") or a full ISO stamp, as a Date. A bare
 * day is read as NOON club time, the same as a new line (AddMoneyModal), so
 * it can't slip into the next or previous day — or month — by timezone.
 */
export function parseLineDate(input: unknown): Date | null {
  if (typeof input !== "string" || !input.trim()) return null;
  const raw = input.trim();
  const date = /^\d{4}-\d{2}-\d{2}$/.test(raw) ? new Date(`${raw}T12:00:00`) : new Date(raw);
  return Number.isNaN(date.getTime()) ? null : date;
}

/**
 * The Prisma `data` for an edit, or why it's refused. Only the fields the
 * body names are touched; `paidById` is set to `officerId` when the paid date
 * is set, since whoever states when it was paid is vouching for it.
 */
export function chargeEditData(
  existing: EditableCharge,
  body: Record<string, unknown>,
  officerId: string
): ChargeEdit {
  const data: Record<string, unknown> = {};

  if ("amountDollars" in body) {
    const amountCents = parseDollars(body.amountDollars);
    if (amountCents === null || amountCents === 0) {
      return { ok: false, error: "Enter an amount (negative for a credit)." };
    }
    data.amountCents = amountCents;
  }

  if (typeof body.description === "string") {
    const description = body.description.trim();
    if (!description) return { ok: false, error: "Say what the charge is for." };
    data.description = description;
  }

  if ("incurredOn" in body) {
    const incurredOn = parseLineDate(body.incurredOn);
    if (!incurredOn) return { ok: false, error: "Enter the line's date." };
    const period = periodOf(incurredOn);
    if (existing.recurringChargeId && period !== existing.period) {
      return {
        ok: false,
        error:
          "A monthly line belongs to its month — pick a day in the same month, or void it.",
      };
    }
    data.incurredOn = incurredOn;
    data.period = period;
  }

  if ("paidOn" in body) {
    if (existing.memberId) {
      return { ok: false, error: "Add a payment instead — member lines have no paid date." };
    }
    // A blank box clears the date.
    if (body.paidOn === null || body.paidOn === "") {
      data.paidAt = null;
      data.paidById = null;
      return { ok: true, data };
    }
    const paidAt = parseLineDate(body.paidOn);
    if (!paidAt) return { ok: false, error: "Enter the day it was paid." };
    if (paidAt.getTime() > Date.now() + 24 * 60 * 60 * 1000) {
      return { ok: false, error: "A paid date can't be in the future." };
    }
    data.paidAt = paidAt;
    data.paidById = officerId;
  }

  return { ok: true, data };
}
