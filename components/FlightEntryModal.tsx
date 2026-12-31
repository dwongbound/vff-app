"use client";
// Add a flight to the log by hand.
//
// The Post-flight tab is still the front door — it prefills the meters, walks
// the turn-off checkout and closes out your booking, and it's what you use
// when you've just landed. This is the OTHER case, which every club has: a
// flight from last month that never got filed, a page of the paper log being
// caught up, a hop somebody flew while the app was down. Making that go
// through a form built around "you just got back" means back-dating a
// checkout you never walked, so it gets its own entry point instead.
//
// What it deliberately does NOT collect: the turn-off checkout. Those ticks
// mean "I confirmed this at the airplane", and there is no honest way to
// answer them a fortnight later — the API already knows a flight filed
// without them is a late entry and leaves the put-away flags alone (see
// `answeredTurnoff` in app/api/flights/route.ts).
import { useEffect, useState } from "react";
import Button from "@/components/common/Button";
import Input from "@/components/common/Input";
import LoadingDots from "@/components/common/LoadingDots";
import Modal from "@/components/common/Modal";
import Select from "@/components/common/Select";
import Textarea from "@/components/common/Textarea";
import { fetchJsonArray, sendJson } from "@/lib/api";
import {
  FuelFold,
  InstructorField,
  LandingFeeField,
  MeterFields,
  NightLandings,
  type MeterStrings,
} from "@/components/FlightFields";
import OilFields from "@/components/OilFields";
import { EMPTY_FUEL, editFuel, fuelPayload } from "@/lib/fuel";
import { toDateInputValue } from "@/lib/dates";
import {
  flightCostCents,
  formatCents,
  formatHours,
  tachHours,
  validateMeters,
} from "@/lib/hours";
import { landingFeesFor, landingFeesInputFor } from "@/lib/landingFees";
import {
  parseLandingAirports,
  requiredLandingAirportsError,
  START_AIRPORT,
} from "@/lib/landingAirports";
import LandedAtInput, { landedAtCodes, landedAtRoute } from "@/components/LandedAtInput";
import { useLandingFees } from "@/components/useLandingFees";
import { useMe } from "@/components/MeProvider";
import { useOutbox } from "@/components/OutboxProvider";
import { newRequestId, receiptJob } from "@/lib/outbox";
import { useInstructors } from "@/components/useInstructors";
import type { ApiAircraft, ApiFlight, ApiMember } from "@/lib/types";
import { FlightTypeSelect } from "@/components/FlightType";
import type { Purpose } from "@/lib/constants";

/** A flight an admin is adding for whoever forgot to log it. */
export interface MissedFlight {
  /** "YYYY-MM-DD" */
  day: string;
  tachStart: number;
  tachEnd: number;
  hobbsStart: number | null;
  hobbsEnd: number | null;
  pilotId: string | null;
}

const boxText = (value: number | null | undefined) => (value == null ? "" : String(value));

export default function FlightEntryModal({
  open,
  aircraft,
  onClose,
  onSaved,
  missed,
}: {
  open: boolean;
  aircraft: ApiAircraft;
  onClose: () => void;
  /** The flight that was just written, so the page can fold it in. */
  onSaved: (flight: ApiFlight) => void;
  /** Filling a gap the Audit tab found. Read once, as the form mounts. */
  missed?: MissedFlight;
}) {
  const [flownOn, setFlownOn] = useState(() => missed?.day ?? toDateInputValue(new Date()));
  const [pilotId, setPilotId] = useState(missed?.pilotId ?? "");
  // One idempotency key per ENTRY, reused if Save is pressed again after a
  // failure: a press whose reply was lost has already added the flight, and
  // the retry must get that row back rather than add it twice. A fresh key
  // after a success, for the next entry. See lib/idempotency.ts.
  const [requestId, setRequestId] = useState(newRequestId);
  // Tach start opens at the airplane's last known reading — the common case is
  // catching up the most recent flight — but unlike the post-flight form it is
  // NOT re-synced as the airplane moves: you're transcribing a specific entry,
  // and having the box change under you would be worse than typing it.
  const [meterText, setMeterText] = useState<MeterStrings>(() => ({
    tachStart: boxText(missed ? missed.tachStart : aircraft.lastTach),
    tachEnd: boxText(missed?.tachEnd),
    hobbsStart: boxText(missed?.hobbsStart),
    hobbsEnd: boxText(missed?.hobbsEnd),
  }));
  // The "Landed at" line — see components/LandedAtInput.tsx.
  const [landedAt, setLandedAt] = useState("");
  const [nightLandings, setNightLandings] = useState("0");
  const [withInstructor, setWithInstructor] = useState(false);
  const [purpose, setPurpose] = useState<Purpose | "">("");
  // The CFI who was on board. "" = not recorded, which is legal — a member
  // catching up an old entry may not remember, and an entry with no name on it
  // is better than one with a guess.
  const [instructorId, setInstructorId] = useState("");

  // The club's CFIs, for that picker. Fetched when the modal first opens
  // rather than on mount: most hand-entered flights aren't lessons, and the
  // log otherwise never asks for the roster.
  const instructors = useInstructors(open);
  // Everyone, for the pilot picker, which only a missed flight has.
  const [members, setMembers] = useState<ApiMember[]>([]);
  const picksPilot = missed !== undefined;
  useEffect(() => {
    if (picksPilot) fetchJsonArray<ApiMember>("/api/members").then(setMembers);
  }, [picksPilot]);
  // Gallons, price and total — any two give the third (lib/fuel.ts).
  const [fuel, setFuel] = useState(EMPTY_FUEL);
  // Whose card. The member's own is the case that needs paying back.
  const [fuelPaidPersonally, setFuelPaidPersonally] = useState(true);
  const [receipts, setReceipts] = useState<File[]>([]);
  const outbox = useOutbox();
  const { me } = useMe();
  const [oilAddedQts, setOilAddedQts] = useState("");
  const [landingFeeDollars, setLandingFeeDollars] = useState("");
  // Same "mirrors the airport until you type in it" rule the post-flight form
  // uses. It matters more here, if anything: this modal is for the flight
  // nobody filed at the time, so the fee is being remembered rather than read
  // off a receipt, and a default that overwrote a remembered figure would be
  // worse than no default at all.
  const [landingFeeEdited, setLandingFeeEdited] = useState(false);
  // The club's landing fees (Club settings › Airports), for the fee prefill.
  const feeTable = useLandingFees();
  // The table arrives a moment after the modal does, so airports typed before
  // it landed get their fee once it's here.
  useEffect(() => {
    if (landingFeeEdited) return;
    setLandingFeeDollars(landingFeesInputFor(landedAtCodes(landedAt), feeTable));
  }, [landedAt, feeTable, landingFeeEdited]);
  const [notes, setNotes] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const numeric = (v: string) => (v.trim() === "" ? null : Number(v));

  // The same check the API runs, run as you type — a mis-read meter is the
  // error this form exists to catch, and finding out after you hit Add is a
  // worse place to find out.
  const meters = {
    tachStart: numeric(meterText.tachStart),
    tachEnd: numeric(meterText.tachEnd),
    hobbsStart: numeric(meterText.hobbsStart),
    hobbsEnd: numeric(meterText.hobbsEnd),
  };
  const bothTach = meters.tachStart != null && meters.tachEnd != null;
  const meterError = bothTach ? validateMeters(meters) : null;
  const hours = bothTach && !meterError ? tachHours(meters) : null;

  // Set by the first press of Add. The button is never greyed out: a grey
  // button can't say what's missing, and the box that's missing can.
  const [tried, setTried] = useState(false);
  const missing = (value: number | null) =>
    tried && value == null ? "Needed to file the flight." : null;
  const landedAtError = requiredLandingAirportsError(landedAt);
  const needsPilot = picksPilot && pilotId === "";

  /** "1.2 tach hr · $168.00 with the landing fee", once the hours are known. */
  function costLine(): string {
    if (hours == null) return `Billed to ${picksPilot ? "the pilot" : "you"} by tach hours.`;
    const flying = flightCostCents(meters, aircraft.hourlyRateCents);
    const hoursText = `${formatHours(hours)} tach hours`;
    if (flying == null) return hoursText;
    const fee = Math.round((numeric(landingFeeDollars) ?? 0) * 100);
    const total = formatCents(flying + fee);
    return fee > 0 ? `${hoursText} · ${total} with the landing fee` : `${hoursText} · ${total}`;
  }

  async function save() {
    setError(null);
    setTried(true);
    if (!bothTach || meterError || landedAtError || flownOn === "" || needsPilot) {
      setError("Fix the boxes marked in red first.");
      return;
    }
    const landed = parseLandingAirports(landedAt);
    setBusy(true);
    const result = await sendJson<ApiFlight>("/api/flights", "POST", {
      // A NEW row, never a close-out. The route otherwise adopts whatever
      // session the caller has open, which is right for the post-flight form
      // and exactly wrong here: this is a flight from last month, and the
      // airplane the member has out right now is a different one.
      standalone: true,
      ...(picksPilot ? { pilotId } : {}),
      requestId,
      aircraftId: aircraft.id,
      // Noon, not midnight: `flownOn` is a calendar day, and midnight local
      // read back in another zone slides the flight to the day before.
      flownOn: `${flownOn}T12:00:00`,
      ...meters,
      // One entry per landing, which is also the count and the arrival.
      landings: landed.landings,
      landingAirports: landed.codes,
      nightLandings: numeric(nightLandings) ?? 0,
      withInstructor,
      // Only sent alongside the assertion it belongs to: unticking the box
      // must not leave a CFI's name on a flight they weren't on.
      instructorId: withInstructor && instructorId ? instructorId : null,
      purpose: purpose || null,
      departure: START_AIRPORT,
      arrival: landed.arrival,
      route: landedAtRoute(landedAt),
      ...fuelPayload(fuel),
      fuelPaidPersonally,
      oilAddedQts: numeric(oilAddedQts),
      landingFeeDollars: numeric(landingFeeDollars),
      notes: notes.trim() || null,
    });

    if (!result.ok || !result.data) {
      setBusy(false);
      setError(result.error ?? "Could not add that flight.");
      return;
    }
    if (me && receipts.length > 0) {
      await outbox.submit(
        receiptJob({
          owner: { userId: me.id, userName: me.name },
          aircraft,
          subject: "flight",
          subjectId: result.data.id,
          files: receipts,
        })
      );
      setReceipts([]);
    }
    setBusy(false);
    setRequestId(newRequestId());
    onSaved(result.data);
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Add a flight"
      subtitle={`${aircraft.tailNumber} · one that was never filed`}
      footer={
        // On a phone the note sits ABOVE the buttons, so they can have the
        // full width of the sheet (see Modal).
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
          <span className="text-sm text-gray-600 dark:text-gray-300">{costLine()}</span>
          <div className="flex gap-2 max-sm:gap-3 max-sm:[&>button]:flex-1">
            <Button variant="secondary" onClick={onClose} disabled={busy}>
              Close
            </Button>
            <Button onClick={save} disabled={busy}>
              {busy ? <LoadingDots size="sm" /> : "Add"}
            </Button>
          </div>
        </div>
      }
    >
      <div className="space-y-4">
        {picksPilot && (
          <Select
            label="Pilot"
            required
            value={pilotId}
            onChange={(e) => setPilotId(e.target.value)}
            error={tried && needsPilot ? "Pick who flew." : null}
          >
            <option value="">Pick who flew</option>
            {members.map((m) => (
              <option key={m.id} value={m.id}>
                {m.name}
              </option>
            ))}
          </Select>
        )}
        <div className="grid grid-cols-2 gap-3">
          <Input
            label="Date flown"
            required
            type="date"
            value={flownOn}
            onChange={(e) => setFlownOn(e.target.value)}
            error={tried && flownOn === "" ? "Pick the day." : null}
          />
          <FlightTypeSelect value={purpose} onChange={setPurpose} />
        </div>

        <MeterFields
          required
          meters={meterText}
          onChange={(patch) => setMeterText((current) => ({ ...current, ...patch }))}
          tachStartHint={
            aircraft.lastTach == null
              ? undefined
              : `Airplane is at ${aircraft.lastTach.toFixed(1)}`
          }
          tachStartError={missing(meters.tachStart)}
          tachEndError={meterError ?? missing(meters.tachEnd)}
        />

        <LandedAtInput
          required
          value={landedAt}
          onChange={(next) => setLandedAt(next)}
          error={tried ? landedAtError : null}
        />
        <NightLandings value={nightLandings} onChange={setNightLandings} />
        <LandingFeeField
          value={landingFeeDollars}
          onChange={(value) => {
            setLandingFeeEdited(true);
            setLandingFeeDollars(value);
          }}
          usual={
            !landingFeeEdited && landingFeesFor(landedAtCodes(landedAt), feeTable) != null
          }
        />

        <InstructorField
          withInstructor={withInstructor}
          onWithInstructor={setWithInstructor}
          instructorId={instructorId}
          onInstructorId={setInstructorId}
          instructors={instructors}
        />

        <OilFields added={oilAddedQts} onAdded={setOilAddedQts} />
        <FuelFold
          fuel={fuel}
          onFuel={(field, value) => setFuel((current) => editFuel(current, field, value))}
          paidPersonally={fuelPaidPersonally}
          onPaidPersonally={setFuelPaidPersonally}
          receipts={receipts}
          onReceipts={setReceipts}
        />

        <Textarea
          label="Notes"
          rows={2}
          value={notes}
          onChange={(e) => setNotes(e.target.value)}
          placeholder="Anything the next pilot should know."
        />

        {error && (
          <p className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700 dark:bg-red-900/30 dark:text-red-300">
            {error}
          </p>
        )}
      </div>
    </Modal>
  );
}
