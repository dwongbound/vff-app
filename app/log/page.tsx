"use client";
// Flight Log tab — every flight filed on the airplane, newest first (the sort
// button beside the switch flips it).
//
// The Club/Mine switch changes what the page is *about*, not just which rows
// it filters:
//   • Mine — your own flying: your hours, your flights, and your landing
//     currency. The operating rules hang off that currency card (as a popover)
//     because that's where "am I allowed to fly?" gets asked. This is where the
//     page OPENS, the same way Finances opens on your own statement: a member
//     reading the log is nearly always asking something about themselves.
//   • Club — the airplane and the people flying it: hours this month, the
//     club's totals, everyone's flights, and the squawk list. Nothing here is
//     about you specifically.
//
// The airplane's squawk list lives on this page rather than in a tab of its
// own: a squawk is something you read about a flight, and the grounded banner
// in the navbar already links here.
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, memo, useCallback, useEffect, useMemo, useState } from "react";
import Badge from "@/components/common/Badge";
import AddFab, { AddFabSpacer } from "@/components/common/AddFab";
import Card from "@/components/common/Card";
import ExportButton from "@/components/common/ExportButton";
import InfoTip from "@/components/common/InfoTip";
import FlightDetailModal from "@/components/FlightDetailModal";
import FlightEntryModal from "@/components/FlightEntryModal";
import LandingsByAirport from "@/components/LandingsByAirport";
import OilByMonth from "@/components/OilByMonth";
import { FlightTypeChip } from "@/components/FlightType";
import { RulesModal } from "@/components/OperatingRules";
import { notifyAircraftChanged, useAircraft } from "@/components/AircraftProvider";
import { usePageLoading } from "@/components/LoadingProvider";
import { usePullToRefresh } from "@/components/PullToRefresh";
import { useMe } from "@/components/MeProvider";
import { fetchJsonObject, sendJson } from "@/lib/api";
import { fetchRemembered, recall } from "@/lib/pageCache";
import { getAppScroller } from "@/lib/appScroll";
import {
  SIGNATURE_LABELS,
  SIGNATURE_TONES,
  isAwaitingSignatureFrom,
  signatureState,
} from "@/lib/flightSignature";
import {
  canEditFlight,
  isIncompleteEntry,
  isOpenSession,
  missingMeters,
  sortFlightLog,
  type LogOrder,
} from "@/lib/flightSession";
import { flightLogSheet } from "@/lib/exports";
import { currentPeriod } from "@/lib/finance";
import { formatQuarts, type OilMonth } from "@/lib/oilReport";
import { xlsxFilename } from "@/lib/xlsx";
import { REQUIRED_LANDINGS, soloEligibility } from "@/lib/operatingRules";
import {
  formatHours,
  hobbsHours,
  inRange,
  tachHours,
  totalHobbsHours,
  totalLandings,
  totalTachHours,
} from "@/lib/hours";
import type { ApiFlight, ApiFlightSummary } from "@/lib/types";
import { SM_UP, useMediaQuery } from "@/components/useMediaQuery";

type Filter = "all" | "mine";

/** How many entries are drawn at first, and added each time you near the end. */
const ROWS_PER_BATCH = 40;

// The Suspense boundary is what `useSearchParams` needs: `?open=<flightId>`
// opens one entry on arrival — where the app-wide banner sends a member to
// close out an old flight that was never filed.
export default function FlightLogPage() {
  return (
    <Suspense>
      <FlightLog />
    </Suspense>
  );
}

function FlightLog() {
  const { selected, loading: fleetLoading } = useAircraft();
  // See the preflight page: depend on the id, not the object identity.
  const aircraftId = selected?.id ?? null;
  const { me } = useMe();
  // Where a row's status badges sit — see `statusBadges`. One place or the
  // other, never both in the DOM (the Finances table/list rule).
  const wide = useMediaQuery(SM_UP, true);
  const [flights, setFlights] = useState<ApiFlightSummary[] | null>(() =>
    recall(`flights:${aircraftId}`)
  );
  // Opens on YOUR flying, the way Finances opens on your own statement. A
  // member coming to the log almost always came to answer a question about
  // themselves — "am I current", "what did I fly last month" — and the club
  // view is one tap away for the times they didn't.
  const [filter, setFilter] = useState<Filter>("mine");
  // The Landings tile's pop-up (Club view): landings by airport.
  const [landingsOpen, setLandingsOpen] = useState(false);
  // The Oil tile and its pop-up (Club view): quarts added, month by month.
  // One read feeds both; refetched with the flights so a pull-to-refresh
  // picks up a fill-up.
  const [oilOpen, setOilOpen] = useState(false);
  const [oilMonths, setOilMonths] = useState<OilMonth[] | null>(null);
  const [oilFailed, setOilFailed] = useState(false);
  // Latest at the top: the log is mostly read for "what happened last". The
  // button beside the switch flips it to read forwards from the start.
  const [order, setOrder] = useState<LogOrder>("newest");
  const [openFlight, setOpenFlight] = useState<ApiFlight | null>(null);
  const router = useRouter();
  const openParam = useSearchParams().get("open");
  const [rulesOpen, setRulesOpen] = useState(false);
  // Adding a flight the app never saw — a page of the paper log being caught
  // up. See FlightEntryModal for why that isn't the Post-flight form.
  const [addOpen, setAddOpen] = useState(false);
  // See the reservations page for why this isn't just `flights === null`.
  const showSplash = fleetLoading || (selected !== null && flights === null);
  usePageLoading(showSplash);

  // Only the flights now. The squawk list used to be fetched alongside them
  // for a panel at the foot of the club view; that panel is gone (see below),
  // and with it the second request every visit to this tab made.
  const refresh = useCallback(async () => {
    if (!aircraftId) return;
    const rows = await fetchRemembered<ApiFlightSummary>(
      `flights:${aircraftId}`,
      // The whole log, not a page of it: the all-time totals are summed here,
      // and a cap would quietly leave the oldest flights out of them.
      `/api/flights?aircraftId=${aircraftId}&limit=5000`
    );
    setFlights(rows);
    fetchJsonObject<{ months: OilMonth[] }>(`/api/reports/oil?aircraftId=${aircraftId}`).then(
      (report) => {
        setOilFailed(!report);
        setOilMonths(report?.months ?? null);
      }
    );
    // Handed back as well as stored, so a caller that needs to re-find one row
    // in the new list (the signature flow) doesn't have to wait a render for
    // state to land.
    return rows;
  }, [aircraftId]);

  useEffect(() => {
    refresh();
  }, [refresh]);
  usePullToRefresh(refresh);

  const all = useMemo(() => flights ?? [], [flights]);

  /**
   * Is this member reading the log as an INSTRUCTOR?
   *
   * True for a CFI who doesn't fly here, and it changes what "Mine" means: a
   * visiting instructor has no flights of their own in this airplane, so the
   * tab would be permanently empty. What's theirs is the lessons they're named
   * on — which is also the only thing they came to this page to do something
   * about. A CFI who is ALSO a club member keeps the ordinary "Mine" (their own
   * flying), because they have flying here to look at; the entries awaiting
   * their signature still show up wherever they appear in the club log.
   */
  const asInstructor = Boolean(
    me?.capabilities.includes("flight:sign") && !me?.clubMember
  );

  /**
   * May this viewer correct (or delete) the entry that's open?
   *
   * Through `canEditFlight` rather than spelled out here, so this and
   * PATCH /api/flights/[id] can't drift — the API is the one that counts, and a
   * button that disagrees with it is a member finding out by pressing it.
   */
  const mayCorrect = Boolean(
    openFlight && canEditFlight(openFlight, me ? { id: me.id, isAdmin: me.isAdmin } : null)
  );

  const visible = useMemo(
    () =>
      sortFlightLog(
        filter === "mine"
          ? all.filter((f) => (asInstructor ? f.instructor?.id === me?.id : f.mine))
          : all,
        order
      ),
    [all, filter, asInstructor, me?.id, order]
  );

  // Only the entries near the screen are drawn; the totals above always count
  // them all. Drawing the club's whole log on every tap of Club/Mine froze a
  // phone for a moment, and the log only gets longer.
  const [drawn, setDrawn] = useState(ROWS_PER_BATCH);
  useEffect(() => setDrawn(ROWS_PER_BATCH), [filter, order, aircraftId]);
  const watchEnd = useCallback((end: HTMLDivElement | null) => {
    if (!end) return;
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (entry.isIntersecting) setDrawn((n) => n + ROWS_PER_BATCH);
      },
      { root: getAppScroller(), rootMargin: "0px 0px 1200px 0px" }
    );
    observer.observe(end);
    return () => observer.disconnect();
  }, []);

  // What this instructor still owes the club a signature on.
  const awaiting = useMemo(
    () =>
      asInstructor
        ? all.filter((f) => me != null && isAwaitingSignatureFrom(f, me.id))
        : [],
    [all, asInstructor, me?.id]
  );

  // Totals across the top, computed for whichever set of flights the switch is
  // showing: on Club that's the whole log (the billing question), on Mine it's
  // just this member's rows (the logbook question).
  const stats = useMemo(() => {
    const now = new Date();
    const monthStart = new Date(now.getFullYear(), now.getMonth(), 1);
    const nextMonth = new Date(now.getFullYear(), now.getMonth() + 1, 1);
    const yearStart = new Date(now.getFullYear(), 0, 1);
    const thisMonth = inRange(visible, monthStart, nextMonth);
    return {
      monthHours: totalTachHours(thisMonth),
      monthHobbs: totalHobbsHours(thisMonth),
      monthFlights: thisMonth.length,
      monthLandings: totalLandings(thisMonth),
      yearHours: totalTachHours(inRange(visible, yearStart, nextMonth)),
      yearHobbs: totalHobbsHours(inRange(visible, yearStart, nextMonth)),
      flights: visible.length,
      landings: totalLandings(visible),
      // All time: the Mine view's tiles are a logbook's totals, not a month's
      // (Dylan, 2026-12-02 — the club view stays per month).
      allHours: totalTachHours(visible),
      allHobbs: totalHobbsHours(visible),
    };
  }, [visible]);

  // Landing currency, per the club's rules: 3 landings inside the window that
  // applies to this member's experience column (90 days, or 30 while building
  // time). Night landings must be to a full stop, which is why they're logged
  // separately on the post-flight form.
  const currency = useMemo(
    () =>
      soloEligibility({
        totalTimeHours: me?.totalTimeHours ?? null,
        flights: all.filter((f) => f.mine),
      }),
    [all, me?.totalTimeHours]
  );

  /**
   * Open one entry.
   *
   * The list rows carry no photos or squawks (see lib/flights.ts), so the full
   * entry is fetched here. The modal opens IMMEDIATELY on the summary — with
   * empty attachment lists — and the real ones drop in a moment later: a member
   * who taps a row should see it open, not a spinner, and everything above the
   * photos is already known.
   */
  const openEntry = useCallback(async (summary: ApiFlightSummary) => {
    setOpenFlight({ ...summary, photos: [], squawks: [] });
    const detail = await fetchJsonObject<ApiFlight>(`/api/flights/${summary.id}`);
    // Ignore a response that lost the race to a different row being opened.
    if (detail) {
      setOpenFlight((current) => (current?.id === detail.id ? detail : current));
    }
  }, []);

  // `?open=<id>` (the close-out banner): open that entry once the log has
  // loaded, then drop the param so a refresh or Back doesn't reopen it. Read
  // straight from the API rather than from the list, which is capped and
  // per-airplane — the entry is the member's own either way.
  const loaded = flights !== null;
  useEffect(() => {
    if (!openParam || !loaded) return;
    let cancelled = false;
    (async () => {
      const detail = await fetchJsonObject<ApiFlight>(`/api/flights/${openParam}`);
      if (!cancelled && detail) setOpenFlight(detail);
      router.replace("/log");
    })();
    return () => {
      cancelled = true;
    };
  }, [openParam, loaded, router]);

  async function deleteFlight(flight: ApiFlight) {
    const result = await sendJson(`/api/flights/${flight.id}`, "DELETE");
    if (result.ok) {
      setOpenFlight(null);
      await refresh();
    }
  }

  if (!selected) {
    return (
      <Card>
        <p className="text-sm text-gray-600 dark:text-gray-400">
          No airplane set up yet — an admin can add one from Club settings.
        </p>
      </Card>
    );
  }

  return (
    <div className="space-y-4">
      {/* Title, then one row of controls. Adding a flight is the floating "+"
          (AddFab), not a header button. From `sm` up the controls sit to the
          right of the title. */}
      <header className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-xl font-bold">Flight log</h1>
          <p className="text-sm text-gray-500 dark:text-gray-400">
            {selected.tailNumber}
            {selected.lastTach != null && ` · tach ${selected.lastTach.toFixed(1)}`}
          </p>
        </div>
        <div className="flex items-center gap-2">
          <div className="flex rounded-lg border border-gray-300 p-0.5 dark:border-gray-600">
            {(["all", "mine"] as Filter[]).map((value) => (
              <button
                key={value}
                onClick={() => setFilter(value)}
                className={`rounded-md px-3 py-1 text-xs font-medium transition-colors ${
                  filter === value
                    ? "bg-indigo-600 text-white"
                    : "text-gray-600 hover:bg-gray-100 dark:text-gray-300 dark:hover:bg-gray-700"
                }`}
              >
                {switchLabel(value, asInstructor)}
              </button>
            ))}
          </div>
          <button
            type="button"
            onClick={() => setOrder(order === "newest" ? "oldest" : "newest")}
            aria-label={`Sorted ${order} first — show ${
              order === "newest" ? "oldest" : "newest"
            } first`}
            title={order === "newest" ? "Newest first" : "Oldest first"}
            className="flex items-center gap-1 rounded-lg border border-gray-300 px-2.5 py-1.5 text-xs font-medium text-gray-600 transition-colors hover:bg-gray-100 dark:border-gray-600 dark:text-gray-300 dark:hover:bg-gray-700"
          >
            <SortIcon order={order} />
            {/* Icon only on a phone: the row already holds the switch and
                Export, and the label is in the aria-label anyway. */}
            <span className="hidden sm:inline">
              {order === "newest" ? "Newest first" : "Oldest first"}
            </span>
          </button>
          {/* Exports what the switch beside it is showing — the club's log, or
              yours. The two are different documents (see the Club/Mine note at
              the top of this file), and an export that ignored the switch would
              hand a member the wrong one of them. */}
          <ExportButton
            filename={xlsxFilename([
              selected.tailNumber,
              "flight-log",
              filter === "mine" ? (asInstructor ? "teaching" : "mine") : null,
            ])}
            disabled={visible.length === 0}
            build={() => [
              flightLogSheet({
                tailNumber: selected.tailNumber,
                flights: visible,
                maintenance: selected.maintenance,
                tach: selected.lastTach,
              }),
            ]}
          />
        </div>
      </header>

      {/* Three across (Club: four, two-by-two on a phone). Labels are short
          enough for a phone; whose numbers they are is the switch above. */}
      <div
        className={`grid gap-2 sm:gap-3 ${
          filter === "all" ? "grid-cols-2 sm:grid-cols-4" : "grid-cols-3"
        }`}
      >
        {filter === "all" ? (
          <>
            <HoursStat
              label="Hours / month"
              tach={stats.monthHours}
              hobbs={stats.monthHobbs}
            />
            <Stat label="Flights / month" value={String(stats.monthFlights)} />
            {/* The one tile that opens something: the club's landings by
                airport, the figure a landing-fee reimbursement is claimed on. */}
            <Stat
              label="Landings / month"
              value={String(stats.monthLandings)}
              onClick={() => setLandingsOpen(true)}
            />
            {/* Same shape as Landings (Dylan, 2026-12-09): this month's
                quarts, and a tap opens any month. */}
            <Stat
              label="Oil / month"
              value={formatQuarts(
                oilMonths?.find((m) => m.period === currentPeriod())?.quarts ?? 0
              )}
              onClick={() => setOilOpen(true)}
            />
          </>
        ) : asInstructor ? (
          <>
            <HoursStat
              label="Hours taught"
              tach={stats.yearHours}
              hobbs={stats.yearHobbs}
            />
            <Stat label="Lessons" value={String(stats.flights)} />
            <Stat label="To sign" value={String(awaiting.length)} />
          </>
        ) : (
          <>
            <HoursStat label="Total hours" tach={stats.allHours} hobbs={stats.allHobbs} />
            <Stat label="Total flights" value={String(stats.flights)} />
            <Stat label="Total landings" value={String(stats.landings)} />
          </>
        )}
      </div>

      {/* Where the club landed, month by month, opened from the Landings
          tile. Mounted always so it can animate; it reads nothing until opened. */}
      <LandingsByAirport open={landingsOpen} onClose={() => setLandingsOpen(false)} />
      <OilByMonth
        open={oilOpen}
        onClose={() => setOilOpen(false)}
        tailNumber={selected.tailNumber}
        months={oilMonths}
        failed={oilFailed}
      />

      {/* Your currency is a "Mine" question, so it only appears there — the
          club view is about the airplane and the people flying it.
          Deliberately framed as "this log shows", not "you are current":
          hours flown in another club's airplane are invisible here, and the
          pilot is still PIC of that decision. */}
      {filter === "mine" && !asInstructor && (
        // One line: the verdict. Everything behind it — the window, the
        // counts, what it means, the caveat about other airplanes and the way
        // in to the operating rules — lives in the (i), for whoever asks.
        <Card className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-1.5">
            <h2 className="text-sm font-semibold">Landing currency</h2>
            <InfoTip label="Landing currency">
              <span className="block">
                Last {currency.windowDays} days, from this club&rsquo;s log.
              </span>
              <span className="mt-1 block font-medium">
                Day: {currency.dayLandings}/{REQUIRED_LANDINGS} landings · Night:{" "}
                {currency.nightLandings}/{REQUIRED_LANDINGS} full-stop
              </span>
              <span className="mt-1 block">
                {currency.daySolo
                  ? "You're current to fly solo or as PIC by day."
                  : "Not current for solo by day — fly with an approved instructor until you are."}{" "}
                Flights in other airplanes don&rsquo;t appear here.
              </span>
              <button
                type="button"
                onClick={() => setRulesOpen(true)}
                className="mt-2 font-medium text-indigo-600 hover:underline dark:text-indigo-400"
              >
                Operating rules
              </button>
            </InfoTip>
          </div>
          <Badge tone={currency.daySolo ? "green" : "amber"}>
            {currency.daySolo ? "Current" : "Not current"}
          </Badge>
        </Card>
      )}

      {/* The instructor's to-do list. Above the log rather than inside it
          because it's the whole reason a CFI opens this page — everything
          below is history, and this is the bit that's waiting on them. */}
      {filter === "mine" && asInstructor && (
        <Card className="space-y-1">
          <h2 className="text-sm font-semibold">
            {awaiting.length === 0
              ? "Nothing awaiting your signature"
              : `${awaiting.length} ${
                  awaiting.length === 1 ? "entry" : "entries"
                } awaiting your signature`}
          </h2>
          <p className="text-xs text-gray-500 dark:text-gray-400">
            {awaiting.length === 0
              ? "Every lesson you're named on has been signed off."
              : "Open one to read what the pilot filed, then sign it. Nobody else can sign for you."}
          </p>
        </Card>
      )}

      {visible.length === 0 ? (
        <div className="rounded-xl border border-dashed border-gray-300 px-4 py-12 text-center dark:border-gray-600">
          <p className="text-sm font-medium text-gray-700 dark:text-gray-300">
            No flights logged yet
          </p>
          <p className="mt-1 text-sm text-gray-500 dark:text-gray-400">
            {asInstructor && filter === "mine"
              ? "Lessons you're named on as the instructor show up here once the pilot files them."
              : "File one from the Post-flight tab after you fly — or add an older one with the + button."}
          </p>
        </div>
      ) : (
        <ul className="space-y-2">
          {visible.slice(0, drawn).map((flight, i) => (
            <FlightRow
              key={flight.id}
              flight={flight}
              newMonth={i === 0 || !sameMonth(visible[i - 1].flownOn, flight.flownOn)}
              wide={wide}
              onOpen={openEntry}
            />
          ))}
        </ul>
      )}
      {/* Keyed on the count, so a batch too short to push this out of view is
          watched afresh and brings in the next one. */}
      {drawn < visible.length && (
        <div key={drawn} ref={watchEnd} aria-hidden className="h-px" />
      )}

      {/* The airplane's open defects USED to be listed here, under the club
          view. They aren't any more, and the reason is that it was a second
          squawk sheet: Plane Status › Squawks is the one the Safety Officer
          triages on, and two lists of the same rows meant two places to look
          and two places to be out of date. A squawk still shows up in the log
          where it belongs to something — on the entry it was raised from, in
          the detail modal — and that row links through to the real sheet. */}

      <RulesModal open={rulesOpen} onClose={() => setRulesOpen(false)} />

      {/* The page's one action: add an older flight by hand (see AddFab). */}
      <AddFab label="Add flight" onClick={() => setAddOpen(true)} />
      <AddFabSpacer />

      <FlightEntryModal
        open={addOpen}
        aircraft={selected}
        onClose={() => setAddOpen(false)}
        onSaved={() => {
          setAddOpen(false);
          // Refetch rather than splice the new row in: filing a flight also
          // moves the airplane's tach, which the header reads.
          refresh();
          notifyAircraftChanged();
        }}
      />

      <FlightDetailModal
        flight={openFlight}
        onClose={() => setOpenFlight(null)}
        hourlyRateCents={selected.hourlyRateCents}
        canDelete={mayCorrect}
        onDelete={deleteFlight}
        viewerId={me?.id ?? null}
        canEdit={mayCorrect}
        onSaved={async (updated) => {
          // A Save closes the modal (FlightDetailModal calls onClose after
          // this); "File this flight" keeps it open on the filed entry. Either
          // way refetch: a corrected tach re-bills the flight and can move the
          // airplane's meters, which the header and the totals above both read.
          setOpenFlight(updated);
          await refresh();
          notifyAircraftChanged();
        }}
        onSignatureChanged={async () => {
          // Refresh the list for the badge, and re-read the open entry so the
          // signature and dates update under the reader rather than after they
          // close it.
          const id = openFlight?.id;
          await refresh();
          if (!id) return;
          const detail = await fetchJsonObject<ApiFlight>(`/api/flights/${id}`);
          if (detail) {
            setOpenFlight((current) =>
              current?.id === detail.id ? detail : current
            );
          }
        }}
      />
    </div>
  );
}

/** Do two entries sit under the same month heading? */
function sameMonth(a: string, b: string): boolean {
  const [x, y] = [new Date(a), new Date(b)];
  return x.getMonth() === y.getMonth() && x.getFullYear() === y.getFullYear();
}

/**
 * One entry in the list, under its month's heading when it's the first of it.
 *
 * Memoised, so opening an entry or a tile's pop-up doesn't redraw the log.
 */
const FlightRow = memo(function FlightRow({
  flight,
  newMonth,
  wide,
  onOpen,
}: {
  flight: ApiFlightSummary;
  newMonth: boolean;
  /** Where the status badges sit: beside the numbers, or on the second line. */
  wide: boolean;
  onOpen: (flight: ApiFlightSummary) => void;
}) {
  const flownOn = new Date(flight.flownOn);

  // What's waiting on someone about this entry. Beside the numbers
  // from `sm` up; on a phone they join the type chip on the second
  // line, which wraps — a row with a name, a route, the type AND a
  // "Signed, then edited" has no room left on one line, and the
  // badges used to squeeze the name to two letters.
  const statusBadges = (
    <>
      {/* Only on lessons — see the detail modal for why a solo
          flight shows nothing rather than "no instructor". */}
      {flight.instructor && (
        <Badge tone={SIGNATURE_TONES[signatureState(flight)]}>
          {SIGNATURE_LABELS[signatureState(flight)]}
        </Badge>
      )}
      {/* The airplane is still out. Amber rather than red — an
          unclosed entry is somebody's flight in progress, not a
          fault — and it earns a badge because it's the one row in
          the log that is waiting on a person. */}
      {isOpenSession(flight) && <Badge tone="amber">In progress</Badge>}
      {/* Filed, but missing a meter reading — a record with a gap,
          which is a different thing from a flight still out and is
          badged separately for that reason. It earns a badge
          because an entry nobody can FIND is one nobody fixes, and
          an unfixed gap bills nothing forever: `flightCharge`
          returns null on an unmeasurable span, and filling the
          number in from this row re-bills the flight. Amber, not
          red — an honest gap is not a fault. */}
      {isIncompleteEntry(flight) && (
        <Badge tone="amber">
          Needs {missingMeters(flight).join(" & ")}
        </Badge>
      )}
      {flight.openSquawkCount > 0 && <Badge tone="red">Squawk</Badge>}
    </>
  );

  return (
    <li>
      {newMonth && (
        <h2 className="px-1 pb-1 pt-4 text-xs font-semibold uppercase tracking-wide text-gray-500 first:pt-0 dark:text-gray-400">
          {flownOn.toLocaleDateString(undefined, {
            month: "long",
            year: "numeric",
          })}
        </h2>
      )}
      {/* The row reads left to right the way you look a flight up:
          WHEN first, then who and where, then how much. The date led
          with the hours before, which is backwards — you scan a
          logbook for a day, not for a duration, and the month heading
          above only narrows it to thirty of them.

          The glow on hover is the affordance: the whole row opens the
          entry, and a card that does something when you press it
          should say so before you press it. */}
      <button
        onClick={() => onOpen(flight)}
        className="group flex w-full items-center gap-4 rounded-xl border border-gray-200 bg-white px-4 py-3 text-left shadow-sm transition duration-150 hover:-translate-y-px hover:border-indigo-400 hover:shadow-md hover:shadow-indigo-500/10 focus-visible:border-indigo-400 active:translate-y-0 active:scale-[0.99] dark:border-gray-700 dark:bg-gray-800 dark:hover:border-indigo-500 dark:hover:shadow-indigo-400/10"
      >
        {/* AUG 11 — the day, big enough to scan a column of. */}
        <div className="w-14 shrink-0 text-center">
          <div className="text-[0.65rem] font-semibold uppercase tracking-wide text-gray-500 transition group-hover:text-indigo-500 dark:text-gray-400 dark:group-hover:text-indigo-400">
            {flownOn.toLocaleDateString(undefined, { month: "short" })}
          </div>
          <div className="text-xl font-semibold leading-tight tabular">
            {flownOn.getDate()}
          </div>
        </div>

        <div className="min-w-0 flex-1">
          <div className="truncate text-sm font-medium">
            {flight.mine ? "You" : flight.pilot.name}
            {(flight.departure || flight.arrival) && (
              <span className="ml-2 font-normal text-gray-500 dark:text-gray-400">
                {[flight.departure, flight.arrival].filter(Boolean).join(" → ")}
              </span>
            )}
          </div>
          <div className="mt-0.5 flex min-w-0 flex-wrap items-center gap-1.5 text-xs text-gray-500 dark:text-gray-400">
            {/* What kind of flight, as the booking calls it. */}
            <FlightTypeChip purpose={flight.purpose} short />
            {!wide && statusBadges}
            {/* The weekday still earns its place — "was that the
                Saturday one?" — but the date itself is now read off
                the left, so it isn't repeated here. */}
            <span className="min-w-0 truncate">
              {flownOn.toLocaleDateString(undefined, { weekday: "long" })}
              {` · ${flight.landings} landing${flight.landings === 1 ? "" : "s"}`}
              {flight.fuelAddedGal != null && ` · ${flight.fuelAddedGal} gal`}
            </span>
          </div>
        </div>

        {wide && statusBadges}
        {flight.photoCount > 0 && (
          <span className="text-xs text-gray-400">
            {flight.photoCount} 📷
          </span>
        )}

        {/* The numbers, right-aligned so a column of them lines up on
            the decimal — which is the whole reason to move them here.
            BOTH meters, Hobbs first (Dylan, 2026-11-13): Hobbs is the
            elapsed time a pilot logs, tach is what the club bills on,
            and seeing them side by side is how a mis-read meter gets
            noticed. Landings moved
            down into the subline to make room. */}
        <div className="shrink-0 text-right">
          <MeterHours label="Hobbs" hours={hobbsHours(flight)} strong />
          <MeterHours label="tach" hours={tachHours(flight)} />
        </div>
      </button>
    </li>
  );
});

/**
 * One figure in the row of three: a short label, a big number. With `onClick`
 * the whole tile is a button and the label ends in a chevron, so it reads as
 * something that opens rather than a figure that happens to be tappable.
 */
function Stat({
  label,
  value,
  onClick,
}: {
  label: string;
  value: string;
  onClick?: () => void;
}) {
  const body = (
    <>
      <div className="flex items-center gap-0.5 whitespace-nowrap text-[11px] leading-tight tracking-tight text-gray-500 dark:text-gray-400 sm:text-xs sm:tracking-normal">
        <span>{label}</span>
        {onClick && (
          <svg
            aria-hidden
            viewBox="0 0 16 16"
            className="h-2.5 w-2.5 shrink-0 text-indigo-600 dark:text-indigo-400 sm:h-3 sm:w-3"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            <path d="M6 3.5 10.5 8 6 12.5" />
          </svg>
        )}
      </div>
      <div className="text-lg font-bold tabular sm:text-xl">{value}</div>
    </>
  );
  if (!onClick) {
    return (
      <Card padded={false} className="px-2 py-2.5 sm:p-3">
        {body}
      </Card>
    );
  }
  return (
    <Card padded={false} className="p-0">
      <button
        type="button"
        onClick={onClick}
        className="flex h-full w-full flex-col justify-start rounded-[inherit] px-2 py-2.5 text-left transition-colors hover:bg-gray-50 active:bg-gray-100 dark:hover:bg-gray-700/50 dark:active:bg-gray-700 sm:p-3"
      >
        {body}
      </button>
    </Card>
  );
}

/**
 * An hours tile: the Hobbs total as the headline (the logbook figure, and the
 * default the club reads hours in) with the tach total — what it bills on —
 * for the same flights under it, so both meters are visible at a glance.
 */
function HoursStat({ label, tach, hobbs }: { label: string; tach: number; hobbs: number }) {
  return (
    <Card padded={false} className="px-2 py-2.5 sm:p-3">
      <div className="whitespace-nowrap text-[11px] leading-tight tracking-tight text-gray-500 dark:text-gray-400 sm:text-xs sm:tracking-normal">
        {label}
      </div>
      <div className="text-lg font-bold tabular sm:text-xl">
        {formatHours(hobbs)}
        <span className="ml-1 text-xs font-normal text-gray-500 dark:text-gray-400">Hobbs</span>
      </div>
      <div className="text-xs tabular text-gray-500 dark:text-gray-400">
        {formatHours(tach)} tach
      </div>
    </Card>
  );
}

/**
 * One meter's hours on a log row: "1.4 Hobbs" / "1.2 tach".
 *
 * An em dash, not 0.0, when the span is unknown. A flight whose readings nobody
 * recorded has not flown zero hours — the club simply doesn't know, and a zero
 * here is a number somebody would go looking for the cause of.
 */
function MeterHours({
  label,
  hours,
  strong = false,
}: {
  label: string;
  hours: number | null;
  strong?: boolean;
}) {
  const figure = strong
    ? "text-sm font-semibold"
    : "text-xs font-medium text-gray-600 dark:text-gray-300";
  return (
    <div className={`${figure} tabular`}>
      {hours != null ? (
        formatHours(hours)
      ) : (
        <span className="text-gray-400 dark:text-gray-500">—</span>
      )}
      <span className="ml-1 text-xs font-normal text-gray-500 dark:text-gray-400">
        {label}
      </span>
    </div>
  );
}

/**
 * The switch's two halves. The second is "Teaching" for an instructor-only
 * account — they have no flying of their own here, so "Mine" would be empty —
 * and "Mine" for everyone else.
 */
function switchLabel(value: Filter, asInstructor: boolean): string {
  if (value === "all") return "Club";
  if (asInstructor) return "Teaching";
  return "Mine";
}


/** Two arrows, the one pointing the way the list reads drawn solid. */
function SortIcon({ order }: { order: LogOrder }) {
  const down = order === "newest";
  return (
    <svg viewBox="0 0 16 16" className="h-3.5 w-3.5" fill="none" aria-hidden>
      <path
        d="M5 13V3M5 3 2.5 5.5M5 3l2.5 2.5"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinecap="round"
        strokeLinejoin="round"
        opacity={down ? 0.35 : 1}
      />
      <path
        d="M11 3v10m0 0-2.5-2.5M11 13l2.5-2.5"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinecap="round"
        strokeLinejoin="round"
        opacity={down ? 1 : 0.35}
      />
    </svg>
  );
}
