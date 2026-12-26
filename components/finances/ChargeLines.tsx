"use client";
// Finances' months and their lines: a table from `sm` up, a stacked list below.
import Link from "next/link";
import { useState, type ReactNode } from "react";
import Badge from "@/components/common/Badge";
import { SM_UP, useMediaQuery } from "@/components/useMediaQuery";
import Button from "@/components/common/Button";
import Card from "@/components/common/Card";
import { formatDay } from "@/lib/dates";
import {
  CHARGE_KIND_LABELS,
  formatMoney,
  formatPeriod,
  isClubLine,
  type ChargeKind,
  type Period,
} from "@/lib/finance";
import PhotoViewer from "@/components/PhotoViewer";
import type { ApiCharge, ApiLedgerMonth } from "@/lib/types";

/** Me, or the whole club. */
export type View = "mine" | "month";

const KIND_TONES: Record<ChargeKind, "gray" | "indigo" | "green" | "amber"> = {
  DUES: "indigo",
  FLIGHT: "gray",
  FUEL_CREDIT: "green",
  ONE_OFF: "amber",
  // Gray with FLIGHT: both are what it cost to go flying, derived from the same
  // log entry. A colour of its own would imply the member has to do something
  // about it.
  LANDING_FEE: "gray",
  // Green with FUEL_CREDIT: both are money coming BACK to the member, and the
  // colour is what makes a credit legible at a glance in a column of debits.
  PAYBACK: "green",
  REIMBURSEMENT: "green",
  // The club's own standing cost (lease, engine reserve) — plain, like the
  // other derived lines; nobody has anything to do about it.
  CLUB_RECURRING: "gray",
  // Money that MOVED between a member and the club — what brings a balance
  // down (or, paid out, settles what the club owed them).
  PAYMENT: "green",
};

/**
 * What a line's buttons do. Void (and its undo) happens on the spot — the row
 * being struck through IS the confirmation, and Restore is right there on the
 * same row. Delete is the one that asks, because it's the one you can't take
 * back. There is no "Paid": a payment is its own line (Dylan, 2026-12-09).
 */
export type LineAction = "void" | "restore" | "edit" | "delete";

// The `sm` breakpoint, as a live boolean. Lines render as a table at or above
// it and as a list below it — one or the other, never both hidden in the DOM,
// so a locator never finds a copy that isn't on screen. The server snapshot
// is irrelevant here (nothing renders until the ledger has loaded on the
// client), and says wide.
function useIsWide(): boolean {
  return useMediaQuery(SM_UP, true);
}

/**
 * A line's description, and for a line a flight wrote (tach time, landing
 * fee, fuel credit) a link to that flight's log entry — Dylan, 2026-12-07:
 * link flights with their transactions. The log opens it by `?open=<id>`.
 */
function ChargeDescription({ charge }: { charge: ApiCharge }) {
  if (!charge.flightId) return <>{charge.description}</>;
  return (
    <Link
      href={`/log?open=${charge.flightId}`}
      className="underline decoration-gray-300 underline-offset-2 hover:decoration-current dark:decoration-gray-600"
    >
      {charge.description}
    </Link>
  );
}

/**
 * Month after month, each under a header that sticks to the top of the
 * scroller while you're inside it — so however far down a long month you are,
 * the month you're reading is named above you.
 */
export function MonthList({
  view,
  months,
  canManage,
  inFlight,
  onAction,
  onAdd,
  finished,
}: {
  view: View;
  months: ApiLedgerMonth[];
  canManage: boolean;
  inFlight: ReadonlySet<string>;
  onAction: (action: LineAction, charge: ApiCharge) => void;
  onAdd: (period: Period) => void;
  finished: boolean;
}) {
  const header = (m: ApiLedgerMonth) => {
    const { owedCents, paymentsCents } = monthFigures(m.charges);
    return (
      <MonthHeader
        period={m.period}
        figure={owedCents}
        payments={paymentsCents}
        actions={
          canManage ? (
            <>
              {view === "month" && (
                <Button
                  size="sm"
                  variant="secondary"
                  onClick={() => onAdd(m.period)}
                  aria-label={`Add transaction in ${formatPeriod(m.period)}`}
                  title={`Add transaction in ${formatPeriod(m.period)}`}
                >
                  +
                </Button>
              )}
            </>
          ) : null
        }
      />
    );
  };

  const lineProps = { canManage, inFlight, onAction };

  // Me keeps every month (an empty month is an answer: nothing was billed);
  // Club skips months with no lines.
  const shown = months
    .map((m) => ({ ...m, lines: m.charges }))
    .filter((m) => m.lines.length > 0 || view !== "month");

  if (shown.length === 0 && finished) {
    return (
      <Card>
        <p className="text-sm text-gray-500 dark:text-gray-400">
          No charges yet.
        </p>
      </Card>
    );
  }

  if (view === "month") {
    return (
      <>
        {shown.map((m) => (
          <section
            key={m.period}
            aria-label={formatPeriod(m.period)}
            data-period={m.period}
          >
            {header(m)}
            <Card>
              <ChargeLines
                caption={`Charges for ${formatPeriod(m.period)}`}
                charges={m.lines}
                showMember
                {...lineProps}
              />
            </Card>
          </section>
        ))}
      </>
    );
  }

  return (
    <>
      {shown.map((m) => (
        <section key={m.period} aria-label={formatPeriod(m.period)} className="space-y-3">
          {header(m)}
          {m.lines.length === 0 ? (
            <p className="px-1 text-sm text-gray-500 dark:text-gray-400">
              No charges.
            </p>
          ) : (
            <Card>
              <ChargeLines
                caption={`Your charges for ${formatPeriod(m.period)}`}
                charges={m.lines}
                {...lineProps}
              />
            </Card>
          )}
        </section>
      ))}
    </>
  );
}

function MonthHeader({
  period,
  figure,
  payments,
  actions,
}: {
  period: Period;
  /** What the month's charges come to (credits taken off), payments aside. */
  figure: number;
  /** What was paid in that month, net of payouts — shown only when nonzero. */
  payments: number;
  actions?: ReactNode;
}) {
  return (
    // `top-0` of the app's scroller, not the window: the top bar lives
    // outside the scroller, so the header parks directly under it. Bleeds to
    // the column's edges (-mx-4 px-4) with the page's own ground behind it,
    // so rows slide UNDER it rather than through it.
    <div className="sticky top-0 z-10 -mx-4 mb-3 flex items-center justify-between gap-3 bg-gray-50/95 px-4 py-2 backdrop-blur dark:bg-gray-900/95">
      <div className="min-w-0">
        <h2 className="text-base font-semibold leading-tight">{formatPeriod(period)}</h2>
        <p className="text-xs text-gray-500 dark:text-gray-400">
          <span className={`tabular font-semibold ${figureTone(figure)}`}>
            {formatMoney(figure)}
          </span>{" "}
          {figure < 0 ? "owed back" : "owed"}
          {payments !== 0 && (
            <>
              {" · "}
              <span className="tabular font-semibold text-green-600 dark:text-green-400">
                {formatMoney(Math.abs(payments))}
              </span>{" "}
              {payments > 0 ? "paid" : "paid out"}
            </>
          )}
        </p>
      </div>
      {actions && <div className="flex shrink-0 items-center gap-2">{actions}</div>}
    </div>
  );
}

interface LineProps {
  caption: string;
  charges: ApiCharge[];
  /** The by-month view's lines come from every member, so name them. */
  showMember?: boolean;
  canManage: boolean;
  /** Lines with a write in flight — their buttons are locked until it lands. */
  inFlight: ReadonlySet<string>;
  onAction: (action: LineAction, charge: ApiCharge) => void;
}

/**
 * A statement's lines: a real table from `sm` up (dates under dates, amounts
 * under amounts — what makes a column of money scannable), and a stacked list
 * on a phone, where the same five columns plus three buttons had nowhere to
 * go but sideways.
 *
 * A VOIDED line is struck through on the whole row, because with no dialog
 * the row is the confirmation; Restore is the undo, beside the trash can.
 */
function ChargeLines(props: LineProps) {
  const wide = useIsWide();
  return wide ? <ChargeTable {...props} /> : <ChargeList {...props} />;
}

/** A line's state, as the `data-state` the rows carry (and e2e reads). */
function lineState(charge: ApiCharge): "voided" | "open" {
  if (charge.voided) return "voided";
  return "open";
}

/**
 * A month header's two figures, member lines only (a club line is nobody's
 * debt): what the month's charges come to, credits taken off, and what was
 * PAID that month (payments in less payouts, as a positive "paid in").
 */
function monthFigures(lines: ApiCharge[]): { owedCents: number; paymentsCents: number } {
  let owedCents = 0;
  let paymentsCents = 0;
  for (const c of lines) {
    if (c.voided || isClubLine(c)) continue;
    if (c.kind === "PAYMENT") paymentsCents -= c.amountCents;
    else owedCents += c.amountCents;
  }
  return { owedCents, paymentsCents };
}

/** The bracket beside the club balance: what members still owe, or are owed. */
export function unsettledNote(cents: number): string | undefined {
  if (cents > 0) return `missing ${formatMoney(cents)}`;
  if (cents < 0) return `owes ${formatMoney(-cents)}`;
  return undefined;
}

/** A month's outstanding figure: green when it's money owed back, plain at zero. */
export function figureTone(cents: number): string {
  if (cents < 0) return "text-green-600 dark:text-green-400";
  if (cents > 0) return "text-gray-900 dark:text-gray-100";
  return "";
}

/** The row's look for its state — faded when voided. */
function rowTone(charge: ApiCharge): string {
  if (charge.voided) return "opacity-60";
  return "";
}

/** Text in a voided row: struck through. */
function textTone(charge: ApiCharge): string {
  if (charge.voided) return "text-gray-400 line-through dark:text-gray-500";
  return "";
}

function ChargeTable({
  caption,
  charges,
  showMember = false,
  canManage,
  inFlight,
  onAction,
}: LineProps) {
  return (
    // Bleeds to the card's edges (-mx-4, the Card's own padding) so the row
    // dividers run the full width of the card; the first and last cells put
    // the padding back inside the row.
    <div className="-mx-4 overflow-x-auto">
      <table className="w-full border-collapse text-sm">
        <caption className="sr-only">{caption}</caption>
        <thead>
          <tr className="border-b border-gray-200 text-xs uppercase tracking-wide text-gray-500 dark:border-gray-700 dark:text-gray-400">
            <th scope="col" className="py-1.5 pl-4 pr-3 text-left font-medium">
              Date
            </th>
            {showMember && (
              <th scope="col" className="py-1.5 pr-3 text-left font-medium">
                Member
              </th>
            )}
            <th scope="col" className="py-1.5 pr-3 text-left font-medium">
              Type
            </th>
            <th scope="col" className="py-1.5 pr-3 text-left font-medium">
              Description
            </th>
            <th
              scope="col"
              className={`py-1.5 text-right font-medium ${canManage ? "pr-1" : "pr-4"}`}
            >
              Amount
            </th>
            {canManage && (
              <th scope="col" className="py-1.5 pl-3 pr-4 text-right font-medium">
                <span className="sr-only">Actions</span>
              </th>
            )}
          </tr>
        </thead>

        <tbody className="divide-y divide-gray-100 dark:divide-gray-700">
          {charges.map((charge) => {
            const text = textTone(charge);
            return (
              <tr
                key={charge.id}
                className={rowTone(charge)}
                data-state={lineState(charge)}
              >
                <td
                  className={`whitespace-nowrap py-2 pl-4 pr-3 ${
                    text || "text-gray-500 dark:text-gray-400"
                  }`}
                >
                  {formatDay(new Date(charge.incurredOn))}
                </td>
                {showMember && (
                  <td className={`whitespace-nowrap py-2 pr-3 ${text}`}>
                    <MemberName charge={charge} />
                  </td>
                )}
                <td className="py-2 pr-3">
                  <Badge tone={KIND_TONES[charge.kind]}>{CHARGE_KIND_LABELS[charge.kind]}</Badge>
                </td>
                <td className={`py-2 pr-3 ${text}`}>
                  <ChargeDescription charge={charge} />
                  <LineState charge={charge} />
                </td>
                <td
                  className={`tabular whitespace-nowrap py-2 text-right font-medium ${
                    canManage ? "pr-1" : "pr-4"
                  } ${amountTone(charge)}`}
                >
                  {formatMoney(charge.amountCents)}
                </td>
                {canManage && (
                  <td className="py-1.5 pl-3 pr-4">
                    <LineActions
                      charge={charge}
                      busy={inFlight.has(charge.id)}
                      onAction={onAction}
                    />
                  </td>
                )}
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

/**
 * The phone shape: one line per entry, the description and the amount on the
 * first row (the two things you're reading for), when/what/state beneath in
 * small type, and the officer's buttons on their own row so they're thumb-
 * sized rather than squeezed into a column.
 */
function ChargeList({
  caption,
  charges,
  showMember = false,
  canManage,
  inFlight,
  onAction,
}: LineProps) {
  return (
    <ul aria-label={caption} className="-mx-4 -my-1 divide-y divide-gray-100 dark:divide-gray-700">
      {charges.map((charge) => (
        <li
          key={charge.id}
          className={`px-4 py-2.5 ${rowTone(charge)}`}
          data-state={lineState(charge)}
        >
          <div className="flex items-start justify-between gap-3">
            <p className={`min-w-0 text-sm font-medium ${textTone(charge)}`}>
              <ChargeDescription charge={charge} />
            </p>
            <span className={`tabular shrink-0 text-sm font-semibold ${amountTone(charge)}`}>
              {formatMoney(charge.amountCents)}
            </span>
          </div>
          <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-gray-500 dark:text-gray-400">
            <span>{formatDay(new Date(charge.incurredOn))}</span>
            {showMember && (
              <span>
                · <MemberName charge={charge} />
              </span>
            )}
            <Badge tone={KIND_TONES[charge.kind]}>{CHARGE_KIND_LABELS[charge.kind]}</Badge>
            <LineState charge={charge} />
          </div>
          {canManage && (
            <div className="mt-2">
              <LineActions
                charge={charge}
                busy={inFlight.has(charge.id)}
                onAction={onAction}
              />
            </div>
          )}
        </li>
      ))}
    </ul>
  );
}

function MemberName({ charge }: { charge: ApiCharge }) {
  return charge.member ? (
    <>{charge.member.name}</>
  ) : (
    <span className="italic text-gray-500 dark:text-gray-400">Club</span>
  );
}

/**
 * Beside a line: "voided", a paperclip count when it has attachments, and on
 * a CLUB line the day the club paid it out (a record, from the pencil).
 */
function LineState({ charge }: { charge: ApiCharge }) {
  // Which attachment is open full screen, if any.
  const [viewing, setViewing] = useState<number | null>(null);
  // One paperclip per attachment, each opening it — the reader's way in; an
  // officer adds and removes them from the pencil.
  const clip =
    charge.photos.length > 0 ? (
      <span className="ml-2 inline-flex items-center gap-1 align-middle text-xs">
        {charge.photos.map((p, i) => (
          <button
            type="button"
            key={p.id}
            onClick={(e) => {
              e.stopPropagation();
              setViewing(i);
            }}
            aria-label={`Attachment ${i + 1}`}
            title={p.caption ?? `Attachment ${i + 1}`}
            className="hover:opacity-70"
          >
            📎
          </button>
        ))}
        <PhotoViewer photos={charge.photos} openAt={viewing} onClose={() => setViewing(null)} label="Attachment" />
      </span>
    ) : null;
  if (charge.voided) {
    return (
      <>
        <span className="ml-2 inline-block align-middle text-xs uppercase tracking-wide text-gray-400">
          voided
        </span>
        {clip}
      </>
    );
  }
  if (!isClubLine(charge) || !charge.paidAt) return clip;
  return (
    <>
      <span
        className="ml-2 inline-block align-middle text-xs text-gray-500 dark:text-gray-400"
        title={charge.paidBy ? `Recorded by ${charge.paidBy.name}` : undefined}
      >
        paid {formatDay(new Date(charge.paidAt))}
      </span>
      {clip}
    </>
  );
}

function amountTone(charge: ApiCharge): string {
  if (charge.voided) return "text-gray-400 line-through dark:text-gray-500";
  return charge.amountCents < 0 ? "text-green-600 dark:text-green-400" : "";
}

/**
 * Void · ✎ · 🗑, on every line. Void's undo is Restore on the same spot. The
 * pencil opens Edit (amount, wording, date, attachments, and on a club line
 * the day it was paid out). Only the trash can asks first — it's the one
 * action with no undo.
 */
function LineActions({
  charge,
  busy,
  onAction,
}: {
  charge: ApiCharge;
  busy: boolean;
  onAction: (action: LineAction, charge: ApiCharge) => void;
}) {
  const voided = charge.voided;
  return (
    <div className="flex items-center justify-end gap-1.5">
      {voided ? (
        <Button size="sm" variant="secondary" disabled={busy} onClick={() => onAction("restore", charge)}>
          Restore
        </Button>
      ) : (
        <Button
          size="sm"
          variant="secondary"
          disabled={busy}
          onClick={() => onAction("void", charge)}
        >
          Void
        </Button>
      )}
      <button
        type="button"
        onClick={() => onAction("edit", charge)}
        disabled={busy}
        aria-label="Edit"
        title="Edit"
        className="rounded-lg p-1.5 text-gray-400 transition-colors hover:bg-gray-100 hover:text-gray-700 disabled:opacity-50 dark:hover:bg-gray-800 dark:hover:text-gray-200"
      >
        <PencilIcon />
      </button>
      <button
        type="button"
        onClick={() => onAction("delete", charge)}
        disabled={busy}
        aria-label="Delete"
        title="Delete"
        className="rounded-lg p-1.5 text-gray-400 transition-colors hover:bg-red-50 hover:text-red-600 disabled:opacity-50 dark:hover:bg-red-900/30 dark:hover:text-red-400"
      >
        <TrashIcon />
      </button>
    </div>
  );
}

function PencilIcon() {
  return (
    <svg viewBox="0 0 20 20" fill="currentColor" aria-hidden="true" className="h-4 w-4">
      <path d="M2.695 14.763l-1.262 3.154a.5.5 0 0 0 .65.65l3.155-1.262a4 4 0 0 0 1.343-.885L17.5 5.5a2.121 2.121 0 0 0-3-3L3.58 13.42a4 4 0 0 0-.885 1.343Z" />
    </svg>
  );
}

function TrashIcon() {
  return (
    <svg viewBox="0 0 20 20" fill="currentColor" aria-hidden="true" className="h-4 w-4">
      <path
        fillRule="evenodd"
        d="M8.75 1A2.75 2.75 0 0 0 6 3.75v.443c-.795.077-1.584.176-2.365.298a.75.75 0 1 0 .23 1.482l.149-.022.841 10.518A2.75 2.75 0 0 0 7.596 19h4.807a2.75 2.75 0 0 0 2.742-2.53l.841-10.52.149.023a.75.75 0 0 0 .23-1.482A41.03 41.03 0 0 0 14 4.193V3.75A2.75 2.75 0 0 0 11.25 1h-2.5ZM10 4c.84 0 1.673.025 2.5.075V3.75c0-.69-.56-1.25-1.25-1.25h-2.5c-.69 0-1.25.56-1.25 1.25v.325C8.327 4.025 9.16 4 10 4ZM8.58 7.72a.75.75 0 0 0-1.5.06l.3 7.5a.75.75 0 1 0 1.5-.06l-.3-7.5Zm4.34.06a.75.75 0 1 0-1.5-.06l-.3 7.5a.75.75 0 1 0 1.5.06l.3-7.5Z"
        clipRule="evenodd"
      />
    </svg>
  );
}
