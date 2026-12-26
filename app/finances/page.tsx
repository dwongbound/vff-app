"use client";
// Finances — what you owe the club, every month of it, newest first.
//
// The page used to be one month at a time, behind a month picker. That made
// the question a member actually has — "do I owe anything?" — a question about
// every month at once that could only be asked one month at a time, and an
// unpaid March was invisible to anyone who didn't think to open March. It is
// now one long statement: the balance at the top, the months below it under
// sticky headers, older ones loading as you scroll.
//
// Three views, and the server enforces which of them you can have:
//
//   Mine               every member — your own lines. The privacy rule is the
//                      API's, not a hidden button's.
//   Club               Finance Officer / admin — every member's lines as one
//                      list per month. (A by-person view sat beside it until
//                      2026-12-07; Dylan: "it's the same thing".)
//
// Adding money is ONE "+" for everyone — a dashed panel at the top on a
// desktop, a floating button in the corner on a phone or tablet: a member can
// claim a reimbursement for themselves, and the Finance Officer gets the rest
// — reimburse anyone, charge members (split or each), move the club's own
// funds, and the recurring rules. See components/finances/AddMoneyModal.tsx.
//
// This file is the page's state and layout; the pieces it draws are in
// components/finances (BalanceSummary, ChargeLines, ChargeModals, RecurringModal).
//
// Lines are a TABLE from `sm` up and a stacked LIST below it. A five-column
// table with three buttons per row is unreadable at 402px however it scrolls,
// and a phone is where a member checks what they owe.
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { SM_UP, useMediaQuery } from "@/components/useMediaQuery";
import Button from "@/components/common/Button";
import LoadingDots from "@/components/common/LoadingDots";
import Select from "@/components/common/Select";
import SpreadsheetIcon from "@/components/common/SpreadsheetIcon";
import AddMoneyModal from "@/components/finances/AddMoneyModal";
import ExportFinancesModal from "@/components/finances/ExportFinancesModal";
import SendInvoicesModal from "@/components/finances/SendInvoicesModal";
import { useAircraft } from "@/components/AircraftProvider";
import Floating from "@/components/common/Floating";
import AddFab, { AddFabSpacer } from "@/components/common/AddFab";
import { usePageLoading } from "@/components/LoadingProvider";
import { usePullToRefresh } from "@/components/PullToRefresh";
import { useMe } from "@/components/MeProvider";
import { fetchJsonObject, sendJson } from "@/lib/api";
import { recall, remember } from "@/lib/pageCache";
import { getAppScroller } from "@/lib/appScroll";
import { jumpTarget, monthsToReach } from "@/lib/ledgerView";
import {
  currentPeriod,
  formatPeriod,
  balanceContribution,
  owedContribution,
  periodsBetween,
  type Period,
} from "@/lib/finance";
import type { ApiCharge, ApiLedgerMonth, ApiLedgerPage, ApiUserSummary } from "@/lib/types";

import ErrorLine from "@/components/finances/ErrorLine";
import BalanceSummary from "@/components/finances/BalanceSummary";
import { MonthList, type LineAction, type View } from "@/components/finances/ChargeLines";
import { DeleteLineModal, EditLineModal, SetBalanceModal } from "@/components/finances/ChargeModals";
import RecurringModal from "@/components/finances/RecurringModal";

const VIEW_LABELS: Record<View, string> = {
  mine: "Me",
  month: "Club",
};

/** How many months one scroll-triggered fetch brings in. */
const PAGE_MONTHS = 3;

interface Ledger {
  /** Which scope these months were read for — Mine, or the whole club. */
  club: boolean;
  months: ApiLedgerMonth[];
  nextBefore: Period | null;
  /** Outstanding per member across EVERY month, loaded or not. */
  members: { member: ApiUserSummary; outstandingCents: number }[];
  /** The club's worth across every month — see `balanceContribution`. */
  paidCents: number;
  /** The member the MONTHS were narrowed to (club views), or null for all. */
  member: string | null;
  /** The ledger's span — the month picker's options run newest to oldest. */
  newestPeriod: Period;
  oldestPeriod: Period;
}

/** Where your own statement is remembered between visits (lib/pageCache.ts). */
const MINE_KEY = "ledger:mine";

export default function FinancesPage() {
  const { me } = useMe();
  const { aircraft: fleet, selected } = useAircraft();
  const canManage = me?.capabilities.includes("finance:manage") ?? false;
  const canReadAll = me?.capabilities.includes("finance:read-all") ?? false;
  const canClaim = me?.capabilities.includes("finance:claim-own") ?? false;
  // Any flying member may charge or split with others (lib/positions.ts).
  const canCharge = me?.capabilities.includes("finance:charge") ?? false;
  // More than the claim on offer, so the way in says "Add transaction".
  const addsMoney = canManage || canCharge;

  const [view, setView] = useState<View>("mine");
  const club = view !== "mine" && canReadAll;
  const wide = useMediaQuery(SM_UP, true);
  // One member's lines only — picked from the club summary's chips. Club
  // views only; the server does the narrowing, so every month shown (and
  // every month lazily loaded after it) is that member's.
  const [memberFilter, setMemberFilter] = useState<string | null>(null);
  const filter = club ? memberFilter : null;

  const [ledger, setLedger] = useState<Ledger | null>(() => recall(MINE_KEY));
  const [loadError, setLoadError] = useState<string | null>(null);
  const [loadingMore, setLoadingMore] = useState(false);
  // Bumped by every fresh load, so a page that arrives after the view has
  // moved on (or after a reload) is dropped rather than appended to the wrong
  // list.
  const generation = useRef(0);
  const loadingMoreRef = useRef(false);

  const [addFor, setAddFor] = useState<Period | null>(null);
  const [rulesOpen, setRulesOpen] = useState(false);
  const [exportOpen, setExportOpen] = useState(false);
  const [invoicesOpen, setInvoicesOpen] = useState(false);
  const [balanceOpen, setBalanceOpen] = useState(false);
  // The line a delete has been asked for — the only confirmation on the page.
  const [deleting, setDeleting] = useState<ApiCharge | null>(null);
  const [deleteBusy, setDeleteBusy] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  // The line the pencil opened, for correcting its amount, wording or dates.
  const [editing, setEditing] = useState<ApiCharge | null>(null);
  // Lines with a write in flight: their buttons lock until it lands, so a
  // double tap can't send Void twice or race a Void against its own undo.
  const [inFlight, setInFlight] = useState<ReadonlySet<string>>(new Set());
  // A refused on-the-spot change. The row has already been put back; this
  // says why, in a toast rather than at the top of a page scrolled far away.
  const [toast, setToast] = useState<string | null>(null);
  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 6000);
    return () => clearTimeout(t);
  }, [toast]);

  usePageLoading(ledger === null && loadError === null);

  /**
   * (Re)read from the newest month. `count` is how many months to bring back
   * in one go — after a change, every month already on screen, so the list
   * doesn't collapse back to the top under the officer's thumb.
   */
  const reload = useCallback(
    async (count = PAGE_MONTHS) => {
      const gen = ++generation.current;
      loadingMoreRef.current = false;
      setLoadingMore(false);
      const page = await fetchJsonObject<ApiLedgerPage>(
        `/api/finances/ledger?months=${count}${club ? "&all=1" : ""}${
          filter ? `&member=${encodeURIComponent(filter)}` : ""
        }`
      );
      if (gen !== generation.current) return;
      if (!page) {
        setLoadError("Couldn't load the books. Check your connection and try again.");
        return;
      }
      setLoadError(null);
      const next: Ledger = {
        club: page.clubWide,
        months: page.months,
        nextBefore: page.nextBefore,
        members: page.summary?.members ?? [],
        paidCents: page.summary?.paidCents ?? 0,
        member: filter,
        newestPeriod: page.newestPeriod as Period,
        oldestPeriod: page.oldestPeriod as Period,
      };
      setLedger(next);
      // The page always opens on your own statement, so that's the one worth
      // having to hand for next time.
      if (!next.club) remember(MINE_KEY, next);
    },
    [club, filter]
  );

  useEffect(() => {
    reload();
  }, [reload]);

  // Pull down to re-read whichever view is on screen — Me or Club, narrowed to a member or not — keeping every month already loaded,
  // so the list doesn't collapse back to the top under the thumb that pulled.
  usePullToRefresh(() => reload(Math.max(PAGE_MONTHS, ledger?.months.length ?? 0)));

  const loadMore = useCallback(async () => {
    if (!ledger?.nextBefore || loadingMoreRef.current) return;
    loadingMoreRef.current = true;
    setLoadingMore(true);
    const gen = generation.current;
    const page = await fetchJsonObject<ApiLedgerPage>(
      `/api/finances/ledger?before=${ledger.nextBefore}&months=${PAGE_MONTHS}${
        ledger.club ? "&all=1" : ""
      }${ledger.member ? `&member=${encodeURIComponent(ledger.member)}` : ""}`
    );
    if (gen !== generation.current) return;
    loadingMoreRef.current = false;
    setLoadingMore(false);
    if (!page) {
      setLoadError("Couldn't load older months. Scroll again to retry.");
      return;
    }
    setLedger((current) =>
      current
        ? {
            ...current,
            months: [...current.months, ...page.months],
            nextBefore: page.nextBefore,
          }
        : current
    );
  }, [ledger]);

  // The month picker (Club by month only; Dylan, 2026-12-07). Choosing a
  // month reads every month down to it in ONE request if it isn't loaded yet,
  // then scrolls it to the top — or, since by month skips months with no
  // lines, the nearest older month that has some. The picker always reads
  // "Jump to month" again afterwards: it's a shortcut, not a filter, so the
  // page itself opens exactly as before.
  const [jumpTo, setJumpTo] = useState<Period | null>(null);
  const jump = useCallback(
    async (target: Period) => {
      if (!ledger) return;
      const count = monthsToReach(ledger.nextBefore as Period | null, target);
      if (count > 0 && !loadingMoreRef.current) {
        loadingMoreRef.current = true;
        setLoadingMore(true);
        const gen = generation.current;
        const page = await fetchJsonObject<ApiLedgerPage>(
          `/api/finances/ledger?before=${ledger.nextBefore}&months=${count}${
            ledger.club ? "&all=1" : ""
          }${ledger.member ? `&member=${encodeURIComponent(ledger.member)}` : ""}`
        );
        if (gen !== generation.current) return;
        loadingMoreRef.current = false;
        setLoadingMore(false);
        if (!page) {
          setToast(`Couldn't load ${formatPeriod(target)}. Try again.`);
          return;
        }
        setLedger((cur) =>
          cur
            ? { ...cur, months: [...cur.months, ...page.months], nextBefore: page.nextBefore }
            : cur
        );
      }
      setJumpTo(target);
    },
    [ledger]
  );

  // Scroll once the month is on the page (after the read above has rendered).
  useEffect(() => {
    if (!jumpTo) return;
    const sections = Array.from(
      document.querySelectorAll<HTMLElement>("main section[data-period]")
    );
    const landing = jumpTarget(
      sections.map((el) => el.dataset.period as Period),
      jumpTo
    );
    const el = sections.find((x) => x.dataset.period === landing);
    el?.scrollIntoView({ block: "start" });
    setJumpTo(null);
  }, [jumpTo, ledger]);

  // Lazy loading: a sentinel under the last month, watched against the app's
  // one scroller (the window never scrolls — see lib/appScroll.ts). Visibility
  // is held as STATE rather than acted on in the observer's callback, because
  // the observer only reports changes: if one page doesn't fill the screen the
  // sentinel stays in view, no callback fires, and the effect below is what
  // notices and asks for the next page.
  const [sentinel, setSentinel] = useState<HTMLDivElement | null>(null);
  const [sentinelVisible, setSentinelVisible] = useState(false);
  useEffect(() => {
    if (!sentinel) return;
    const observer = new IntersectionObserver(
      ([entry]) => setSentinelVisible(entry.isIntersecting),
      { root: getAppScroller(), rootMargin: "0px 0px 600px 0px" }
    );
    observer.observe(sentinel);
    return () => observer.disconnect();
  }, [sentinel]);

  // `current` = the ledger matches the scope on screen (Me vs club). The
  // summary is drawn from it as soon as it does; the MONTHS also need the
  // member filter to match — until the narrowed read lands, the list shows a
  // loader, so it's plain that it's being filtered rather than that the
  // other members' lines vanished.
  const current = ledger && ledger.club === club ? ledger : null;
  const listReady = current !== null && current.member === filter;

  useEffect(() => {
    if (sentinelVisible && listReady && current?.nextBefore && !loadingMore) loadMore();
  }, [sentinelVisible, listReady, current, loadingMore, loadMore]);

  /**
   * Fold one line's change into what's loaded, without a round trip.
   *
   * The months on screen take the server's copy of the line; the all-months
   * summary — which covers months that AREN'T loaded, so it can't simply be
   * re-added — takes the DIFFERENCE the change makes to what's outstanding
   * and to what's been paid.
   */
  function applyChange(before: ApiCharge, after: ApiCharge | null) {
    const delta = (after ? owedContribution(after) : 0) - owedContribution(before);
    const paidDelta = (after ? balanceContribution(after) : 0) - balanceContribution(before);
    setLedger((prev) => {
      if (!prev) return prev;
      const l = { ...prev, paidCents: prev.paidCents + paidDelta };
      const months = l.months.map((m) =>
        m.period !== before.period
          ? m
          : {
              ...m,
              charges: after
                ? m.charges.map((c) => (c.id === before.id ? after : c))
                : m.charges.filter((c) => c.id !== before.id),
            }
      );
      const owner = before.member;
      // A club line is never owed by anyone: only the balance moves.
      if (!owner) return { ...l, months };
      const known = l.members.some((m) => m.member.id === owner.id);
      const members = known
        ? l.members.map((m) =>
            m.member.id === owner.id
              ? { ...m, outstandingCents: m.outstandingCents + delta }
              : m
          )
        : [...l.members, { member: owner, outstandingCents: delta }];
      return { ...l, months, members };
    });
  }

  function lock(ids: string[], on: boolean) {
    setInFlight((current) => {
      const next = new Set(current);
      for (const id of ids) {
        if (on) next.add(id);
        else next.delete(id);
      }
      return next;
    });
  }

  /** The line as it will stand once `action` lands — drawn before it does. */
  function predicted(charge: ApiCharge, action: Exclude<LineAction, "delete" | "edit">): ApiCharge {
    switch (action) {
      case "void":
        return { ...charge, voided: true };
      case "restore":
        return { ...charge, voided: false, voidReason: null };
    }
  }

  /**
   * Void / Restore: no dialog. The row changes the moment it's
   * tapped (the change IS the feedback), the server is told, and its copy of
   * the line replaces the guess — or, if it refuses, the row goes back to how
   * it was and a toast says why.
   */
  async function act(action: LineAction, charge: ApiCharge) {
    if (action === "delete") {
      setDeleteError(null);
      setDeleting(charge);
      return;
    }
    if (action === "edit") {
      setEditing(charge);
      return;
    }
    if (inFlight.has(charge.id)) return;
    const guess = predicted(charge, action);
    lock([charge.id], true);
    applyChange(charge, guess);
    const result = await sendJson<ApiCharge>(
      `/api/finances/charges/${charge.id}`,
      "PATCH",
      { voided: action === "void" }
    );
    lock([charge.id], false);
    if (!result.ok || !result.data) {
      applyChange(guess, charge);
      setToast(result.error ?? "Couldn't change that line — it's been put back.");
      return;
    }
    applyChange(guess, result.data);
  }

  async function confirmDelete() {
    if (!deleting) return;
    setDeleteError(null);
    setDeleteBusy(true);
    const result = await sendJson<unknown>(`/api/finances/charges/${deleting.id}`, "DELETE");
    setDeleteBusy(false);
    if (!result.ok) {
      setDeleteError(result.error ?? "Could not delete that line.");
      return;
    }
    applyChange(deleting, null);
    setDeleting(null);
  }

  const outstandingNow = useMemo(
    () => (current ? current.members.reduce((sum, m) => sum + m.outstandingCents, 0) : 0),
    [current]
  );

  if (!ledger && loadError) {
    return (
      <div className="space-y-4">
        <h1 className="text-xl font-bold">Finances</h1>
        <ErrorLine message={loadError} />
        <Button variant="secondary" onClick={() => reload()}>
          Try again
        </Button>
      </div>
    );
  }
  if (!ledger) return null;

  const months = current?.months ?? [];
  const reloadLoaded = () => reload(Math.max(PAGE_MONTHS, months.length));

  // Export opens a window that asks for the months, line items and (officer)
  // people — and reads them itself, so the file doesn't depend on how far down
  // the page you'd scrolled. Its scope is the one the API actually returned
  // (`current.club`, not the switch): the privacy rule is the server's. ONE
  // button, placed by width (beside the title on a phone, with the controls
  // from `sm` up) rather than two copies with one hidden.
  const exportButton = current ? (
    <Button size="sm" variant="secondary" onClick={() => setExportOpen(true)}>
      <SpreadsheetIcon />
      Export
    </Button>
  ) : null;

  return (
    <div className="space-y-4">
      {/* Phone: the title shares its row with Export; the view switch (an
          officer's) and the Everything/Outstanding switch each get a full row
          below — three controls squeezed onto one line was what crammed it.
          From `sm` up: title left, every control in one row on the right. */}
      <header className="flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between">
        <div className="flex items-center justify-between gap-3">
          <h1 className="text-xl font-bold">Finances</h1>
          {!wide && exportButton}
        </div>

        {/* Whose books, and how much of them: the view switch and the
            Everything/Outstanding filter side by side, because together they
            ARE the question the page is answering. */}
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:gap-3">
          {canReadAll && (
            // Full width on a phone, two equal segments.
            <div
              role="group"
              aria-label="Whose books"
              className="grid grid-cols-2 rounded-lg border border-gray-200 p-0.5 dark:border-gray-700 sm:flex"
            >
              {(Object.keys(VIEW_LABELS) as View[]).map((v) => (
                <button
                  key={v}
                  onClick={() => {
                    setView(v);
                    // "Me" is one member already; a club filter doesn't carry.
                    if (v === "mine") setMemberFilter(null);
                  }}
                  aria-pressed={view === v}
                  className={`rounded-md px-2 py-1.5 text-xs font-medium leading-tight sm:px-3 sm:py-1 sm:text-sm ${
                    view === v
                      ? "bg-indigo-600 text-white"
                      : "text-gray-600 dark:text-gray-300"
                  }`}
                >
                  {VIEW_LABELS[v]}
                </button>
              ))}
            </div>
          )}
          {wide && <div className="flex items-center justify-end gap-3">{exportButton}</div>}
        </div>
      </header>

      {loadError && <ErrorLine message={loadError} />}

      {!current ? (
        <div className="flex justify-center py-10">
          <LoadingDots />
        </div>
      ) : (
        <>
          <BalanceSummary
            club={current.club}
            members={current.members}
            paidCents={current.paidCents}
            outstandingCents={outstandingNow}
            selected={filter}
            onSelect={(id) => setMemberFilter((cur) => (cur === id ? null : id))}
            onSendInvoices={canManage ? () => setInvoicesOpen(true) : undefined}
            onChangeBalance={canManage ? () => setBalanceOpen(true) : undefined}
          />

          {filter && (
            <div className="flex items-center gap-2 text-sm">
              <span className="text-gray-500 dark:text-gray-400">Only</span>
              <button
                type="button"
                onClick={() => setMemberFilter(null)}
                aria-label={`Clear filter: ${filterName(current.members, filter)}`}
                className="inline-flex items-center gap-1.5 rounded-full bg-indigo-600 px-2.5 py-0.5 text-xs font-medium text-white hover:bg-indigo-700"
              >
                {filterName(current.members, filter)}
                <span aria-hidden>✕</span>
              </button>
            </div>
          )}

          {!listReady ? (
            <div role="status" aria-label="Filtering" className="flex justify-center py-10">
              <LoadingDots />
            </div>
          ) : (
            <>
          {current.club && view === "month" && (
            <div className="flex justify-end">
              <div className="w-full sm:w-56">
                <Select
                  label="Jump to month"
                  hideLabel
                  value=""
                  onChange={(e) => {
                    if (e.target.value) jump(e.target.value as Period);
                  }}
                >
                  <option value="">Jump to month</option>
                  {periodsBetween(current.newestPeriod, current.oldestPeriod).map((p) => (
                    <option key={p} value={p}>
                      {formatPeriod(p)}
                    </option>
                  ))}
                </Select>
              </div>
            </div>
          )}
          <MonthList
              view={current.club ? view : "mine"}
              months={months}
              canManage={canManage}
              inFlight={inFlight}
              onAction={act}
              onAdd={(period) => setAddFor(period)}
              finished={current.nextBefore === null}
            />
  
            {/* What the observer watches. Always rendered while there's more,
                so the next page is asked for before the reader reaches it. */}
            <div ref={setSentinel} aria-hidden className="h-px" />
            {current.nextBefore ? (
              <div className="flex justify-center py-4">
                {loadingMore ? (
                  <LoadingDots size="sm" />
                ) : (
                  <Button variant="ghost" size="sm" onClick={loadMore}>
                    Load more
                  </Button>
                )}
              </div>
            ) : (
              <p className="py-4 text-center text-xs text-gray-400 dark:text-gray-500">
                No earlier months.
              </p>
            )}
            </>
          )}
        </>
      )}

      {editing && (
        <EditLineModal
          charge={editing}
          onSaved={async (after) => {
            const before = editing;
            setEditing(null);
            // A new date can move the line to another month; the cheapest
            // honest redraw of that is reading the loaded months again.
            if (after.period !== before.period) await reloadLoaded();
            else applyChange(before, after);
          }}
          onClose={() => setEditing(null)}
        />
      )}

      {deleting && (
        <DeleteLineModal
          charge={deleting}
          busy={deleteBusy}
          error={deleteError}
          onConfirm={confirmDelete}
          onCancel={() => setDeleting(null)}
        />
      )}

      {/* In <body>, not here: see Floating — <main> moves during a pull. */}
      {(addsMoney || canClaim) && <AddFabSpacer />}
      {(addsMoney || canClaim) && ledger && (
        <AddFab
          label={addsMoney ? "Add transaction" : "Claim reimbursement"}
          onClick={() => setAddFor(currentPeriod())}
        />
      )}

      {/* In <body>, not here: see Floating — <main> moves during a pull. */}
      {toast && (
        <Floating>
          <div
            role="alert"
            className="fixed inset-x-4 bottom-24 z-40 mx-auto max-w-sm rounded-lg bg-gray-900 px-4 py-3 text-sm text-white shadow-lg dark:bg-gray-100 dark:text-gray-900 md:bottom-6"
          >
            {toast}
          </div>
        </Floating>
      )}

      {addFor && me && (
        <AddMoneyModal
          officer={canManage}
          canCharge={canCharge}
          me={{ id: me.id, name: me.name }}
          period={addFor}
          // A member filtered on the Club view is who the charge is for.
          presetMemberIds={filter ? [filter] : []}
          onClose={() => setAddFor(null)}
          onSaved={async () => {
            setAddFor(null);
            await reloadLoaded();
          }}
          onOpenRecurring={() => {
            setAddFor(null);
            setRulesOpen(true);
          }}
        />
      )}

      {invoicesOpen && <SendInvoicesModal onClose={() => setInvoicesOpen(false)} />}

      {balanceOpen && current && (
        <SetBalanceModal
          currentCents={current.paidCents}
          onClose={() => setBalanceOpen(false)}
          onSaved={async () => {
            setBalanceOpen(false);
            await reloadLoaded();
          }}
        />
      )}

      {exportOpen && current && (
        <ExportFinancesModal club={current.club} onClose={() => setExportOpen(false)} />
      )}

      {rulesOpen && (
        <RecurringModal
          fleet={fleet ?? []}
          initialAircraftId={selected?.id ?? null}
          onClose={() => setRulesOpen(false)}
          onChanged={reloadLoaded}
        />
      )}
    </div>
  );
}

/** The chip's name for a filtered member — they're always in the summary. */
function filterName(
  members: { member: ApiUserSummary }[],
  id: string
): string {
  return members.find((m) => m.member.id === id)?.member.name ?? "one member";
}
