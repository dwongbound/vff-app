// What every finance route loads with a statement line, so `serializeCharge`
// hands the page the same line whichever route it came from.

/** A fuel credit's receipts live on the flight or fill-up that raised it. */
const RECEIPTS = {
  select: { photos: { where: { receipt: true }, orderBy: { createdAt: "asc" as const } } },
} as const;

export const CHARGE_INCLUDE = {
  member: { select: { id: true, name: true, email: true } },
  // Who ticked the line off as settled — money marked paid by nobody
  // in particular is how a statement loses an argument later.
  paidBy: { select: { id: true, name: true, email: true } },
  photos: { orderBy: { createdAt: "asc" as const } },
  flight: RECEIPTS,
  servicing: RECEIPTS,
} as const;
