"use client";
// Book the airplane, or open an existing booking to edit/cancel it.
//
// One component handles both because the fields are identical — `reservation`
// null means "new". The same lib/reservations rules the API enforces run here
// first, so an impossible booking is caught before the round-trip.
import { useEffect, useState } from "react";
import Badge from "./common/Badge";
import Button from "./common/Button";
import Choice from "./common/Choice";
import DateTimeField from "./common/DateTimeField";
import LoadingDots from "./common/LoadingDots";
import Modal from "./common/Modal";
import Select from "./common/Select";
import Textarea from "./common/Textarea";
import { sendJson } from "@/lib/api";
import {
  CLUB_NAME,
  DEFAULT_RESERVATION_HOURS,
  MAX_ADVANCE_DAYS,
  PURPOSES,
  PURPOSE_LABELS,
  PURPOSE_TONES,
  RESERVATION_HOUR_CHOICES,
  type Purpose,
} from "@/lib/constants";
import {
  addDays,
  addMinutes,
  formatDay,
  formatDuration,
  formatFullDate,
  formatTimeRange,
  sameDay,
  splitLocalDateTime,
  toDateInputValue,
  toLocalInputValue,
} from "@/lib/dates";
import { bookingTitle } from "@/lib/calendarEvents";
import { buildIcs, icsFilename } from "@/lib/ics";
import {
  allDayLabel,
  bookedBy,
  defaultBookingStart,
  validateReservation,
} from "@/lib/reservations";
import { SHORT_LABELS } from "@/components/FlightType";
import { useInstructors } from "@/components/useInstructors";
import type { ApiReservation } from "@/lib/types";

/**
 * Hand the browser a .ics for one booking.
 *
 * Built and downloaded client-side — the reservation is already loaded, so a
 * round trip to the server would only re-serialise what we're holding.
 */
function downloadIcs(reservation: ApiReservation, tailNumberAsGiven: string) {
  // Tail numbers are written in capitals everywhere a pilot reads them —
  // the event title, the calendar's name and the file.
  const tailNumber = tailNumberAsGiven.toUpperCase();
  const start = new Date(reservation.startsAt);
  const ics = buildIcs(
    [
      {
        // Stable per booking, so re-exporting after an edit updates the event
        // in the member's calendar instead of adding a second one.
        uid: `reservation-${reservation.id}@vffclub`,
        start,
        end: new Date(reservation.endsAt),
        summary: `${tailNumber} — ${reservation.title ?? PURPOSE_LABELS[reservation.purpose]}`,
        description: [
          `Booked by ${bookedBy(reservation)}`,
          reservation.notes,
        ]
          .filter(Boolean)
          .join("\n"),
        location: reservation.aircraft.tailNumber.toUpperCase(),
      },
    ],
    { calendarName: `${CLUB_NAME} — ${tailNumber}` }
  );

  const blob = new Blob([ics], { type: "text/calendar;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = icsFilename([
    tailNumber,
    start.toISOString().slice(0, 10),
  ]);
  document.body.appendChild(link);
  link.click();
  link.remove();
  // Revoking immediately can cancel the download in some browsers; one tick is
  // enough for the click to have been handed off.
  setTimeout(() => URL.revokeObjectURL(url), 0);
}

export default function ReservationModal({
  open,
  onClose,
  aircraftId,
  tailNumber,
  reservation,
  initialDate,
  canManage,
  onSaved,
}: {
  open: boolean;
  onClose: () => void;
  aircraftId: string;
  tailNumber: string;
  /** Existing booking to edit, or null to create a new one. */
  reservation: ApiReservation | null;
  /** For a new booking: the day the user clicked (defaults to now). */
  initialDate?: Date | null;
  /** Whether the viewer may edit/cancel this booking (owner or admin). */
  canManage: boolean;
  onSaved: () => void;
}) {
  const [start, setStart] = useState("");
  const [end, setEnd] = useState("");
  // "Other" was picked: show the End box even while the length happens to be
  // one of the chips.
  const [typingEnd, setTypingEnd] = useState(false);
  const [purpose, setPurpose] = useState<Purpose>("LOCAL");
  const [notes, setNotes] = useState("");
  // The CFI this lesson is with. "" = none picked, which is legal — plenty of
  // members book the airplane before they've fixed which instructor is free.
  const [instructorId, setInstructorId] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  // Two-step delete: the destructive action shouldn't be one stray tap. An
  // app-only booking is deleted; one on the airplane's Google Calendar is
  // CANCELLED instead (renamed there, kept as a record), and says so.
  const [confirmingCancel, setConfirmingCancel] = useState(false);

  // The club's CFIs, for the picker. Fetched once the modal is first opened
  // rather than on mount: most bookings aren't lessons, and the roster is a
  // request the calendar otherwise never makes.
  const instructors = useInstructors(open);

  // Reset the form every time the modal opens, so a previous booking's values
  // never bleed into the next one.
  useEffect(() => {
    if (!open) return;
    setError(null);
    setConfirmingCancel(false);
    setTypingEnd(false);
    if (reservation) {
      setStart(toLocalInputValue(new Date(reservation.startsAt)));
      setEnd(toLocalInputValue(new Date(reservation.endsAt)));
      setPurpose(reservation.purpose);
      setNotes(reservation.notes ?? "");
      setInstructorId(reservation.instructor?.id ?? "");
      return;
    }
    // New booking: a sensible start, running the club's default block length.
    const base = defaultBookingStart(new Date(), initialDate);
    setStart(toLocalInputValue(base));
    setEnd(toLocalInputValue(addMinutes(base, DEFAULT_RESERVATION_HOURS * 60)));
    setPurpose("LOCAL");
    setNotes("");
    setInstructorId("");
  }, [open, reservation, initialDate]);

  // Keep the block length when the start moves: a pilot picking a new
  // departure time almost never wants to re-type the end time too.
  function onStartChange(value: string) {
    const previousStart = new Date(start);
    const previousEnd = new Date(end);
    setStart(value);
    if (
      !Number.isNaN(previousStart.getTime()) &&
      !Number.isNaN(previousEnd.getTime()) &&
      previousEnd > previousStart
    ) {
      const minutes = (previousEnd.getTime() - previousStart.getTime()) / 60000;
      const next = new Date(value);
      if (!Number.isNaN(next.getTime())) {
        setEnd(toLocalInputValue(addMinutes(next, minutes)));
      }
    }
  }

  const startsAt = new Date(start);
  const endsAt = new Date(end);
  const timesUsable =
    !Number.isNaN(startsAt.getTime()) && !Number.isNaN(endsAt.getTime());

  /** "Sat, Dec 26 · 9:00 AM – 11:00 AM", or null while the times don't work. */
  function whenLine(): string | null {
    if (!timesUsable || endsAt <= startsAt) return null;
    if (sameDay(startsAt, endsAt)) {
      return `${formatDay(startsAt)} · ${formatTimeRange(startsAt, endsAt)}`;
    }
    return `${formatFullDate(startsAt)} · ${formatDuration(startsAt, endsAt)}`;
  }

  // The length as a chip: one of the offered hours, or "other" with an End box.
  const hours = timesUsable ? (endsAt.getTime() - startsAt.getTime()) / 3_600_000 : 0;
  const length = !typingEnd && RESERVATION_HOUR_CHOICES.includes(hours) ? String(hours) : "other";
  /** A chip sets the end from the start; Other leaves it and shows its box. */
  function onLengthChange(value: string) {
    setTypingEnd(value === "other");
    if (value === "other" || Number.isNaN(startsAt.getTime())) return;
    setEnd(toLocalInputValue(addMinutes(startsAt, Number(value) * 60)));
  }

  // The club's booking rules apply to times a member PICKS. A booking that
  // came in from Google Calendar (a four-day trip, last week's lesson) keeps
  // its times through an edit to its notes — the server only re-checks moved
  // times too.
  const timesChanged =
    !reservation ||
    startsAt.getTime() !== new Date(reservation.startsAt).getTime() ||
    endsAt.getTime() !== new Date(reservation.endsAt).getTime();

  async function save() {
    setError(null);
    const invalid = timesChanged ? validateReservation({ startsAt, endsAt }) : null;
    if (invalid) {
      setError(invalid);
      return;
    }
    setBusy(true);
    const payload = {
      aircraftId,
      startsAt: startsAt.toISOString(),
      endsAt: endsAt.toISOString(),
      purpose,
      notes: notes.trim() || null,
      // Always sent, including as null: the server clears the instructor on any
      // non-TRAINING booking, and a member switching a lesson to a local flight
      // has to be able to drop the CFI with it.
      instructorId: purpose === "TRAINING" && instructorId ? instructorId : null,
    };
    const result = reservation
      ? await sendJson(`/api/reservations/${reservation.id}`, "PATCH", payload)
      : await sendJson("/api/reservations", "POST", payload);
    setBusy(false);
    if (!result.ok) {
      setError(result.error);
      return;
    }
    onSaved();
    onClose();
  }

  async function cancelBooking() {
    if (!reservation) return;
    setBusy(true);
    const result = await sendJson(`/api/reservations/${reservation.id}`, "DELETE");
    setBusy(false);
    if (!result.ok) {
      setError(result.error);
      return;
    }
    onSaved();
    onClose();
  }

  // Someone else's booking: show it read-only rather than a form you can't
  // submit. Knowing who has the airplane (and how to reach them about a swap)
  // is the whole reason you tapped it.
  if (reservation && !canManage) {
    return (
      <Modal
        open={open}
        onClose={onClose}
        // Named as the airplane's Google Calendar names it — "Dylan - N8318B
        // (Local)" — which still leads with who has the airplane.
        title={bookingTitle(reservation)}
        subtitle={`${tailNumber} · ${formatFullDate(reservation.startsAt)}`}
        // No Close button: the header's ✕ (and Escape, and the backdrop)
        // already close it, and a footer of two grey buttons made Export
        // look like the dismissive one.
        footer={
          // "Export 📅" on screen; screen readers hear what it hands you.
          <Button
            variant="secondary"
            aria-label="Export .ics"
            onClick={() => downloadIcs(reservation, tailNumber)}
          >
            Export <span aria-hidden="true">📅</span>
          </Button>
        }
      >
        <dl className="space-y-3 text-sm">
          {reservation.user && reservation.title && (
            <Row label="Title">{reservation.title}</Row>
          )}
          {reservation.allDay ? (
            <Row label="Time">
              <AllDayRange reservation={reservation} />
            </Row>
          ) : (
            <Row label="Time">
              {new Date(reservation.startsAt).toLocaleTimeString(undefined, {
                hour: "numeric",
                minute: "2-digit",
              })}
              {" – "}
              {new Date(reservation.endsAt).toLocaleTimeString(undefined, {
                hour: "numeric",
                minute: "2-digit",
              })}
              <span className="ml-2 text-gray-500">
                ({formatDuration(reservation.startsAt, reservation.endsAt)})
              </span>
            </Row>
          )}
          <Row label="Purpose">
            <Badge tone={PURPOSE_TONES[reservation.purpose]}>
              {PURPOSE_LABELS[reservation.purpose]}
            </Badge>
          </Row>
          {/* Worth showing on somebody else's booking: "who has the airplane"
              is two people on a lesson, and the instructor is half the answer
              to whether the slot can be swapped. */}
          {reservation.instructor && (
            <Row label="Instructor">{reservation.instructor.name}</Row>
          )}
          {reservation.notes && <Row label="Notes">{reservation.notes}</Row>}
          {reservation.user?.email && (
            <Row label="Contact">
              <a
                href={`mailto:${reservation.user.email}`}
                className="text-indigo-600 hover:underline dark:text-indigo-400"
              >
                {reservation.user.email}
              </a>
            </Row>
          )}
          {reservation.onGoogleCalendar && (
            <Row label="Calendar">On {tailNumber}&rsquo;s Google Calendar</Row>
          )}
        </dl>
      </Modal>
    );
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={reservation ? bookingTitle(reservation) : `Book ${tailNumber}`}
      subtitle={
        whenLine() ?? tailNumber
      }
      footer={
        <>
          {reservation && (
            <Button
              variant={confirmingCancel ? "danger" : "ghost"}
              destructive
              onClick={() =>
                confirmingCancel ? cancelBooking() : setConfirmingCancel(true)
              }
              disabled={busy}
              className="mr-auto"
            >
              {/* Delete either way. A calendar booking is really renamed
                  "CANCELLED - …" on Google — the note above the footer says
                  so once it's pressed. */}
              {confirmingCancel ? "Confirm" : "Delete"}
            </Button>
          )}
          {reservation && (
            <Button
              variant="secondary"
              aria-label="Export .ics"
              onClick={() => downloadIcs(reservation, tailNumber)}
              disabled={busy}
            >
              Export <span aria-hidden="true">📅</span>
            </Button>
          )}
          <Button onClick={save} disabled={busy}>
            {busy ? <LoadingDots size="sm" /> : reservation ? "Save" : "Book"}
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        {/* What's different about a booking that lives on Google Calendar,
            said once, above the fields it affects. */}
        {reservation?.onGoogleCalendar && (reservation.title || reservation.allDay) && (
          <div className="rounded-lg bg-gray-50 px-3 py-2 text-sm text-gray-600 dark:bg-gray-900/40 dark:text-gray-300">
            {reservation.title && (
              <p>
                <span className="text-gray-500 dark:text-gray-400">On Google Calendar as </span>
                &ldquo;{reservation.title}&rdquo;
              </p>
            )}
            {reservation.allDay && (
              <p>
                <AllDayRange reservation={reservation} />. Changing the times
                below makes it an ordinary timed booking.
              </p>
            )}
          </div>
        )}
        <DateTimeField
          label="Start"
          value={start}
          onChange={onStartChange}
          // No point offering days the club won't accept a booking on.
          min={toDateInputValue(new Date())}
          max={toDateInputValue(addDays(new Date(), MAX_ADVANCE_DAYS))}
        />
        <Choice
          label="How long"
          options={[
            ...RESERVATION_HOUR_CHOICES.map((h) => ({ value: String(h), label: `${h} hr` })),
            { value: "other", label: "Other" },
          ]}
          value={length}
          onChange={onLengthChange}
        />
        {length === "other" && (
          <DateTimeField
            label="End"
            value={end}
            onChange={setEnd}
            min={splitLocalDateTime(start).date || toDateInputValue(new Date())}
            hint={
              timesUsable && endsAt > startsAt ? formatDuration(startsAt, endsAt) : undefined
            }
          />
        )}
        <Choice
          label="Flight type"
          options={PURPOSES.map((p) => ({ value: p, label: BOOKING_LABELS[p] }))}
          value={purpose}
          onChange={setPurpose}
        />

        {/* Only on a lesson — the field would be meaningless on a local flight,
            and the server nulls it out for every other purpose anyway. Naming
            the CFI here is what puts the flight in front of them afterwards:
            they sign the log entry it produces. */}
        {purpose === "TRAINING" && (
          <div>
            <Select
              label="Instructor (optional)"
              value={instructorId}
              onChange={(e) => setInstructorId(e.target.value)}
            >
              <option value="">Not decided yet</option>
              {(instructors ?? []).map((cfi) => (
                <option key={cfi.id} value={cfi.id}>
                  {cfi.name}
                </option>
              ))}
            </Select>
            {/* Outside the <label>, like every other hint in the app — inside,
                it becomes part of the field's accessible name. */}
            <p className="mt-1 text-xs text-gray-500 dark:text-gray-400">
              {instructors && instructors.length === 0
                ? "No CFIs yet. An admin adds the role from Members."
                : "They sign the log entry afterwards."}
            </p>
          </div>
        )}
        <Textarea
          label="Notes (optional)"
          value={notes}
          onChange={(e) => setNotes(e.target.value)}
          placeholder="Where you're headed, who's flying with you…"
        />

        {confirmingCancel && reservation?.onGoogleCalendar && (
          <p className="rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-800 dark:bg-amber-900/30 dark:text-amber-200">
            It stays on {tailNumber}&rsquo;s Google Calendar, renamed
            &ldquo;CANCELLED - &hellip;&rdquo;, and stops holding the airplane.
          </p>
        )}

        {error && (
          <p className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700 dark:bg-red-900/30 dark:text-red-300">
            {error}
          </p>
        )}
      </div>
    </Modal>
  );
}

/** The chips' words. A lesson says who's beside you, since Solo is next to it. */
const BOOKING_LABELS: Record<Purpose, string> = { ...SHORT_LABELS, TRAINING: "With CFI" };

/** "All day · Sat, Aug 8", or "4 days · Thu, Aug 27 – Sun, Aug 30". */
function AllDayRange({ reservation }: { reservation: ApiReservation }) {
  // The end is the club midnight AFTER the last day, so step back a minute.
  const lastDay = new Date(new Date(reservation.endsAt).getTime() - 60_000);
  const label = allDayLabel(reservation);
  return (
    <>
      {label} · {formatDay(reservation.startsAt)}
      {label === "All day" ? "" : ` – ${formatDay(lastDay)}`}
    </>
  );
}

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex gap-3">
      <dt className="w-20 shrink-0 text-gray-500 dark:text-gray-400">{label}</dt>
      <dd className="min-w-0 flex-1">{children}</dd>
    </div>
  );
}
