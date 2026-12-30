"use client";
// Sign for a VOR check. The four things 14 CFR 91.171(d) wants written down:
// the date, the place, the error, and the signature, which is whoever is signed
// in pressing Sign. An error over the limit can still be signed (it's what the
// receiver did), and the box says so before they do.
import { useState } from "react";
import Button from "@/components/common/Button";
import Choice from "@/components/common/Choice";
import DateTimeField from "@/components/common/DateTimeField";
import Input from "@/components/common/Input";
import LoadingDots from "@/components/common/LoadingDots";
import Modal from "@/components/common/Modal";
import { sendJson } from "@/lib/api";
import { clubDateKey } from "@/lib/dates";
import { hapticTap } from "@/lib/haptics";
import { OFFERED_VOR_KINDS, VOR_KINDS, passed, type VorCheckKind } from "@/lib/ifr";
import type { ApiVorCheck } from "@/lib/types";

const KIND_OPTIONS = OFFERED_VOR_KINDS.map((value) => ({ value, label: VOR_KINDS[value].label }));

export default function VorCheckModal(props: {
  open: boolean;
  aircraftId: string;
  /** How it was checked last time, which is most likely how it is this time. */
  lastKind?: VorCheckKind;
  onClose: () => void;
  onLogged: () => void;
}) {
  // A fresh form each time it opens.
  const [openings, setOpenings] = useState(0);
  const [wasOpen, setWasOpen] = useState(props.open);
  if (props.open !== wasOpen) {
    setWasOpen(props.open);
    if (props.open) setOpenings((n) => n + 1);
  }
  return <Form key={openings} {...props} />;
}

function Form({
  open,
  aircraftId,
  lastKind,
  onClose,
  onLogged,
}: Parameters<typeof VorCheckModal>[0]) {
  const today = clubDateKey(new Date());
  const [kind, setKind] = useState<VorCheckKind>(
    OFFERED_VOR_KINDS.find((k) => k === lastKind) ?? OFFERED_VOR_KINDS[0]
  );
  const [checkedOn, setCheckedOn] = useState(today);
  const [error, setError] = useState("");
  const [place, setPlace] = useState("");
  // Nothing is red until Sign has been pressed once.
  const [tried, setTried] = useState(false);
  const [busy, setBusy] = useState(false);
  const [refusal, setRefusal] = useState<string | null>(null);

  const errorDeg = error.trim() === "" ? NaN : Number(error);
  const { limitDeg } = VOR_KINDS[kind];
  const dateError = !checkedOn ? "Which day?" : checkedOn > today ? "Not yet" : null;
  const degreesError = errorDeg >= 0 && errorDeg <= 180 ? null : "How many degrees?";
  const placeError = place.trim() ? null : "Where was it checked?";
  const over = degreesError === null && !passed({ kind, errorDeg });

  async function sign() {
    setTried(true);
    if (dateError || degreesError || placeError) return;
    setBusy(true);
    setRefusal(null);
    const result = await sendJson<ApiVorCheck>("/api/vor-checks", "POST", {
      aircraftId,
      kind,
      checkedOn,
      errorDeg,
      place,
    });
    setBusy(false);
    if (!result.ok) {
      setRefusal(result.error);
      return;
    }
    hapticTap();
    onClose();
    onLogged();
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Log VOR check"
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Close
          </Button>
          <Button onClick={sign} disabled={busy}>
            {busy ? <LoadingDots size="sm" /> : "Sign"}
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        <Choice label="How" options={KIND_OPTIONS} value={kind} onChange={setKind} />
        <div className="grid grid-cols-[3fr_2fr] gap-3">
          <div className="min-w-0">
            <DateTimeField
              label="Date"
              mode="date"
              value={checkedOn}
              onChange={setCheckedOn}
              max={today}
              error={tried ? dateError : null}
            />
          </div>
          <div className="min-w-0">
            <Input
              label="Error"
              inputMode="decimal"
              value={error}
              onChange={(e) => setError(e.target.value.replace(/[^0-9.]/g, ""))}
              suffix={
                <span aria-hidden="true" className="pr-1.5 text-gray-500 dark:text-gray-400">
                  °
                </span>
              }
              className="pr-8"
              hint={`Limit ${limitDeg}°`}
              error={over ? `Over the ${limitDeg}° limit` : tried ? degreesError : null}
            />
          </div>
        </div>
        <Input
          label="Place"
          value={place}
          maxLength={120}
          onChange={(e) => setPlace(e.target.value)}
          error={tried ? placeError : null}
        />
        {refusal && (
          <p role="alert" className="text-sm text-red-600 dark:text-red-400">
            {refusal}
          </p>
        )}
      </div>
    </Modal>
  );
}
