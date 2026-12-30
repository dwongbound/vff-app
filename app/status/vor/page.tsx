"use client";
// Plane Status › VOR log: every VOR check signed for on this airplane, and the
// "+" that signs another. Your own rows open (an admin's all do), only to be
// deleted: a signed check isn't edited, it's taken off and signed again.
import { useCallback, useEffect, useState } from "react";
import { useAircraft } from "@/components/AircraftProvider";
import { usePageLoading } from "@/components/LoadingProvider";
import { useMe } from "@/components/MeProvider";
import { usePullToRefresh } from "@/components/PullToRefresh";
import AddFab, { AddFabSpacer } from "@/components/common/AddFab";
import Badge from "@/components/common/Badge";
import Card from "@/components/common/Card";
import ConfirmModal from "@/components/common/ConfirmModal";
import IfrGauge from "@/components/status/IfrGauge";
import VorCheckModal from "@/components/status/VorCheckModal";
import { sendJson } from "@/lib/api";
import { clubDateKey } from "@/lib/dates";
import { VOR_KINDS, passed, shortDay, vorStatus } from "@/lib/ifr";
import { fetchRemembered, recall } from "@/lib/pageCache";
import type { ApiVorCheck } from "@/lib/types";

export default function VorLogPage() {
  const { selected, loading: fleetLoading } = useAircraft();
  const { me } = useMe();
  const aircraftId = selected?.id ?? null;
  const [checks, setChecks] = useState<ApiVorCheck[] | null>(() =>
    recall(`vor-checks:${aircraftId}`)
  );
  const [adding, setAdding] = useState(false);
  const [deleting, setDeleting] = useState<ApiVorCheck | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  usePageLoading(fleetLoading || (selected !== null && checks === null));

  const load = useCallback(async () => {
    if (!aircraftId) return;
    setChecks(
      await fetchRemembered<ApiVorCheck>(
        `vor-checks:${aircraftId}`,
        `/api/vor-checks?aircraftId=${aircraftId}`
      )
    );
  }, [aircraftId]);
  useEffect(() => {
    load();
  }, [load]);
  usePullToRefresh(load);

  if (!selected) {
    return (
      <Card>
        <p className="text-sm text-gray-600 dark:text-gray-400">
          No airplane set up yet — an admin can add one from Club settings.
        </p>
      </Card>
    );
  }
  if (checks === null) return null;

  const today = clubDateKey(new Date());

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
    await load();
  }

  return (
    <div className="space-y-3">
      <Card className="space-y-2">
        <h2 className="text-sm font-medium text-gray-700 dark:text-gray-300">VOR check</h2>
        <IfrGauge label="VOR check" status={vorStatus(checks, today)} />
      </Card>

      {checks.length > 0 && (
        <Card padded={false} className="overflow-hidden">
          <ul aria-label="VOR checks" className="divide-y divide-gray-200 dark:divide-gray-700">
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
        </Card>
      )}

      <AddFab label="Log VOR check" onClick={() => setAdding(true)} />
      <AddFabSpacer />

      <VorCheckModal
        open={adding}
        aircraftId={selected.id}
        lastKind={checks[0]?.kind}
        onClose={() => setAdding(false)}
        onLogged={load}
      />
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
    </div>
  );
}

function CheckRow({ check, today }: { check: ApiVorCheck; today: string }) {
  const { label, limitDeg } = VOR_KINDS[check.kind];
  const ok = passed(check);
  return (
    <span className="flex items-start gap-3 px-4 py-3 text-sm">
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
