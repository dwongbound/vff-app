"use client";
// One audit finding, opened: the entries it's about (each a way into the log),
// and Mark OK, which takes it off the page until one of its figures changes.
import Link from "next/link";
import { useEffect, useState } from "react";
import { Chevron } from "@/components/audit/AuditCard";
import Button from "@/components/common/Button";
import LoadingDots from "@/components/common/LoadingDots";
import Modal from "@/components/common/Modal";
import { sendJson } from "@/lib/api";
import type { AuditFinding, AuditGap, AuditRow } from "@/lib/audit";
import { hapticTap } from "@/lib/haptics";

export default function FindingModal({
  finding,
  aircraftId,
  onClose,
  onMarked,
  onAddFlight,
}: {
  /** Null = closed. */
  finding: AuditFinding | null;
  aircraftId: string;
  onClose: () => void;
  /** OK'd, or un-OK'd: read the audit again. */
  onMarked: () => Promise<void>;
  onAddFlight: (gap: AuditGap) => void;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const id = finding?.id;
  useEffect(() => setError(null), [id]);

  async function mark() {
    if (!finding) return;
    hapticTap();
    setBusy(true);
    setError(null);
    const result = await sendJson("/api/audit", finding.okBy ? "DELETE" : "POST", {
      aircraftId,
      keys: finding.keys,
    });
    if (result.ok) await onMarked();
    else setError(result.error);
    setBusy(false);
  }

  // The booking belongs between the two flights it falls between.
  const before = finding?.booked.length ? finding.rows.slice(0, 1) : (finding?.rows ?? []);
  const after = finding?.booked.length ? finding.rows.slice(1) : [];

  return (
    <Modal
      open={finding !== null}
      onClose={onClose}
      title={finding?.heading ?? ""}
      subtitle={finding?.intro}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Close
          </Button>
          {finding !== null && finding.keys.length > 0 && (
            <Button
              variant={finding.okBy ? "secondary" : "primary"}
              onClick={mark}
              disabled={busy}
            >
              {busy ? <LoadingDots size="sm" /> : finding.okBy ? "Undo OK" : "Mark OK"}
            </Button>
          )}
        </>
      }
    >
      {finding && (
        <div className="-mx-5 -mb-5 divide-y divide-gray-200 border-t border-gray-200 sm:-mx-6 sm:-mb-6 dark:divide-gray-700 dark:border-gray-700">
          {before.map((row, i) => (
            <Row key={i} row={row} />
          ))}
          {finding.booked.length > 0 && (
            <div className="bg-red-50 px-5 py-3 sm:px-6 text-sm dark:bg-red-900/20">
              <p className="font-semibold text-red-800 dark:text-red-300">
                Booked in between, not logged
              </p>
              {finding.booked.map((line) => (
                <p key={line}>{line}</p>
              ))}
            </div>
          )}
          {after.map((row, i) => (
            <Row key={i} row={row} />
          ))}
          {finding.gap && !finding.okBy && (
            <button
              type="button"
              onClick={() => onAddFlight(finding.gap!)}
              className={`${LINE} font-semibold text-indigo-700 hover:bg-gray-50 dark:text-indigo-300 dark:hover:bg-gray-700/50`}
            >
              Add flight
              <Chevron />
            </button>
          )}
          {error && (
            <p role="alert" className="px-5 py-3 sm:px-6 text-sm text-red-700 dark:text-red-300">
              {error}
            </p>
          )}
        </div>
      )}
    </Modal>
  );
}

const LINE = "flex min-h-11 w-full items-center justify-between gap-3 px-5 py-3 sm:px-6 text-left text-sm";

function Row({ row }: { row: AuditRow }) {
  const body = (
    <>
      <span className="min-w-0 flex-1">
        <span className="block font-semibold">{row.title}</span>
        <span className="block text-gray-600 dark:text-gray-300">{row.sub}</span>
      </span>
      <span className="shrink-0 text-right tabular">
        <span className="block font-semibold">{row.value}</span>
        {row.valueSub && (
          <span className="block text-gray-600 dark:text-gray-300">{row.valueSub}</span>
        )}
      </span>
      {row.flightId && <Chevron />}
    </>
  );
  if (!row.flightId) return <div className={LINE}>{body}</div>;
  return (
    <Link
      href={`/log?open=${row.flightId}`}
      className={`${LINE} transition-colors hover:bg-gray-50 dark:hover:bg-gray-700/50`}
    >
      {body}
    </Link>
  );
}
