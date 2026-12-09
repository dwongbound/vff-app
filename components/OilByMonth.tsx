"use client";
// The flight log's "Oil by month" pop-up, opened from the Club view's
// Oil / month tile (Dylan, 2026-12-09: the same shape as the Landings tile).
// One month at a time, picked from a list: the quarts put in that month and
// each time oil went in. The page fetches the report (it also feeds the tile)
// and hands it in; see GET /api/reports/oil and lib/oilReport.ts.
import { useEffect, useMemo, useState } from "react";
import Button from "@/components/common/Button";
import LoadingDots from "@/components/common/LoadingDots";
import Modal from "@/components/common/Modal";
import Select from "@/components/common/Select";
import { formatDay } from "@/lib/dates";
import { currentPeriod, formatPeriod, type Period } from "@/lib/finance";
import { formatQuarts, type OilMonth } from "@/lib/oilReport";

export default function OilByMonth({
  open,
  onClose,
  tailNumber,
  months,
  failed,
}: {
  open: boolean;
  onClose: () => void;
  tailNumber: string;
  /** Newest first; null while loading. */
  months: OilMonth[] | null;
  failed: boolean;
}) {
  const [period, setPeriod] = useState<Period>(currentPeriod());
  // Each time it opens, start on this month again.
  useEffect(() => {
    if (open) setPeriod(currentPeriod());
  }, [open]);

  const month = useMemo(() => months?.find((m) => m.period === period) ?? null, [months, period]);

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Oil by month"
      subtitle={`${tailNumber} · quarts added, from post-flight forms and Add Fuel`}
      footer={
        <Button variant="secondary" onClick={onClose}>
          Close
        </Button>
      }
    >
      <div className="space-y-3">
        {failed && (
          <p className="text-sm text-red-600 dark:text-red-400">Couldn&rsquo;t load the oil report.</p>
        )}
        {!failed && months === null && (
          <div className="flex items-center gap-2 py-2 text-sm text-gray-500 dark:text-gray-400">
            <LoadingDots label="Loading oil" />
            Loading oil
          </div>
        )}
        {months && (
          <>
            <Select
              label="Month"
              hideLabel
              value={period}
              onChange={(e) => setPeriod(e.target.value as Period)}
            >
              {months.map((m) => (
                <option key={m.period} value={m.period}>
                  {formatPeriod(m.period)}
                  {m.period === currentPeriod() ? " (so far)" : ""} · {formatQuarts(m.quarts)}
                </option>
              ))}
            </Select>
            {month && (
              <>
                <div className="text-2xl font-bold tabular" aria-label={`Oil added in ${formatPeriod(month.period)}`}>
                  {formatQuarts(month.quarts)}
                </div>
                {month.entries.length === 0 ? (
                  <p className="text-sm text-gray-500 dark:text-gray-400">No oil added this month.</p>
                ) : (
                  <ul className="divide-y divide-gray-200 text-sm dark:divide-gray-700">
                    {month.entries.map((entry, i) => (
                      <li key={i} className="flex min-h-11 items-center justify-between gap-3 py-2">
                        <span>
                          <span className="font-medium">{entry.who}</span>{" "}
                          <span className="text-gray-500 dark:text-gray-400">
                            · {formatDay(new Date(entry.on))} ·{" "}
                            {entry.source === "flight" ? "after a flight" : "Add Fuel"}
                          </span>
                        </span>
                        <span className="font-semibold tabular">{formatQuarts(entry.quarts)}</span>
                      </li>
                    ))}
                  </ul>
                )}
              </>
            )}
          </>
        )}
      </div>
    </Modal>
  );
}
