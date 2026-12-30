"use client";
// How long a VOR check or a database has left: the days in words, a bar that
// runs down, and the date. Amber always comes with words that say why.
import type { IfrStatus } from "@/lib/ifr";

const LOOK = {
  good: {
    ink: "",
    fill: "bg-green-600 dark:bg-green-500",
    track: "bg-green-100 dark:bg-green-950",
  },
  warning: {
    ink: "text-amber-700 dark:text-amber-400",
    fill: "bg-amber-500 dark:bg-amber-400",
    track: "bg-amber-100 dark:bg-amber-950",
  },
};

export default function IfrGauge({ label, status }: { label: string; status: IfrStatus }) {
  const look = LOOK[status.tone];
  return (
    <div className="space-y-2">
      <p className={`whitespace-nowrap text-xl font-bold ${look.ink}`}>{status.value}</p>
      {status.fraction === null ? (
        <div className="h-2 rounded-full border border-dashed border-gray-300 dark:border-gray-600" />
      ) : (
        <div
          role="meter"
          aria-label={`${label}: ${status.value}`}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={Math.round(status.fraction * 100)}
          className={`h-2 overflow-hidden rounded-full ${look.track}`}
        >
          <div
            className={`h-full rounded-full transition-[width] duration-500 ease-out ${look.fill}`}
            style={{ width: `${status.fraction * 100}%` }}
          />
        </div>
      )}
      <p className="text-xs text-gray-500 dark:text-gray-400">{status.note}</p>
    </div>
  );
}
