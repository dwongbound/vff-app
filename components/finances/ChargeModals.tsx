"use client";
// The windows a statement line opens — edit, delete — and the club balance's own.
import { useState } from "react";
import ConfirmModal from "@/components/common/ConfirmModal";
import Input from "@/components/common/Input";
import MoneyInput from "@/components/common/MoneyInput";
import Choice from "@/components/common/Choice";
import PhotoUploader from "@/components/PhotoUploader";
import { NoImageSupport, usePhotoSupport } from "@/components/PhotoSupportProvider";
import { uploadChargeFiles } from "@/lib/chargeUploads";
import { sendJson } from "@/lib/api";
import {
  formatMoney,
  isClubLine,
  isHandEntered,
  parseDollars,
  type ChargeKind,
} from "@/lib/finance";
import PhotoViewer from "@/components/PhotoViewer";
import LoadingImage from "@/components/LoadingImage";
import type { ApiCharge } from "@/lib/types";

/** A stored instant as the date box's "YYYY-MM-DD", on the club's calendar. */
function dateBoxValue(iso: string): string {
  const d = new Date(iso);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

/**
 * The pencil: correct a line's amount, wording and date, add or remove its
 * attachments, and — on a CLUB line only — record the day the club paid it
 * out. A member line has no paid date: a payment is its own line. The DIRECTION is a switch rather than a minus sign
 * (a lost "-" would bill somebody instead of crediting them, the same reason
 * the payback rule takes a flag). Changing the date to another month moves
 * the line there; a monthly dues line is held to its own month by the server.
 */
export function EditLineModal({
  charge,
  onSaved,
  onClose,
}: {
  charge: ApiCharge;
  onSaved: (after: ApiCharge) => void | Promise<void>;
  onClose: () => void;
}) {
  const club = isClubLine(charge);
  const { enabled: photosEnabled } = usePhotoSupport();
  const [photos, setPhotos] = useState(charge.photos);
  const [files, setFiles] = useState<File[]>([]);
  const [description, setDescription] = useState(charge.description);
  const [amount, setAmount] = useState((Math.abs(charge.amountCents) / 100).toFixed(2));
  const [negative, setNegative] = useState(charge.amountCents < 0);
  const [day, setDay] = useState(dateBoxValue(charge.incurredOn));
  const [paidDay, setPaidDay] = useState(charge.paidAt ? dateBoxValue(charge.paidAt) : "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function save() {
    const cents = parseDollars(amount);
    if (!cents) {
      setError("Enter an amount.");
      return;
    }
    const signed = negative ? -Math.abs(cents) : Math.abs(cents);
    // Only what changed, so an untouched field can't trip a rule it never
    // meant to (a dues line's date, say).
    const body: Record<string, unknown> = {};
    if (description.trim() !== charge.description) body.description = description;
    if (signed !== charge.amountCents) body.amountDollars = (signed / 100).toFixed(2);
    if (day !== dateBoxValue(charge.incurredOn)) body.incurredOn = day;
    // Club lines only: the day the club paid it out, a record.
    if (club && paidDay !== (charge.paidAt ? dateBoxValue(charge.paidAt) : "")) body.paidOn = paidDay;
    const removed = photos.length !== charge.photos.length;
    if (Object.keys(body).length === 0 && files.length === 0 && !removed) {
      onClose();
      return;
    }
    setError(null);
    setBusy(true);
    let after: ApiCharge = { ...charge, photos };
    if (Object.keys(body).length > 0) {
      const result = await sendJson<ApiCharge>(`/api/finances/charges/${charge.id}`, "PATCH", body);
      if (!result.ok || !result.data) {
        setBusy(false);
        setError(result.error ?? "Couldn't save that line.");
        return;
      }
      after = { ...result.data, photos };
    }
    if (files.length > 0) {
      const upload = await uploadChargeFiles(charge.id, files);
      after = { ...after, photos: [...photos, ...upload.uploaded] };
      if (upload.error) {
        setBusy(false);
        setPhotos(after.photos);
        setFiles([]);
        setError(upload.error);
        return;
      }
    }
    setBusy(false);
    await onSaved(after);
  }

  // Which attachment is open full screen, if any.
  const [viewingPhoto, setViewingPhoto] = useState<number | null>(null);

  /** Take one attachment off the line, on the spot. */
  async function removePhoto(id: string) {
    setError(null);
    const result = await sendJson<unknown>(`/api/photos/${id}`, "DELETE");
    if (!result.ok) {
      setError(result.error ?? "Couldn't remove that attachment.");
      return;
    }
    setPhotos((current) => current.filter((p) => p.id !== id));
  }

  return (
    <ConfirmModal
      open
      title="Edit line"
      subtitle={charge.member?.name ?? "Club"}
      confirmLabel="Save"
      tone="primary"
      busy={busy}
      error={error}
      onConfirm={save}
      onCancel={onClose}
    >
      <div className="space-y-3">
        <Input
          label="What for"
          value={description}
          onChange={(e) => setDescription(e.target.value)}
        />
        <Choice
          label="Which way"
          variant="segmented"
          options={[
            { value: "plus", label: club ? "Money in" : "Charge" },
            { value: "minus", label: club ? "Money out" : "Credit" },
          ]}
          value={negative ? "minus" : "plus"}
          onChange={(v) => setNegative(v === "minus")}
        />
        <div className="grid grid-cols-2 gap-3">
          <MoneyInput label="Amount" value={amount} onChange={setAmount} placeholder="0.00" />
          <Input
            label="Date"
            type="date"
            value={day}
            onChange={(e) => setDay(e.target.value)}
          />
        </div>
        {club && (
          <Input
            label="Paid on"
            type="date"
            value={paidDay}
            onChange={(e) => setPaidDay(e.target.value)}
          />
        )}
        {photos.length > 0 && (
          <div>
            <span className="mb-1 block text-sm font-medium text-gray-700 dark:text-gray-300">
              Attached
            </span>
            {!photosEnabled ? (
              <NoImageSupport />
            ) : (
              <div className="flex flex-wrap gap-2">
                <PhotoViewer photos={photos} openAt={viewingPhoto} onClose={() => setViewingPhoto(null)} label="Attachment" />
                {photos.map((p, i) => (
                  <div
                    key={p.id}
                    className="relative h-20 w-20 overflow-hidden rounded-lg border border-gray-200 dark:border-gray-700"
                  >
                    <button
                      type="button"
                      onClick={() => setViewingPhoto(i)}
                      aria-label={`Open attachment ${i + 1}`}
                      className="block h-full w-full"
                    >
                      <LoadingImage
                        src={`/api/photos/${p.id}`}
                        alt={p.caption ?? "Attachment"}
                        boxClassName="h-full w-full"
                        className="h-full w-full object-cover"
                      />
                    </button>
                    <button
                      type="button"
                      onClick={() => removePhoto(p.id)}
                      aria-label="Remove attachment"
                      className="absolute right-0.5 top-0.5 flex h-5 w-5 items-center justify-center rounded-full bg-black/60 text-xs text-white"
                    >
                      ✕
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
        <PhotoUploader
          files={files}
          onChange={setFiles}
          label={photos.length > 0 ? "Add more" : "Attachments"}
        />
        {!isHandEntered(charge.kind) && (
          <p className="text-xs text-gray-500 dark:text-gray-400">
            This line is worked out from {REBUILT_FROM[charge.kind] ?? "its source"}; a later
            change there writes it again.
          </p>
        )}
      </div>
    </ConfirmModal>
  );
}

/** Where a line's source would write it back from, for the delete dialog. */
const REBUILT_FROM: Partial<Record<ChargeKind, string>> = {
  DUES: "its recurring rule",
  PAYBACK: "its recurring rule",
  CLUB_RECURRING: "its recurring rule",
  FLIGHT: "its flight",
  LANDING_FEE: "its flight",
  FUEL_CREDIT: "its flight or fill-up",
};

/** The one confirmation on the page: a delete can't be taken back. */
export function DeleteLineModal({
  charge,
  busy,
  error,
  onConfirm,
  onCancel,
}: {
  charge: ApiCharge;
  busy: boolean;
  error: string | null;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  const member = charge.member;
  const where = member ? `${member.name}\u2019s statement` : "the club\u2019s books";
  const source = isHandEntered(charge.kind) ? null : REBUILT_FROM[charge.kind];
  return (
    <ConfirmModal
      open
      title="Delete this line?"
      subtitle={`${member?.name ?? "Club"} · ${charge.description} · ${formatMoney(charge.amountCents)}`}
      confirmLabel="Delete"
      tone="danger"
      busy={busy}
      error={error}
      onConfirm={onConfirm}
      onCancel={onCancel}
    >
      <p>
        It disappears from {where} and from the club&rsquo;s totals.
        {source && (
          <>
            {" "}
            It won&rsquo;t be rebuilt from {source}, even if that changes later.
          </>
        )}{" "}
        To keep a record that it was charged and unwound, <strong>void</strong> it
        instead.
      </p>
      <p className="text-gray-500 dark:text-gray-400">This can&rsquo;t be undone.</p>
    </ConfirmModal>
  );
}

/**
 * The Finance Officer sets the club balance to what the bank says. The server
 * writes one club line for the difference (see /api/finances/balance), so the
 * figure typed here becomes the starting point every later payment and club
 * line moves from — and the reset stays on the books, where voiding it undoes
 * it.
 */
export function SetBalanceModal({
  currentCents,
  onClose,
  onSaved,
}: {
  currentCents: number;
  onClose: () => void;
  onSaved: () => Promise<void>;
}) {
  const [value, setValue] = useState((currentCents / 100).toFixed(2));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  /** Send the new figure; the page reloads its books once it lands. */
  async function save() {
    if (parseDollars(value) === null) {
      setError("Enter the club balance.");
      return;
    }
    setBusy(true);
    setError(null);
    const result = await sendJson("/api/finances/balance", "POST", { balanceDollars: value });
    setBusy(false);
    if (!result.ok) {
      setError(result.error ?? "Couldn't set the balance.");
      return;
    }
    await onSaved();
  }

  return (
    <ConfirmModal
      open
      title="Set club balance"
      subtitle={`Now ${formatMoney(currentCents)}`}
      confirmLabel="Save"
      tone="primary"
      cancelLabel="Close"
      busy={busy}
      error={error}
      onConfirm={save}
      onCancel={onClose}
    >
      <MoneyInput label="Club balance" value={value} onChange={setValue} />
      <p className="text-gray-500 dark:text-gray-400">
        Payments and club lines from now on add to or take from this figure. The change is
        kept as a club line, so voiding it undoes it.
      </p>
    </ConfirmModal>
  );
}
