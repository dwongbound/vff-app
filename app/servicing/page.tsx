"use client";
// Checkouts › Add Fuel — servicing the airplane, with no flight attached.
//
// The post-flight form already asks what you put in AFTER you landed, which
// covers the common case. It doesn't cover the other half of the club's
// reality: you arrive to a half-full airplane and fill it before you go, or
// you top it on a day you never fly, or somebody else's fuel receipt needs
// entering. None of that has a flight to hang off, and the only way to record
// it was to invent one — so it went unrecorded.
//
// Filed on its own, deliberately. Nothing here touches the tach or the flight
// log: no flight happened. What it DOES do is answer the one question the
// post-flight form can't, which is whose card it went on — fuel on the club's
// card is the club buying fuel, and fuel on yours is a debt the club owes you.
import { useCallback, useEffect, useState } from "react";
import Badge from "@/components/common/Badge";
import Button from "@/components/common/Button";
import Card from "@/components/common/Card";
import Input from "@/components/common/Input";
import LoadingDots from "@/components/common/LoadingDots";
import Textarea from "@/components/common/Textarea";
import { useAircraft } from "@/components/AircraftProvider";
import { usePageLoading } from "@/components/LoadingProvider";
import { fetchJsonArray, sendJson } from "@/lib/api";
import { useMe } from "@/components/MeProvider";
import { useOutbox, useOutboxSent } from "@/components/OutboxProvider";
import PhotoClips from "@/components/PhotoClips";
import { FuelReceipt, PaidWith } from "@/components/FlightFields";
import OilFields from "@/components/OilFields";
import FuelFields from "@/components/FuelFields";
import FuelSummary from "@/components/FuelSummary";
import { formatDay, toDateInputValue } from "@/lib/dates";
import { EMPTY_FUEL, editFuel, fuelPayload, hasFuel, type FuelField } from "@/lib/fuel";
import { receiptJob } from "@/lib/outbox";
import type { ApiServicing } from "@/lib/types";

export default function ServicingPage() {
  const { selected, loading: fleetLoading } = useAircraft();
  const aircraftId = selected?.id ?? null;

  const [recent, setRecent] = useState<ApiServicing[] | null>(null);
  const [servicedAt, setServicedAt] = useState(() => toDateInputValue(new Date()));
  // Three boxes, any two of which give the third — see lib/fuel.ts.
  const [fuel, setFuel] = useState(EMPTY_FUEL);
  const setFuelField = (field: FuelField, value: string) =>
    setFuel((current) => editFuel(current, field, value));
  const [oilAddedQts, setOilAddedQts] = useState("");
  const [paidPersonally, setPaidPersonally] = useState(true);
  const [receipts, setReceipts] = useState<File[]>([]);
  const [notes, setNotes] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState<string | null>(null);
  const outbox = useOutbox();
  const { me } = useMe();

  usePageLoading(fleetLoading || (selected !== null && recent === null));

  const refresh = useCallback(async () => {
    if (!aircraftId) return;
    setRecent(
      await fetchJsonArray<ApiServicing>(
        `/api/servicing?aircraftId=${aircraftId}&limit=20`
      )
    );
  }, [aircraftId]);

  useEffect(() => {
    refresh();
  }, [refresh]);
  // A receipt that waited for signal has landed: show it on its row.
  useOutboxSent(refresh);

  const numeric = (v: string) => (v.trim() === "" ? null : Number(v));
  const nothingRecorded = !hasFuel(fuel) && numeric(oilAddedQts) == null;

  async function file() {
    if (!selected || !me) return;
    if (nothingRecorded) {
      setError("Enter some fuel or some oil first.");
      return;
    }
    setError(null);
    setSaved(null);
    setBusy(true);

    const result = await sendJson<ApiServicing>("/api/servicing", "POST", {
      aircraftId: selected.id,
      // Noon, not midnight — a calendar date read back in another zone would
      // otherwise slide to the day before.
      servicedAt: `${servicedAt}T12:00:00`,
      // Gallons and the total; the price per gallon is only a way of
      // arriving at the total, so nothing stores it.
      ...fuelPayload(fuel),
      oilAddedQts: numeric(oilAddedQts),
      paidPersonally,
      notes: notes.trim() || null,
    });

    if (!result.ok || !result.data) {
      setBusy(false);
      setError(result.error ?? "Could not record that.");
      return;
    }
    // Through the outbox, so a receipt outlives a bad signal. The fuel is
    // already on the books by now, whatever becomes of its picture.
    if (receipts.length > 0) {
      await outbox.submit(
        receiptJob({
          owner: { userId: me.id, userName: me.name },
          aircraft: selected,
          subject: "servicing",
          subjectId: result.data.id,
          files: receipts,
        })
      );
    }
    setBusy(false);

    setSaved(
      paidPersonally && fuel.total.trim() !== ""
        ? "Added. The cost is credited back to you on this month's statement."
        : "Added."
    );
    setFuel(EMPTY_FUEL);
    setReceipts([]);
    setOilAddedQts("");
    setNotes("");
    await refresh();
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
      <header>
        <h1 className="text-xl font-bold">Add Fuel</h1>
        <p className="text-sm text-gray-500 dark:text-gray-400">
          {selected.tailNumber} · {selected.model}
        </p>
      </header>

      <Card className="space-y-4">
        <FuelFields entry={fuel} onChange={setFuelField} />
        {/* The club's own sheet has this column, and it decides who is owed
            money — so it's a real control rather than an assumption. */}
        <PaidWith total={fuel.total} personal={paidPersonally} onChange={setPaidPersonally} />
        <FuelReceipt files={receipts} onChange={setReceipts} />
        <OilFields added={oilAddedQts} onAdded={setOilAddedQts} />
        <Input
          label="Date"
          type="date"
          value={servicedAt}
          onChange={(e) => setServicedAt(e.target.value)}
        />
        <Textarea
          label="Notes"
          rows={2}
          value={notes}
          onChange={(e) => setNotes(e.target.value)}
          placeholder="Self-serve pump, topped both tanks…"
        />

        {error && (
          <p className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700 dark:bg-red-900/30 dark:text-red-300">
            {error}
          </p>
        )}
        {saved && (
          <p className="rounded-lg bg-green-50 px-3 py-2 text-sm text-green-700 dark:bg-green-900/30 dark:text-green-300">
            {saved}
          </p>
        )}

        <Button onClick={file} disabled={busy} size="lg" className="w-full sm:w-auto">
          {busy ? <LoadingDots size="sm" /> : "Add"}
        </Button>
        <p className="text-xs text-gray-500 dark:text-gray-400">
          Just landed? Record it on Post-flight, so it stays with the flight.
        </p>
      </Card>

      <Card className="space-y-3">
        <h2 className="text-sm font-semibold">Recent servicing</h2>
        {recent && recent.length > 0 ? (
          <ul className="divide-y divide-gray-100 text-sm dark:divide-gray-700">
            {recent.map((s) => (
              <li key={s.id} className="flex flex-wrap items-baseline gap-x-2 py-2">
                <span className="font-medium">{formatDay(s.servicedAt)}</span>
                <span className="text-gray-600 dark:text-gray-300">
                  {(s.fuelAddedGal != null || s.fuelCostCents != null) && (
                    <FuelSummary fuel={s} />
                  )}
                  {(s.fuelAddedGal != null || s.fuelCostCents != null) &&
                    s.oilAddedQts != null &&
                    " · "}
                  {s.oilAddedQts != null && `${s.oilAddedQts} qt oil`}
                </span>
                <span className="text-gray-500 dark:text-gray-400">{s.user.name}</span>
                {s.fuelCostCents != null && (
                  <Badge tone={s.paidPersonally ? "indigo" : "gray"}>
                    {s.paidPersonally ? "own card" : "club card"}
                  </Badge>
                )}
                <PhotoClips photos={s.photos} label="Receipt" />
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-sm text-gray-500 dark:text-gray-400">
            Nothing yet. Fuel added after a flight is on that flight.
          </p>
        )}
      </Card>
    </div>
  );
}
