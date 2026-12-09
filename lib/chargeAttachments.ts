// Who may attach a file (a receipt, a bill) to a finance line, and who may
// see one. Pure, so the photo routes and the tests share one answer.
import { can, type Principal } from "@/lib/positions";

interface ChargeOwnership {
  /** Whose statement the line is on; null = the club's own line. */
  memberId: string | null;
  /** Who filed it, when known. */
  createdById: string | null;
}

/**
 * Attach: the member the line is on (their own receipt), whoever filed it
 * (a reimbursement claim, a split they made), or the Finance Officer.
 */
export function canAttachToCharge(
  user: Principal & { id: string },
  line: ChargeOwnership
): boolean {
  if (can(user, "finance:manage")) return true;
  if (line.memberId !== null && line.memberId === user.id) return true;
  return line.createdById !== null && line.createdById === user.id;
}

/**
 * See: the same people, plus anyone who reads the whole club's books
 * (the President). Same privacy rule as the Finances page itself.
 */
export function canSeeChargeAttachment(
  user: Principal & { id: string },
  line: ChargeOwnership
): boolean {
  return canAttachToCharge(user, line) || can(user, "finance:read-all");
}
