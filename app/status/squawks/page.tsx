"use client";
// Plane Status › Squawks — the club's squawk sheet.
//
// Read-only for every member, editable by the Safety Officer (and admins, who
// hold every capability — see lib/positions.ts). That split is the whole point
// of the tab: a squawk's status is what tells the next pilot whether to fly, so
// it's a judgement, not a note anyone can revise. Members still FILE squawks
// from the checkouts; those land as "New" and wait here for triage.
//
// The client hides the editing affordances on `squawk:manage`, but that's a
// courtesy, not the control: /api/squawks/[id] re-checks the same capability on
// every PATCH.
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import AddFab, { AddFabSpacer } from "@/components/common/AddFab";
import Badge from "@/components/common/Badge";
import Button from "@/components/common/Button";
import Card from "@/components/common/Card";
import ChipSelect from "@/components/common/ChipSelect";
import InfoTip from "@/components/common/InfoTip";
import LoadingDots from "@/components/common/LoadingDots";
import Textarea from "@/components/common/Textarea";
import SquawkDraftModal, { type SquawkDraft } from "@/components/SquawkDraftModal";
import { useSquawkPhotos } from "@/components/SquawkPhotos";
import { useOutbox, useOutboxSent } from "@/components/OutboxProvider";
import { notifyAircraftChanged, useAircraft } from "@/components/AircraftProvider";
import { usePullToRefresh } from "@/components/PullToRefresh";
import { usePageLoading } from "@/components/LoadingProvider";
import { useMe } from "@/components/MeProvider";
import { sendJson } from "@/lib/api";
import { fetchRemembered, recall } from "@/lib/pageCache";
import { formatDay } from "@/lib/dates";
import { squawkJob } from "@/lib/outbox";
import {
  MAX_SQUAWK_NOTE_CHARS,
  SQUAWK_STATUSES,
  SQUAWK_STATUS_HINTS,
  SQUAWK_STATUS_LABELS,
  SQUAWK_STATUS_TONES,
  SQUAWK_TRIAGE_ORDER,
  type SquawkStatus,
} from "@/lib/squawks";
import type { ApiSquawk } from "@/lib/types";
import { MD_UP, useMediaQuery } from "@/components/useMediaQuery";

export default function SquawksPage() {
  const { selected, loading: fleetLoading, refreshAircraft } = useAircraft();
  const { me } = useMe();
  const outbox = useOutbox();
  const aircraftId = selected?.id ?? null;

  const [squawks, setSquawks] = useState<ApiSquawk[] | null>(() =>
    recall(`squawks:${aircraftId}`)
  );
  const [showClosed, setShowClosed] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  // Filing one by hand. Every squawk until now arrived attached to a checkout
  // or a flight, which covers the fault you find while walking the airplane —
  // but not the one somebody notices in the clubhouse, or remembers two days
  // later, or is told about over the phone. Those had nowhere to go, and a
  // fault with nowhere to go doesn't get written down.
  const [addOpen, setAddOpen] = useState(false);
  const [adding, setAdding] = useState(false);
  // Which squawk was linked to, from a `#<id>` on the URL. The flight log's
  // detail modal points here rather than restating a squawk's status next to a
  // flight — one sheet, one answer to "is this fixed" — so arriving from there
  // has to land the reader ON the row, not merely on the page. A list of eight
  // and a fault you were just reading about is otherwise a hunt.
  const [linkedId, setLinkedId] = useState<string | null>(null);

  const canManage = Boolean(me?.capabilities.includes("squawk:manage"));

  usePageLoading(fleetLoading || (selected !== null && squawks === null));

  const load = useCallback(async () => {
    if (!aircraftId) return;
    // Always fetch everything and filter in the client: the list is small, and
    // toggling "show closed" shouldn't cost a round trip or a loading flash.
    setSquawks(
      await fetchRemembered<ApiSquawk>(
        `squawks:${aircraftId}`,
        `/api/squawks?aircraftId=${aircraftId}&status=all`
      )
    );
  }, [aircraftId]);

  useEffect(() => {
    load();
  }, [load]);
  // A squawk queued with no signal just reached the club.
  useOutboxSent(load);
  // The airplane too: the banner's counts and the grounded state ride on it.
  usePullToRefresh(() => Promise.all([load(), refreshAircraft()]));

  // Jump to the linked row, ONCE, after the first load that has rows in it.
  //
  // The guard is the point. Setting a status refetches the list, and an effect
  // keyed on `squawks` alone would re-run the scroll every time — so an officer
  // who followed a link here and then triaged three squawks would be yanked
  // back to the first one after each change. The highlight itself persists (it
  // lives in `linkedId`); it's the SCROLL that must happen only on arrival.
  const jumpedRef = useRef(false);
  useEffect(() => {
    if (squawks === null || jumpedRef.current) return;
    const id = window.location.hash.slice(1);
    if (!id) return;
    jumpedRef.current = true;
    setLinkedId(id);
    // The row may be filtered out of sight — a closed squawk, linked from an
    // old flight — so reveal it rather than scrolling to nothing.
    if (squawks.some((s) => s.id === id && s.status === "CLOSED")) {
      setShowClosed(true);
    }
    // A tick, so the reveal above has rendered before we measure.
    const timer = window.setTimeout(() => {
      document
        .getElementById(`squawk-${id}`)
        ?.scrollIntoView({ behavior: "smooth", block: "center" });
    }, 0);
    return () => window.clearTimeout(timer);
  }, [squawks]);

  const visible = useMemo(() => {
    const rows = (squawks ?? []).filter(
      (s) => showClosed || s.status !== "CLOSED"
    );
    return [...rows].sort(
      (a, b) =>
        SQUAWK_TRIAGE_ORDER.indexOf(a.status) -
          SQUAWK_TRIAGE_ORDER.indexOf(b.status) ||
        +new Date(b.createdAt) - +new Date(a.createdAt)
    );
  }, [squawks, showClosed]);

  const closedCount = (squawks ?? []).filter((s) => s.status === "CLOSED").length;

  async function setStatus(squawk: ApiSquawk, status: SquawkStatus) {
    setError(null);
    setBusyId(squawk.id);
    const result = await sendJson<ApiSquawk>(
      `/api/squawks/${squawk.id}`,
      "PATCH",
      { status }
    );
    setBusyId(null);
    if (!result.ok) {
      setError(result.error ?? "Could not update that squawk.");
      return;
    }
    // Grounding and in-work both change the app-wide banner and the Status
    // header, which read the aircraft, not this list.
    notifyAircraftChanged();
    await load();
  }

  /**
   * File a squawk that belongs to no checkout and no flight.
   *
   * Deliberately open to every member rather than to `squawk:manage`: reporting
   * a fault is not triaging one. It lands at NEW like every other member-filed
   * squawk — the API refuses to read a status off the body at all — and waits
   * here for the Safety Officer exactly as one raised from a card does.
   */
  async function addSquawk(draft: SquawkDraft) {
    if (!aircraftId || !selected || !me) return;
    setError(null);
    setAdding(true);
    // Through the outbox, photos and all: a fault noticed on the ramp is
    // usually reported from the ramp. With no signal it waits on the device
    // (the strip at the top says so) and files itself later.
    const result = await outbox.submit(
      squawkJob({
        owner: { userId: me.id, userName: me.name },
        label: `Squawk — ${draft.title}`,
        aircraftId,
        squawk: draft,
      })
    );
    if (result.kind === "refused") {
      setAdding(false);
      setError(result.error);
      return;
    }
    setAdding(false);
    // A new squawk is NEW, which is not a grounding, so the banner can't have
    // changed — but the Status tab counts open squawks off the aircraft, so it
    // is stale either way.
    notifyAircraftChanged();
    await load();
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
  if (squawks === null) return null;

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm text-gray-500 dark:text-gray-400">
          {canManage
            ? "You can set the status of any squawk."
            : "Read-only — the Safety Officer sets a squawk's status."}
        </p>
        <div className="flex items-center gap-2">
          {closedCount > 0 && (
            <Button
              variant="secondary"
              size="sm"
              onClick={() => setShowClosed((v) => !v)}
            >
              {showClosed ? "Hide" : `Closed (${closedCount})`}
            </Button>
          )}
        </div>
      </div>

      {error && (
        <p className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700 dark:bg-red-900/30 dark:text-red-300">
          {error}
        </p>
      )}

      {visible.length === 0 ? (
        <Card>
          <p className="text-sm text-gray-500 dark:text-gray-400">
            Nothing outstanding — the airplane is clean. Squawks you raise from
            a checkout land here as “New”, and so does anything you add with the +.
          </p>
        </Card>
      ) : (
        // Named so it can be told apart from the layout banner's list of
        // grounded titles, which also renders <li>s containing a squawk title.
        <ul aria-label="Squawks" className="space-y-3">
          {visible.map((s) => (
            <SquawkRow
              key={s.id}
              squawk={s}
              linked={s.id === linkedId}
              canManage={canManage}
              busy={busyId === s.id}
              onStatus={(status) => setStatus(s, status)}
              onChanged={load}
            />
          ))}
        </ul>
      )}

      {/* The same form the checkouts and the post-flight page use, so a fault
          is described the same way wherever it was noticed. It hands back a
          draft rather than posting, which is what lets this page attach the
          photos after the row exists. */}
      {/* The page's add action is the same floating "+" as the log,
          Reservations and Finances (Dylan, 2026-12-11), not a header button. */}
      <AddFab
        label="Add a squawk"
        onClick={() => {
          if (!adding) setAddOpen(true);
        }}
      />
      <AddFabSpacer />

      <SquawkDraftModal
        open={addOpen}
        onClose={() => setAddOpen(false)}
        onAdd={addSquawk}
      />
    </div>
  );
}

function SquawkRow({
  squawk,
  linked,
  canManage,
  busy,
  onStatus,
  onChanged,
}: {
  squawk: ApiSquawk;
  /** Arrived here by a link to this row — say which one. */
  linked: boolean;
  canManage: boolean;
  busy: boolean;
  onStatus: (status: SquawkStatus) => void;
  /** Something on the row was saved (the officer's note) — reload the list. */
  onChanged: () => void;
}) {
  // From the iPad up a squawk's details are simply part of the card — there's
  // room to read them without asking. A phone shows the first two lines and
  // the card's own header opens the rest: the thing you tap to read more is
  // the thing you're reading, not a small link somewhere under it. Two small
  // text links on one line ("Details", "Add a note") were two 15px targets
  // that read as one word.
  const wide = useMediaQuery(MD_UP, true);
  const [open, setOpen] = useState(false);
  const [editingNote, setEditingNote] = useState(false);
  // The camera button for the control row, and the thumbnails under it.
  const photoControls = useSquawkPhotos(squawk.id, squawk.photos ?? [], onChanged);
  const foldable = Boolean(squawk.description) && !wide;

  const heading = (
    <>
      <span className="flex items-start gap-2">
        {/* One status per card. An officer's is the picker beside (or, on a
            narrow card, under) the title, in the status's own colour; a
            member's is a badge in the same place. */}
        <span className="min-w-0 flex-1 font-medium">{squawk.title}</span>
        {foldable && (
          <svg
            aria-hidden="true"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth={2}
            strokeLinecap="round"
            strokeLinejoin="round"
            className={`mt-0.5 h-5 w-5 shrink-0 text-gray-400 transition-transform duration-200 ease-out ${
              open ? "rotate-180" : ""
            }`}
          >
            <path d="M6 9l6 6 6-6" />
          </svg>
        )}
      </span>
      <span className="block text-xs text-gray-500 dark:text-gray-400">
        Noted {formatDay(new Date(squawk.createdAt))} by {squawk.reportedBy.name}
      </span>
      {squawk.description && (
        <span
          data-testid="squawk-description"
          className={`mt-1 whitespace-pre-wrap text-sm text-gray-600 dark:text-gray-300 ${
            foldable && !open ? "line-clamp-2" : "block"
          }`}
        >
          {squawk.description}
        </span>
      )}
    </>
  );

  return (
    <li id={`squawk-${squawk.id}`} className="scroll-mt-24">
      {/* A CONTAINER, so the row lays out by the card's width: on a phone
          the controls go UNDER the title, full width, rather than beside it
          squeezing the title into a column a few words wide. */}
      <Card
        className={`@container space-y-3 transition ${
          linked ? "ring-2 ring-indigo-400 dark:ring-indigo-500" : ""
        }`}
      >
        <div className="flex flex-col gap-3 @xl:flex-row @xl:items-start @xl:justify-between">
          {foldable ? (
            <button
              type="button"
              onClick={() => setOpen((v) => !v)}
              aria-expanded={open}
              aria-label={`${squawk.title} — ${open ? "hide" : "show"} details`}
              data-row-text
              className="block min-w-0 flex-1 text-left"
            >
              {heading}
            </button>
          ) : (
            <div data-row-text className="min-w-0 flex-1">
              {heading}
            </div>
          )}

          {busy ? (
            <LoadingDots size="sm" />
          ) : canManage ? (
            // The officer's two tools for a squawk sit together: the status
            // (the dispatch decision) and the note (why). The note is an icon
            // button rather than a text link so both are 44px targets on one
            // row, and the picker keeps the width.
            <div className="flex w-full items-stretch gap-2 @xl:w-auto">
              {/* The whole controlled vocabulary, in one place, as coloured
                  chips: "okay to fly" and "aircraft grounded" in identical
                  grey make the reader parse the sentence. Same tones as the
                  badge, from lib/squawks.ts. */}
              <ChipSelect
                label="Status"
                hideLabel
                value={squawk.status}
                onChange={onStatus}
                className="min-w-0 flex-1 @xl:w-56 @xl:flex-none"
                options={SQUAWK_STATUSES.map((status) => ({
                  value: status,
                  label: SQUAWK_STATUS_LABELS[status],
                  tone: SQUAWK_STATUS_TONES[status],
                  hint: SQUAWK_STATUS_HINTS[status],
                }))}
              />
              <button
                type="button"
                onClick={() => setEditingNote((v) => !v)}
                aria-expanded={editingNote}
                aria-label={squawk.note ? "Edit the Safety Officer's note" : "Add a Safety Officer's note"}
                title={squawk.note ? "Edit note" : "Add a note"}
                className={`flex min-h-11 w-11 shrink-0 items-center justify-center rounded-lg border
                  transition-[background-color,scale] duration-150 ease-out active:scale-[0.97]
                  ${
                    editingNote
                      ? "border-indigo-400 bg-indigo-50 text-indigo-700 dark:border-indigo-500 dark:bg-indigo-900/30 dark:text-indigo-300"
                      : "border-gray-300 text-indigo-600 hover:bg-gray-50 dark:border-gray-600 dark:text-indigo-400 dark:hover:bg-gray-800"
                  }`}
              >
                <svg
                  aria-hidden="true"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth={2}
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  className="h-5 w-5"
                >
                  <path d="M12 20h9" />
                  <path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z" />
                </svg>
              </button>
              {photoControls.button}
            </div>
          ) : (
            // Read-only: the status where the picker would be, in full.
            <div className="flex shrink-0 items-center gap-1.5" data-testid="squawk-status">
              <Badge tone={SQUAWK_STATUS_TONES[squawk.status]}>
                {SQUAWK_STATUS_LABELS[squawk.status]}
              </Badge>
              <InfoTip label={SQUAWK_STATUS_LABELS[squawk.status]}>
                {SQUAWK_STATUS_HINTS[squawk.status]}
              </InfoTip>
              {photoControls.button}
            </div>
          )}
        </div>

        {photoControls.strip}

        <OfficerNote
          squawk={squawk}
          editing={canManage && editingNote}
          onDone={() => setEditingNote(false)}
          onSaved={onChanged}
        />

        {squawk.status === "CLOSED" && squawk.resolvedBy && (
          <p className="text-xs text-gray-500 dark:text-gray-400">
            Closed by {squawk.resolvedBy.name}
            {squawk.resolvedAt && ` on ${formatDay(new Date(squawk.resolvedAt))}`}
            {squawk.resolution ? ` — ${squawk.resolution}` : ""}
          </p>
        )}
      </Card>
    </li>
  );
}

/**
 * The Safety Officer's note on a squawk. Everyone reads it; the pencil beside
 * the status picker (only drawn for `squawk:manage`, and the route refuses
 * anyone else) opens it for editing in place — the note is a sentence or two
 * about the squawk in front of you, not a form of its own.
 */
function OfficerNote({
  squawk,
  editing,
  onDone,
  onSaved,
}: {
  squawk: ApiSquawk;
  editing: boolean;
  onDone: () => void;
  onSaved: () => void;
}) {
  const [draft, setDraft] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const note = squawk.note;

  // Each time the editor opens, it opens on the note as it stands now.
  useEffect(() => {
    if (!editing) return;
    setDraft(note?.text ?? "");
    setError(null);
  }, [editing, note?.text]);

  /** PATCH the note — `null` removes it — then reload the list. */
  async function save(text: string | null) {
    setBusy(true);
    setError(null);
    const result = await sendJson(`/api/squawks/${squawk.id}`, "PATCH", { note: text });
    setBusy(false);
    if (!result.ok) {
      setError(result.error ?? "Could not save the note.");
      return;
    }
    onDone();
    onSaved();
  }

  if (editing) {
    return (
      <div className="space-y-2">
        <Textarea
          label="Safety Officer's note"
          rows={3}
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          placeholder="Parts on order, OK for local flights until then…"
          maxLength={MAX_SQUAWK_NOTE_CHARS}
          autoFocus
        />
        {error && <p className="text-xs text-red-600 dark:text-red-400">{error}</p>}
        {/* A phone row: full width, 44px, the confirm on the right. Remove is
            destructive, so it takes the least room: an icon at the left edge,
            the same 44px square as the pencil that opened the editor. Three
            labelled buttons don't fit a phone's card without "Save note"
            wrapping onto two lines. */}
        <div className="flex gap-2 sm:justify-end">
          {note && (
            <button
              type="button"
              data-destructive
              aria-label="Remove note"
              title="Remove note"
              onClick={() => save(null)}
              disabled={busy}
              className="flex min-h-11 w-11 shrink-0 items-center justify-center rounded-lg text-red-600
                transition-[background-color,scale] duration-150 ease-out hover:bg-red-50
                enabled:active:scale-[0.97] disabled:opacity-70 sm:mr-auto sm:min-h-9 sm:w-9
                dark:text-red-400 dark:hover:bg-red-900/30"
            >
              <svg
                aria-hidden="true"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth={2}
                strokeLinecap="round"
                strokeLinejoin="round"
                className="h-5 w-5"
              >
                <path d="M3 6h18" />
                <path d="M8 6V4h8v2" />
                <path d="M19 6l-1 14H6L5 6" />
                <path d="M10 11v6M14 11v6" />
              </svg>
            </button>
          )}
          <Button
            variant="secondary"
            className="min-h-11 flex-1 whitespace-nowrap sm:min-h-0 sm:flex-none"
            onClick={onDone}
            disabled={busy}
          >
            Close
          </Button>
          <Button
            className="min-h-11 flex-1 whitespace-nowrap sm:min-h-0 sm:flex-none"
            onClick={() => save(draft.trim() ? draft : null)}
            disabled={busy || (!note && !draft.trim())}
          >
            {busy ? <LoadingDots size="sm" /> : "Save note"}
          </Button>
        </div>
      </div>
    );
  }

  if (!note) return null;

  return (
    <div className="rounded-lg bg-gray-50 px-3 py-2 dark:bg-gray-900/40">
      <p className="text-xs font-semibold uppercase tracking-wide text-gray-500 dark:text-gray-400">
        Safety Officer&rsquo;s note
      </p>
      <p className="mt-1 whitespace-pre-wrap text-sm">{note.text}</p>
      {(note.by || note.at) && (
        <p className="mt-1 text-xs text-gray-500 dark:text-gray-400">
          {note.by ? note.by.name : "Safety Officer"}
          {note.at ? `, ${formatDay(new Date(note.at))}` : ""}
        </p>
      )}
    </div>
  );
}
