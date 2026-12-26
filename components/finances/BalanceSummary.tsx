"use client";
// The headline card on Finances: what you owe, or what the club is worth.
import { type ReactNode } from "react";
import Button from "@/components/common/Button";
import Card from "@/components/common/Card";
import { clubPosition, formatMoney } from "@/lib/finance";
import type { ApiUserSummary } from "@/lib/types";

import { unsettledNote } from "@/components/finances/ChargeLines";

/**
 * The bottom line, across every month — the figure the page is for.
 *
 * Mine: what you owe right now, and the COLOUR says which way before the
 * number does — red when you owe the club, green when it owes you, neutral
 * when you're square. A figure whose meaning depends on reading the small
 * label above it is one people misread.
 *
 * Club: what members owe the club and what the club owes members, kept apart
 * (see `clubPosition`); the club's own lines, which are nobody's; and the
 * CLUB BALANCE — what the club is WORTH, i.e. every line that has actually
 * been paid — with what's still unsettled beside it in brackets. Each
 * member's own balance sits beneath for anyone wondering who.
 */
export default function BalanceSummary({
  club,
  members,
  paidCents,
  outstandingCents,
  selected = null,
  onSelect,
  onSendInvoices,
  onChangeBalance,
}: {
  club: boolean;
  members: { member: ApiUserSummary; outstandingCents: number }[];
  paidCents: number;
  outstandingCents: number;
  /** The member the list is narrowed to, if any — their chip reads as pressed. */
  selected?: string | null;
  onSelect?: (memberId: string) => void;
  /**
   * The Finance Officer's "Send invoices" — here, on the card that answers
   * "who owes what", because emailing each of them their statement is the
   * next thing that question leads to. Absent for a read-only club viewer.
   */
  onSendInvoices?: () => void;
  /**
   * The Finance Officer's "Change" under the club balance: type what the bank
   * holds and the books are brought to it (`SetBalanceModal`). Absent for
   * anyone else.
   */
  onChangeBalance?: () => void;
}) {
  if (!club) {
    let tone: "owe" | "owed" | "settled" = "settled";
    if (outstandingCents > 0) tone = "owe";
    if (outstandingCents < 0) tone = "owed";
    const styles = {
      owe: {
        card: "border-red-200 bg-red-50 dark:border-red-900/60 dark:bg-red-950/30",
        amount: "text-red-600 dark:text-red-400",
        verdict: "You owe",
      },
      owed: {
        card: "border-green-200 bg-green-50 dark:border-green-900/60 dark:bg-green-950/30",
        amount: "text-green-600 dark:text-green-400",
        verdict: "Owed to you",
      },
      settled: {
        card: "",
        amount: "text-gray-900 dark:text-gray-100",
        verdict: "Settled",
      },
    }[tone];
    // The verdict and the amount share ONE line, the note runs full width
    // beneath: as two columns, a phone squeezed the note into a narrow strip
    // that wrapped to three lines beside a huge figure.
    return (
      <Card className={`space-y-1 ${styles.card}`}>
        <h2 className="text-xs font-medium uppercase tracking-wide text-gray-500 dark:text-gray-400">
          Your balance
        </h2>
        <div className="flex items-baseline justify-between gap-3" data-tone={tone}>
          <p className={`text-base font-semibold ${styles.amount}`}>{styles.verdict}</p>
          <p className={`tabular shrink-0 text-2xl font-bold sm:text-3xl ${styles.amount}`}>
            {formatMoney(Math.abs(outstandingCents))}
          </p>
        </div>
        <p className="text-xs text-gray-500 dark:text-gray-400">
          Every charge, less every payment
        </p>
      </Card>
    );
  }

  const { owedToClubCents, owedByClubCents } = clubPosition(
    members.map((m) => m.outstandingCents)
  );
  // Every member is listed, $0.00 included (Dylan, 2026-12-07): who owes
  // what first, then the settled, then those the club owes, by name within.
  const owing = [...members].sort(
    (a, b) => b.outstandingCents - a.outstandingCents || a.member.name.localeCompare(b.member.name)
  );
  // The balance is money that has MOVED: a member's payment in adds, a payout
  // subtracts, a club line (no member) counts at once, and a member charge
  // changes nothing until a payment meets it. What members still owe, or
  // are owed, is the bracketed figure beside it — positive = money the club
  // is still missing, negative = money it still owes out.
  const unsettled = owedToClubCents - owedByClubCents;

  return (
    <Card className="space-y-3">
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
        <Figure label="Members owe" cents={owedToClubCents} />
        <Figure
          label="Club owes"
          cents={owedByClubCents}
          green={owedByClubCents > 0}
        />
        <Figure
          label="Club balance"
          cents={paidCents}
          aside={unsettledNote(unsettled)}
          hint="money in hand"
          strong
          action={
            onChangeBalance && (
              <button
                type="button"
                onClick={onChangeBalance}
                aria-label="Change club balance"
                // 44px to the touch, the size of the label to the eye: the padding is
                // taken back by the negative margin, so the row keeps its height.
                className="-my-3.5 -mr-2 px-2 py-3.5 text-xs font-medium text-indigo-600 hover:underline dark:text-indigo-400"
              >
                Change
              </button>
            )
          }
        />
      </div>
      {owing.length > 0 && (
        <ul className="flex flex-wrap gap-2 border-t border-gray-100 pt-3 dark:border-gray-700">
          {owing.map(({ member, outstandingCents }) => {
            const on = selected === member.id;
            return (
              <li key={member.id}>
                {/* A chip is a filter: tap it to see only this member's lines,
                    tap it again (or the ✕ above the list) to see everyone. */}
                <button
                  type="button"
                  onClick={() => onSelect?.(member.id)}
                  aria-pressed={on}
                  className={`rounded-full px-2.5 py-0.5 text-xs transition-colors ${
                    on
                      ? "bg-indigo-600 text-white"
                      : "bg-gray-100 hover:bg-gray-200 dark:bg-gray-700/60 dark:hover:bg-gray-700"
                  }`}
                >
                  {member.name}{" "}
                  <span
                    className={`tabular font-semibold ${
                      outstandingCents < 0 && !on ? "text-green-600 dark:text-green-400" : ""
                    }`}
                  >
                    {outstandingCents < 0
                      ? `owed ${formatMoney(-outstandingCents)}`
                      : formatMoney(outstandingCents)}
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      )}
      {onSendInvoices && (
        <div className="border-t border-gray-100 pt-3 dark:border-gray-700">
          <Button
            variant="secondary"
            onClick={onSendInvoices}
            className="min-h-11 w-full sm:min-h-0 sm:w-auto"
          >
            <MailIcon />
            Send invoices
          </Button>
        </div>
      )}
    </Card>
  );
}

/** An envelope — the mark on "Send invoices". */
function MailIcon() {
  return (
    <svg
      viewBox="0 0 20 20"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.6"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      className="h-4 w-4 shrink-0"
    >
      <rect x="2.5" y="4.5" width="15" height="11" rx="2" />
      <path d="m3.5 6 6.5 5 6.5-5" />
    </svg>
  );
}

function Figure({
  label,
  cents,
  aside,
  hint,
  green = false,
  strong = false,
  action,
}: {
  label: string;
  cents: number;
  /** A small control beside the label — the club balance's "Change". */
  action?: ReactNode;
  /** A bracketed note on the same line as the figure — "(missing $40.00)". */
  aside?: string;
  hint?: string;
  green?: boolean;
  strong?: boolean;
}) {
  return (
    <div className={strong ? "rounded-lg bg-indigo-50 px-2 py-1 dark:bg-indigo-900/20" : ""}>
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-xs text-gray-500 dark:text-gray-400">{label}</h2>
        {action}
      </div>
      {/* Wraps rather than overflowing: the bracket sits beside the figure
          when the column has room and drops under it when it doesn't — a
          four-figure balance plus "(missing $2,713.12)" is wider than half a
          phone, and nowrap pushed the whole page sideways. */}
      <p
        className={`tabular flex flex-wrap items-baseline gap-x-1.5 text-xl font-bold ${
          green ? "text-green-600 dark:text-green-400" : ""
        }`}
      >
        <span>{formatMoney(cents)}</span>
        {aside && (
          <span className="whitespace-nowrap text-xs font-medium text-amber-700 dark:text-amber-400">
            ({aside})
          </span>
        )}
      </p>
      {hint && <p className="text-xs text-gray-400 dark:text-gray-500">{hint}</p>}
    </div>
  );
}
