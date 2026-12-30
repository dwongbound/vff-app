"use client";
// The VOR log: every check signed for on this airplane, in a full-page drawer
// over Plane Status that scrolls within itself (Dylan, 2026-12-29: not a page of
// its own). Your own rows open (an admin's all do), only to be deleted: a signed
// check isn't edited, it's taken off and signed again.
import { useState } from "react";
import { useMe } from "@/components/MeProvider";
import Badge from "@/components/common/Badge";
import Button from "@/components/common/Button";
import ConfirmModal from "@/components/common/ConfirmModal";
import Modal from "@/components/common/Modal";
import IfrGauge from "@/components/status/IfrGauge";
import { sendJson } from "@/lib/api";
import { VOR_KINDS, passed, shortDay, type IfrStatus } from "@/lib/ifr";
import type { ApiVorCheck } from "@/lib/types";

export default function VorLogDrawer({
  open,
  checks,
  status,
  today,
  covered,
  onClose,
  onAdd,
  onChanged,
}: {
  open: boolean;
  /** Newest first. */
  checks: ApiVorCheck[];
  status: IfrStatus;
  today: string;
  /** The check form is open on top, so Escape belongs to it. */
  covered: boolean;
  onClose: () => void;
  onAdd: () => void;
  /** A check came off: read the log again. */
  onChanged: () => void;
}) {
  const { me } = useMe();
  const [deleting, setDeleting] = useState<ApiVorCheck | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  function closeDelete() {
    setDeleting(null);
    setError(null);
  }

  async function remove(check: ApiVorCheck) {
    setBusy(true);
    const result = await sendJson(`/api/vor-checks/${check.id}`, "DELETE");
    setBusy(false);
    if (!result.ok) {
      setError(result.error);
      return;
    }
    closeDelete();
    onChanged();
  }

  return (
    <>
      <Modal
        open={open}
        onClose={covered || deleting ? () => {} : onClose}
        title="VOR log"
        size="drawer"
        footer={
          <>
            <Button variant="secondary" onClick={onClose}>
              Close
            </Button>
            <Button onClick={onAdd}>Log check</Button>
          </>
        }
      >
        <div className="space-y-4">
          <IfrGauge label="VOR check" status={status} />
          {checks.length > 0 && (
            <ul
              aria-label="VOR checks"
              className="-mx-5 divide-y divide-gray-200 border-y border-gray-200 sm:-mx-6 dark:divide-gray-700 dark:border-gray-700"
            >
              {checks.map((check) => (
                <li key={check.id}>
                  {check.mine || me?.isAdmin ? (
                    <button
                      type="button"
                      onClick={() => setDeleting(check)}
                      className="w-full text-left transition-colors hover:bg-gray-50 dark:hover:bg-gray-700/50"
                    >
                      <CheckRow check={check} today={today} />
                    </button>
                  ) : (
                    <CheckRow check={check} today={today} />
                  )}
                </li>
              ))}
            </ul>
          )}
        </div>
      </Modal>
      <ConfirmModal
        open={deleting !== null}
        title="Delete VOR check"
        confirmLabel="Delete"
        tone="danger"
        busy={busy}
        error={error}
        onConfirm={() => deleting && remove(deleting)}
        onCancel={closeDelete}
      >
        {deleting && (
          <p>
            The {VOR_KINDS[deleting.kind].label} check on {shortDay(deleting.checkedOn, today)}{" "}
            comes off the log.
          </p>
        )}
      </ConfirmModal>
    </>
  );
}

function CheckRow({ check, today }: { check: ApiVorCheck; today: string }) {
  const { label, limitDeg } = VOR_KINDS[check.kind];
  const ok = passed(check);
  return (
    <span className="flex items-start gap-3 px-5 py-3 text-sm sm:px-6">
      <span data-row-text className="min-w-0 flex-1">
        <span className="block font-semibold">
          {shortDay(check.checkedOn, today)} · {label}
        </span>
        <span className="block break-words text-gray-600 dark:text-gray-300">{check.place}</span>
        <span className="mt-0.5 block text-xs text-gray-500 dark:text-gray-400">
          Signed by {check.signedBy.name}
        </span>
      </span>
      <span className="flex flex-col items-end gap-0.5">
        <span className="text-lg font-bold leading-6">{check.errorDeg}°</span>
        <Badge tone={ok ? "green" : "red"}>{ok ? "Pass" : `Over ${limitDeg}°`}</Badge>
      </span>
    </span>
  );
}
