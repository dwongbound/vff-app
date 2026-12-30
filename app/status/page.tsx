"use client";
// Plane Status › Overview — "can I go flying, and what am I walking out to?"
//
// The first tab on purpose: everything here is already recorded somewhere else
// in the app, and a member shouldn't have to open three tabs and do arithmetic
// to find out whether the airplane is available, how much fuel is in it and who
// has it next.
//
// Every figure is DERIVED and carries the moment it was true. Fuel and oil come
// from the last preflight checkout someone actually walked, not from a stored
// "current fuel" field — a number nobody is responsible for updating is worse
// than no number, because it looks authoritative while quietly going stale.
//
// On form: the page deliberately does NOT render as a row of identical stat
// squares. Each figure gets the shape its data actually has —
//
//   tach/Hobbs   → a hero figure. A running total has no scale to sit against;
//                  the number IS the chart, so it's typed big and left alone.
//   fuel & oil   → meters. Both are a level against a known total, and a bare
//                  number makes the reader do the division.
//   hours flown  → a column chart. The only quantity here with a time axis, and
//                  the only one where the shape says something a number can't.
//   squawks      → a list with status badges. Under ~7 classes that all carry
//                  meaning, words beat more colour.
//
// — which is the whole reason it reads as a page rather than a spreadsheet.
import Link from "next/link";
import { useCallback, useEffect, useMemo, useState } from "react";
import Badge from "@/components/common/Badge";
import Card from "@/components/common/Card";
import IfrCard from "@/components/status/IfrCard";
import MaintenanceGauges from "@/components/status/MaintenanceGauges";
import Meter from "@/components/status/Meter";
import UtilisationChart from "@/components/status/UtilisationChart";
import { useAircraft } from "@/components/AircraftProvider";
import { usePullToRefresh } from "@/components/PullToRefresh";
import { usePageLoading } from "@/components/LoadingProvider";
import { useMe } from "@/components/MeProvider";
import { fetchRemembered, recall, remember } from "@/lib/pageCache";
import { readSchedule } from "@/lib/schedule";
import {
  SQUAWK_STATUS_SHORT,
  SQUAWK_STATUS_TONES,
} from "@/lib/squawks";
import { formatDay, formatTime, formatTimeRange } from "@/lib/dates";
import { formatRemaining, maintenanceDue, nextDue } from "@/lib/maintenance";
import { formatHours, monthlyTachHours, tachHours } from "@/lib/hours";
import { OIL_MINIMUM_QTS, latestOilReading } from "@/lib/oilLevel";
import { isOpenSession } from "@/lib/flightSession";
import { bookedBy } from "@/lib/reservations";
import type {
  ApiCheckout,
  ApiFlightSummary,
  ApiReservation,
  ApiSquawk,
  ApiVorCheck,
} from "@/lib/types";

/** How much history the utilisation chart shows. Half a year fits a phone. */
const UTILISATION_MONTHS = 6;

// OIL_MINIMUM_QTS is the ONLY consumable threshold the club actually defines,
// which is why oil is the only meter here that carries a tone. (The fuel reserve
// rule in VFF-OR-A is written in HOURS, so it can't be turned into a gallons
// mark without a burn rate we don't hold.)
/** Only used to scale the oil meter's track — twice the minimum reads sensibly. */
const OIL_SCALE_QTS = 8;

/** How many flights the utilisation chart reads. */
const CHART_FLIGHTS = 300;

function statusKeys(aircraftId: string | null) {
  return {
    preflights: `status-preflights:${aircraftId}`,
    flights: `status-flights:${aircraftId}`,
    bookings: `status-bookings:${aircraftId}`,
    squawks: `status-squawks:${aircraftId}`,
    // Shared with the VOR log, which reads the same rows.
    vorChecks: `vor-checks:${aircraftId}`,
  };
}

export default function StatusPage() {
  const { selected, loading: fleetLoading, refreshAircraft } = useAircraft();
  const { me } = useMe();
  const aircraftId = selected?.id ?? null;
  // Where this page's last answers are kept, so coming back to it is instant.
  const keys = statusKeys(aircraftId);

  const [preflights, setPreflights] = useState<ApiCheckout[] | null>(() => recall(keys.preflights));
  const [flights, setFlights] = useState<ApiFlightSummary[] | null>(() => recall(keys.flights));
  const [bookings, setBookings] = useState<ApiReservation[] | null>(() => recall(keys.bookings));
  const [squawks, setSquawks] = useState<ApiSquawk[] | null>(() => recall(keys.squawks));
  const [vorChecks, setVorChecks] = useState<ApiVorCheck[] | null>(() => recall(keys.vorChecks));

  const loaded =
    preflights !== null &&
    flights !== null &&
    bookings !== null &&
    squawks !== null &&
    vorChecks !== null;
  usePageLoading(fleetLoading || (selected !== null && !loaded));

  const loadVorChecks = useCallback(async () => {
    if (!aircraftId) return;
    setVorChecks(
      await fetchRemembered<ApiVorCheck>(
        statusKeys(aircraftId).vorChecks,
        `/api/vor-checks?aircraftId=${aircraftId}`
      )
    );
  }, [aircraftId]);

  const load = useCallback(async () => {
    if (!aircraftId) return;
    const now = new Date();
    const to = new Date(now.getTime() + 60 * 86_400_000).toISOString();
    const keys = statusKeys(aircraftId);
    // Each panel's rows go in as they land, so none waits on the slowest.
    await Promise.all([
      fetchRemembered<ApiCheckout>(
        keys.preflights,
        `/api/checkouts?aircraftId=${aircraftId}&kind=PREFLIGHT&limit=5`
      ).then(setPreflights),
      // Enough history for the utilisation chart, not just the last flight —
      // the club flies a few hundred hours a year at most, so one page of
      // flights covers the window comfortably.
      fetchRemembered<ApiFlightSummary>(
        keys.flights,
        `/api/flights?aircraftId=${aircraftId}&limit=${CHART_FLIGHTS}`
      ).then((rows) => {
        setFlights(rows);
        // Fewer than asked for is the whole log, so the log page can open on
        // it. A full page isn't: its all-time totals would open short.
        if (rows.length > 0 && rows.length < CHART_FLIGHTS) {
          remember(`flights:${aircraftId}`, rows);
        }
      }),
      // Drawn from the club's own copy first — see lib/schedule.ts.
      readSchedule(
        `/api/reservations?aircraftId=${aircraftId}&from=${now.toISOString()}&to=${to}`,
        (copy) => setBookings((current) => current ?? copy)
      ).then((rows) => {
        setBookings((current) => rows ?? current ?? []);
        if (rows) remember(keys.bookings, rows);
      }),
      fetchRemembered<ApiSquawk>(
        keys.squawks,
        `/api/squawks?aircraftId=${aircraftId}&status=open`
      ).then(setSquawks),
      loadVorChecks(),
    ]);
  }, [aircraftId, loadVorChecks]);

  useEffect(() => {
    load();
  }, [load]);
  // The maintenance sheet and the dispatch banners ride on the airplane itself
  // (GET /api/aircraft), so a pull fetches that as well as this page's rows.
  usePullToRefresh(() => Promise.all([load(), refreshAircraft()]));

  // The last walkaround that actually recorded a number. A checkout where the
  // pilot skipped the fuel box tells us nothing, so fall further back rather
  // than showing a blank.
  const lastFuel = useMemo(
    () => (preflights ?? []).find((p) => p.fuelOnBoardGal != null) ?? null,
    [preflights]
  );
  // Oil is read on a preflight walk or in Quick Log, whichever was later.
  const lastOil = useMemo(
    () => latestOilReading(preflights ?? [], flights ?? []),
    [preflights, flights]
  );

  const months = useMemo(
    () => monthlyTachHours(flights ?? [], UTILISATION_MONTHS),
    [flights]
  );

  const nextBooking = useMemo(() => {
    const now = Date.now();
    return (
      (bookings ?? [])
        .filter((b) => b.status === "CONFIRMED" && new Date(b.endsAt).getTime() > now)
        .sort(
          (a, b) => new Date(a.startsAt).getTime() - new Date(b.startsAt).getTime()
        )[0] ?? null
    );
  }, [bookings]);

  // The last flight the club has a COMPLETE record of. Open sessions sort to
  // the top of the log now (they're the rows waiting on somebody), so taking
  // [0] would put a flight that hasn't landed yet under a heading that says
  // "last flight" and report its hours as unknown.
  const lastFlight = (flights ?? []).find((f) => !isOpenSession(f)) ?? null;
  // …and separately, whether the airplane is out RIGHT NOW. This is the one
  // question Plane Status could never answer before a card opened a log entry,
  // and it's the most useful thing on the page to a member deciding whether to
  // drive over.
  const flyingNow = (flights ?? []).find((f) => isOpenSession(f)) ?? null;
  const openSquawks = squawks ?? [];
  // What the airplane is next due for, for the line under the tach. Read off
  // the fleet the provider already holds — no fetch of its own.
  const nextMaintenance = nextDue(
    selected?.maintenance ?? [],
    selected?.lastTach ?? null
  );

  if (!selected) {
    return (
      <Card>
        <p className="text-sm text-gray-600 dark:text-gray-400">
          No airplane set up yet — an admin can add one from Club settings.
        </p>
      </Card>
    );
  }
  if (!loaded) return null;

  const capacity = selected.fuelCapacityGal;
  const fuelGal = lastFuel?.fuelOnBoardGal ?? null;
  const oilQts = lastOil?.quarts ?? null;
  const oilLow = oilQts != null && oilQts < OIL_MINIMUM_QTS;

  return (
    <div className="space-y-4">
      {/* The tail number, the airworthy badge and the do-not-fly / in-
          maintenance banner all live in the Status LAYOUT — they're true of the
          airplane rather than of this view, so the Squawks tab gets them too. */}
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {/* The hero figure — exactly one per view. Tach is the meter that
            bills and the one the next pilot checks their start reading
            against, so it's the number this page leads with. Hobbs rides
            alongside rather than in a square of its own: nobody reads one
            without the other. Proportional figures, not `tabular` — tabular
            gives every digit the width of a zero, which looks loose at this
            size and only earns its keep in aligned columns. */}
        <Card className="sm:col-span-2 flex flex-col justify-between gap-2 sm:gap-3">
          <div className="flex items-baseline justify-between gap-2">
            <p className="text-xs uppercase tracking-wide text-gray-500 dark:text-gray-400">
              Tach
            </p>
            <p className="text-xs text-gray-500 dark:text-gray-400">
              After the last filed flight
            </p>
          </div>
          {/* Smaller on a phone: at 5xl the figure and its card were most of
              the first screen. */}
          <p className="text-4xl font-bold leading-none sm:text-5xl">
            {selected.lastTach != null ? selected.lastTach.toFixed(1) : "—"}
            <span className="ml-2 text-base font-normal text-gray-500 dark:text-gray-400">
              hrs
            </span>
          </p>
          <div className="space-y-0.5 text-sm text-gray-500 dark:text-gray-400">
            <p>
              {selected.lastHobbs != null ? (
                <>
                  Hobbs{" "}
                  <span className="font-semibold text-gray-700 dark:text-gray-200">
                    {selected.lastHobbs.toFixed(1)}
                  </span>
                </>
              ) : (
                "Hobbs not recorded"
              )}
            </p>
            {/* The tach only means something against what it's counting DOWN
                to. The maintenance card has the whole sheet; this is the one
                line a pilot reads off the hero figure. */}
            {nextMaintenance && (
              <p>
                Next due: {nextMaintenance.label} ·{" "}
                {formatRemaining(maintenanceDue(nextMaintenance, selected.lastTach))}
              </p>
            )}
          </div>
        </Card>

        <Meter
          label="Fuel on board"
          value={fuelGal != null ? String(fuelGal) : "—"}
          unit={capacity ? `of ${capacity} gal` : "gal"}
          fraction={fuelGal != null && capacity ? fuelGal / capacity : null}
          state={
            fuelGal != null && capacity
              ? `${Math.round((fuelGal / capacity) * 100)}% full`
              : undefined
          }
          note={
            lastFuel
              ? `${lastFuel.user.name}'s checkout, ${formatDay(new Date(lastFuel.createdAt))}`
              : "No preflight checkout has recorded it"
          }
        />

        <Meter
          label="Engine oil"
          value={oilQts != null ? String(oilQts) : "—"}
          unit="qts"
          fraction={oilQts != null ? oilQts / OIL_SCALE_QTS : null}
          tone={oilQts == null ? "neutral" : oilLow ? "warning" : "good"}
          state={
            oilQts == null
              ? undefined
              : oilLow
                ? `Below ${OIL_MINIMUM_QTS} qt minimum`
                : `Above ${OIL_MINIMUM_QTS} qt minimum`
          }
          note={
            lastOil
              ? `${lastOil.hot == null ? "" : lastOil.hot ? "Hot engine · " : "Cold engine · "}${
                  lastOil.who
                }'s ${lastOil.source === "flight" ? "flight" : "checkout"}, ${formatDay(
                  new Date(lastOil.at)
                )}`
              : "Nobody has recorded it yet"
          }
        />
      </div>

      {/* Whether it may be flown IFR today. */}
      <IfrCard aircraft={selected} checks={vorChecks} onLogged={loadVorChecks} />

      {/* How hard the airplane is being worked — the one figure here with a
          time axis, and the only reason to draw anything. */}
      <Card>
        <UtilisationChart months={months} />
      </Card>

      <div className="grid gap-3 sm:grid-cols-2">
        {/* Who has it next — the other half of "can I go flying". */}
        <Card className="flex flex-col gap-2">
          <h2 className="text-sm font-semibold">Next up</h2>
          {nextBooking ? (
            <>
              <p className="text-sm">
                <span className="font-medium">
                  {nextBooking.mine ? "You" : bookedBy(nextBooking)}
                </span>{" "}
                — {formatDay(new Date(nextBooking.startsAt))}
              </p>
              <p className="text-sm text-gray-500 dark:text-gray-400">
                {formatTimeRange(nextBooking.startsAt, nextBooking.endsAt)}
                {nextBooking.notes ? ` · ${nextBooking.notes}` : ""}
              </p>
            </>
          ) : (
            <p className="text-sm text-gray-500 dark:text-gray-400">
              Nothing booked in the next 60 days — the airplane is free.
            </p>
          )}
          <Link
            href="/reservations"
            className="mt-auto inline-flex items-center justify-center gap-1.5 self-start rounded-lg border border-gray-300 px-3 py-1.5 text-sm font-medium text-gray-700 transition-colors hover:bg-gray-100 dark:border-gray-600 dark:text-gray-200 dark:hover:bg-gray-700"
          >
            Book it
          </Link>
        </Card>

        {/* What the last person did with it. */}
        <Card className="space-y-2">
          <h2 className="text-sm font-semibold">Last flight</h2>
          {flyingNow && (
            <p
              className="mb-3 rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-900
                dark:bg-amber-900/30 dark:text-amber-200"
            >
              {flyingNow.mine ? "You have" : `${flyingNow.pilot.name} has`} the
              airplane out
              {flyingNow.startedAt ? ` since ${formatTime(flyingNow.startedAt)}` : ""}
              {flyingNow.tachStart != null
                ? `, from tach ${flyingNow.tachStart.toFixed(1)}`
                : ""}
              .
            </p>
          )}
          {lastFlight ? (
            <>
              <p className="text-sm">
                <span className="font-medium">
                  {lastFlight.mine ? "You" : lastFlight.pilot.name}
                </span>{" "}
                — {formatDay(new Date(lastFlight.flownOn))}
              </p>
              <p className="text-sm text-gray-500 dark:text-gray-400">
                {(() => {
                  const hours = tachHours(lastFlight);
                  return hours != null ? `${formatHours(hours)} tach · ` : "";
                })()}
                {lastFlight.landings}{" "}
                {lastFlight.landings === 1 ? "landing" : "landings"}
                {lastFlight.route ? ` · ${lastFlight.route}` : ""}
              </p>
              {!lastFlight.tiedDown && (
                <p className="text-sm text-amber-700 dark:text-amber-400">
                  Tie-downs not confirmed.
                </p>
              )}
            </>
          ) : (
            <p className="text-sm text-gray-500 dark:text-gray-400">
              No flights filed yet.
            </p>
          )}
        </Card>
      </div>

      {/* What's due on it. Below the day-to-day panels rather than above them:
          anything that STOPS a flight is already a banner at the top of the
          page (see status/layout.tsx), so what's left here is the reference —
          how many hours to the next oil change — and reference sits under the
          things you came to look at. */}
      <MaintenanceGauges
        aircraft={selected}
        canManage={Boolean(me?.capabilities.includes("maintenance:manage"))}
      />

      {/* Everything else that's open against the airplane. */}
      <Card className="space-y-2">
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-sm font-semibold">
            Open squawks ({openSquawks.length})
          </h2>
          <Link
            href="/status/squawks"
            className="shrink-0 text-xs font-medium text-indigo-600 hover:underline dark:text-indigo-400"
          >
            See all
          </Link>
        </div>
        {openSquawks.length === 0 ? (
          <p className="text-sm text-gray-500 dark:text-gray-400">
            Nothing outstanding — the airplane is clean.
          </p>
        ) : (
          <ul className="space-y-1">
            {openSquawks.slice(0, 5).map((s) => (
              <li key={s.id} className="flex items-center gap-2 text-sm">
                <Badge tone={SQUAWK_STATUS_TONES[s.status]}>
                  {SQUAWK_STATUS_SHORT[s.status]}
                </Badge>
                <span className="min-w-0 flex-1 truncate">{s.title}</span>
              </li>
            ))}
          </ul>
        )}
      </Card>

      {me && (
        <p className="text-xs text-gray-400 dark:text-gray-500">
          Fuel and oil are whatever the last preflight checkout recorded — walk the
          airplane before you trust them.
        </p>
      )}
    </div>
  );
}
