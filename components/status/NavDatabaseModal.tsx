"use client";
// Which database cycle is in the GPS. The member picks the one it shows at
// start-up; when it runs out is the calendar's business, so nobody types a date.
import { useState } from "react";
import Button from "@/components/common/Button";
import LoadingDots from "@/components/common/LoadingDots";
import Modal from "@/components/common/Modal";
import { sendJson } from "@/lib/api";
import { clubDateKey } from "@/lib/dates";
import { hapticTap } from "@/lib/haptics";
import { cyclesAround, shortDay } from "@/lib/ifr";
import type { ApiAircraft } from "@/lib/types";

/** In the order `cyclesAround` gives them. */
const WHEN = ["Next", "Current", "Expired"];

export default function NavDatabaseModal({
  open,
  aircraft,
  onClose,
  onSaved,
}: {
  open: boolean;
  aircraft: ApiAircraft;
  onClose: () => void;
  onSaved: () => void;
}) {
  const today = clubDateKey(new Date());
  const cycles = cyclesAround(today);
  // Null until they pick: what's loaded, or the current cycle when that's
  // too old to be on the list.
  const [choice, setChoice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [refusal, setRefusal] = useState<string | null>(null);
  const loaded = cycles.find((c) => c.from === aircraft.navDatabaseFrom);
  const picked = choice ?? (loaded ?? cycles[1]).from;

  function close() {
    setChoice(null);
    setRefusal(null);
    onClose();
  }

  async function save() {
    setBusy(true);
    setRefusal(null);
    const result = await sendJson(`/api/aircraft/${aircraft.id}/database`, "PUT", {
      from: picked,
    });
    setBusy(false);
    if (!result.ok) {
      setRefusal(result.error);
      return;
    }
    hapticTap();
    close();
    onSaved();
  }

  return (
    <Modal
      open={open}
      onClose={close}
      title="Cycle in the GPS"
      footer={
        <>
          <Button variant="secondary" onClick={close}>
            Close
          </Button>
          <Button onClick={save} disabled={busy}>
            {busy ? <LoadingDots size="sm" /> : "Save"}
          </Button>
        </>
      }
    >
      <fieldset className="-mx-5 divide-y divide-gray-200 border-t border-gray-200 sm:-mx-6 dark:divide-gray-700 dark:border-gray-700">
        <legend className="sr-only">Cycle in the GPS</legend>
        {cycles.map((cycle, i) => (
          <label
            key={cycle.id}
            className="flex min-h-15 cursor-pointer items-center gap-3 px-5 text-sm has-focus-visible:bg-gray-50 sm:px-6 dark:has-focus-visible:bg-gray-700/50"
          >
            <span className="min-w-0 flex-1">
              <span className="block font-semibold">{cycle.id}</span>
              <span className="block text-gray-500 dark:text-gray-400">
                {shortDay(cycle.from, today)} to {shortDay(cycle.through, today)}
              </span>
            </span>
            <span className="text-gray-600 dark:text-gray-300">{WHEN[i]}</span>
            <input
              type="radio"
              name="nav-database-cycle"
              value={cycle.from}
              checked={cycle.from === picked}
              onChange={() => {
                hapticTap();
                setChoice(cycle.from);
              }}
              className="h-5 w-5 accent-indigo-600"
            />
          </label>
        ))}
      </fieldset>
      {refusal && (
        <p role="alert" className="mt-3 text-sm text-red-600 dark:text-red-400">
          {refusal}
        </p>
      )}
    </Modal>
  );
}
