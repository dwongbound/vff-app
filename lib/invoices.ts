// What the Finance Officer's monthly invoice SAYS — pure, so the wording and
// the arithmetic can be tested without a mail server. The email is a short
// note; every line and figure is in the attached PDF statement
// (lib/invoicePdf.ts).
//
// Two scopes, the two questions an officer asks at the start of a month:
//
//   a month ("2026-09")  the statement for that month: every standing line
//                        in it, payments included, and — in big type — what
//                        the month's own lines come to. Under it, quieter,
//                        the member's TOTAL balance as of the day it's sent
//                        (Dylan, 2026-12-11), because a member who reads
//                        "September: $0" while August is unpaid has been
//                        misled.
//   "all"                everything still unpaid, whenever it was billed,
//                        oldest first, grouped by month — the "here's what
//                        you owe the club" letter.
//
// Voided lines never appear (an invoice asks for money, and a voided line
// asks for none); the app's statement still shows them struck through for the
// member who wants the history.
//
// Every member in the club gets one, even with nothing on it (Dylan,
// 2026-12-07): a $0.00 statement says "nothing due" and still goes out, so a
// member never has to wonder whether they were forgotten.
import { CLUB_NAME, CLUB_TIME_ZONE } from "./constants";
import {
  CHARGE_KIND_LABELS,
  formatPeriod,
  isPeriod,
  type ChargeKind,
  type Period,
} from "./finance";
import { paymentNote, statementPdf, statementTotals, type Statement } from "./invoicePdf";
import { escapeHtml } from "./markdown";

/** A month, or every unpaid line whenever it was billed. */
export type InvoiceScope = Period | "all";

export function isInvoiceScope(value: unknown): value is InvoiceScope {
  return value === "all" || isPeriod(value);
}

/** "September 2026", or "All activity". */
export function scopeLabel(scope: InvoiceScope): string {
  return scope === "all" ? "All activity" : formatPeriod(scope);
}

/** The subset of a Charge an invoice needs. */
export interface InvoiceCharge {
  kind: ChargeKind;
  amountCents: number;
  description: string;
  period: Period;
  incurredOn: Date | string;
  voided: boolean;
}

/**
 * The lines this scope puts on the invoice, oldest first: a month's standing
 * lines (payments included), or every standing line for "all".
 */
export function invoiceLines<T extends InvoiceCharge>(scope: InvoiceScope, charges: T[]): T[] {
  return charges
    .filter((c) => !c.voided)
    .filter((c) => scope === "all" || c.period === scope)
    .sort((a, b) => new Date(a.incurredOn).getTime() - new Date(b.incurredOn).getTime());
}

export interface InvoiceInput {
  scope: InvoiceScope;
  memberName: string;
  /** Every one of the member's lines the route read — `invoiceLines` narrows. */
  charges: InvoiceCharge[];
  /** What the member owes across ALL months (positive = owes the club). */
  balanceDueCents: number;
  /** For a month: the running balance before it (every earlier month). */
  previousBalanceCents?: number;
  /** The officer sending it, named in the sign-off. */
  officerName: string;
  /** Where "see it in the app" links to — the Finances page. */
  financesUrl: string;
}

export interface InvoiceAttachment {
  filename: string;
  content: Uint8Array<ArrayBuffer>;
}

export interface Invoice {
  subject: string;
  text: string;
  html: string;
  /** The statement itself, as a PDF: every line and every figure lives here. */
  attachment: InvoiceAttachment;
  /** The amount the invoice is FOR: a month's outstanding, or everything owed. */
  amountDueCents: number;
  lineCount: number;
}

/**
 * Never null: a scope with nothing in it is a $0.00 statement, still sent.
 *
 * The email itself carries NO money (Dylan, 2026-11-16): it says what's
 * attached, how to pay and where to ask, and the figures live in the PDF —
 * one document a member can file, forward or print, rather than a table
 * that every mail client lays out differently.
 */
export function invoiceFor(input: InvoiceInput, issuedOn: Date = new Date()): Invoice {
  const lines = invoiceLines(input.scope, input.charges);

  const rows = lines.map((line) => ({
    date: shortDate(line.incurredOn),
    month: line.period,
    what: line.description || CHARGE_KIND_LABELS[line.kind],
    kind: CHARGE_KIND_LABELS[line.kind],
    amountCents: line.amountCents,
    payment: line.kind === "PAYMENT",
  }));
  const previousBalanceCents = input.scope === "all" ? 0 : (input.previousBalanceCents ?? 0);
  // The PDF's own headline, so the figure recorded for the send is the one the
  // member read: a month's own lines (charges − owed − payments, Dylan
  // 2026-12-11), or the whole running balance on the all-activity statement.
  const sums = statementTotals(rows, previousBalanceCents);
  const amountDueCents = input.scope === "all" ? sums.dueCents : sums.monthCents;
  const label = scopeLabel(input.scope);
  const firstName = input.memberName.split(/\s+/)[0] || input.memberName;

  const subject =
    input.scope === "all"
      ? `${CLUB_NAME}: what you owe the club`
      : `${CLUB_NAME} statement for ${label}`;


  const statement: Statement = {
    title: input.scope === "all" ? "Account statement" : `Statement for ${label}`,
    label,
    grouped: input.scope === "all",
    memberName: input.memberName,
    rows,
    previousBalanceCents,
    balanceDueCents: input.scope === "all" ? null : input.balanceDueCents,
    financesUrl: input.financesUrl,
    issuedOn,
  };
  const attachment: InvoiceAttachment = {
    filename: attachmentName(input.scope, input.memberName),
    content: statementPdf(statement),
  };

  // A credit statement asks for nothing, so it says how the member is paid back
  // instead — judged on the WHOLE balance, the same as the PDF's box.
  const instructions = paymentNote(input.scope === "all" ? amountDueCents : input.balanceDueCents).text;

  const intro =
    input.scope === "all"
      ? `Attached is a statement of everything on your ${CLUB_NAME} account.`
      : `Attached is your ${CLUB_NAME} statement for ${label}.`;

  const text = [
    `Hi ${firstName},`,
    "",
    intro,
    "",
    instructions,
    "",
    `You can also see every line in the app: ${input.financesUrl}`,
    "",
    "Questions? Contact the finance officer.",
    "",
    input.officerName,
    CLUB_NAME,
  ].join("\n");

  // Every interpolated string is escaped: names are typed by members, and
  // this lands in a mail client.
  const e = escapeHtml;
  const html =
    `<div style="font-family:-apple-system,Segoe UI,Helvetica,Arial,sans-serif;font-size:15px;line-height:1.5;color:#111;max-width:560px;">` +
    `<p>Hi ${e(firstName)},</p>` +
    `<p>${e(intro)}</p>` +
    `<p style="padding:12px 14px;background:#fdf1ea;border-left:4px solid #c64912;margin:16px 0;">${e(instructions)}</p>` +
    `<p><a href="${e(input.financesUrl)}">See every line in the app</a></p>` +
    `<p style="color:#555;">Questions? Contact the finance officer.</p>` +
    `<p>${e(input.officerName)}<br>${e(CLUB_NAME)}</p>` +
    `</div>`;

  return { subject, text, html, attachment, amountDueCents, lineCount: lines.length };
}

/** "VFF statement 2026-08 - Alex Rivera.pdf" / "VFF account - Alex Rivera.pdf". */
export function attachmentName(scope: InvoiceScope, memberName: string): string {
  // Only characters every mail client and file system is happy with.
  const who = memberName.replace(/[^A-Za-z0-9 .'-]+/g, "").replace(/\s+/g, " ").trim() || "member";
  const what = scope === "all" ? "VFF account" : `VFF statement ${scope}`;
  return `${what} - ${who}.pdf`;
}

function shortDate(value: Date | string): string {
  return new Date(value).toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    timeZone: CLUB_TIME_ZONE,
  });
}

/**
 * The address an invoice goes to. `email` is optional on an account, but the
 * username is the email you signed up with, so it's the fallback — when it
 * looks like one.
 */
export function invoiceAddress(user: { email: string | null; username: string }): string | null {
  const candidate = user.email?.trim() || user.username.trim();
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(candidate) ? candidate : null;
}
