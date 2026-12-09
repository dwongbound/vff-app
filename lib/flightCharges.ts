// A flight's own statement lines, as its detail view shows them.
//
// Every flight already writes its money with `flightId` set — the tach time
// (FLIGHT), the landing fee (LANDING_FEE) and a fuel credit (FUEL_CREDIT), see
// `syncFlightCharges` in lib/ledger.ts. This is the other direction: from the
// log entry back to those lines (Dylan, 2026-12-07: "link flights with their
// transactions").
//
// Money stays private the same way Finances keeps it: a member sees the lines
// on THEIR OWN statement, a club-wide finance reader sees them all. The flight
// itself is readable by any member, so the filter has to live here.

import type { ChargeKind } from "./finance";

/** One line, as the flight's detail view draws it. */
export interface ApiFlightCharge {
  id: string;
  kind: ChargeKind;
  amountCents: number;
  description: string;
  voided: boolean;
  paidAt: string | null;
}

/** The columns read off a Charge row. */
export interface FlightChargeRow {
  id: string;
  memberId: string | null;
  kind: string;
  amountCents: number;
  description: string;
  voided: boolean;
  paidAt: Date | null;
}

/**
 * The lines this viewer may see, in the wire shape: their own, or every one
 * when they read the whole club's books.
 */
export function visibleFlightCharges(
  rows: FlightChargeRow[],
  viewerId: string,
  readsAll: boolean
): ApiFlightCharge[] {
  return rows
    .filter((row) => readsAll || row.memberId === viewerId)
    .map((row) => ({
      id: row.id,
      kind: row.kind as ChargeKind,
      amountCents: row.amountCents,
      description: row.description,
      voided: row.voided,
      paidAt: row.paidAt?.toISOString() ?? null,
    }));
}

/**
 * Where a line stands, in a word. Balances run (Dylan, 2026-12-09), so a line
 * is either on the books ("Charged") or voided — there's no "paid".
 */
export function flightChargeState(charge: ApiFlightCharge): "Void" | "Charged" {
  return charge.voided ? "Void" : "Charged";
}
