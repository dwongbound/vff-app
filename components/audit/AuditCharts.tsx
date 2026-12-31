"use client";
// The Audit page's two charts: every flight laid end to end along the tach,
// and a bar a month. Plain HTML boxes sized in percent, so they fit any width.
import type { AuditBar, AuditStrip } from "@/lib/audit";

/** Labels nearer than this (percent of the strip) would print over each other. */
const LABEL_ROOM = 9;

export function AuditStripChart({
  strip,
  onOpen,
}: {
  strip: AuditStrip;
  onOpen: (findingId: string) => void;
}) {
  const span = Math.max(strip.to.tach - strip.from.tach, 0.01);
  const at = (reading: number) => ((reading - strip.from.tach) / span) * 100;
  // Biggest first, so where two crowd each other the one that matters is named.
  const labelled = new Set<string>();
  const taken: number[] = [];
  for (const gap of [...strip.gaps].filter((g) => !g.ok).sort((a, b) => b.hours - a.hours)) {
    const x = at(gap.start);
    if (taken.some((t) => Math.abs(t - x) < LABEL_ROOM)) continue;
    taken.push(x);
    labelled.add(gap.findingId);
  }

  return (
    <div className="mt-4" data-testid="tach-strip">
      <div className="relative h-10">
        {strip.flights.map((f, i) => (
          <span
            key={`${f.start}-${i}`}
            className={`absolute inset-y-0 border-r border-white dark:border-gray-800 ${
              i % 2 ? "bg-indigo-300" : "bg-indigo-400"
            }`}
            style={{ left: `${at(f.start)}%`, width: `${at(f.end) - at(f.start)}%` }}
          />
        ))}
        {strip.gaps.map((gap) => (
          <button
            key={gap.findingId}
            type="button"
            title={`${gap.hours.toFixed(2)} hr not logged`}
            aria-label={`Gap of ${gap.hours.toFixed(2)} hours`}
            onClick={() => onOpen(gap.findingId)}
            className={`absolute -bottom-1.5 top-0 w-2.5 -translate-x-1/2 border-2 border-white before:absolute before:-inset-2 dark:border-gray-800 ${
              gap.ok ? "bg-gray-500" : "bg-red-700 dark:bg-red-500"
            }`}
            style={{ left: `${(at(gap.start) + at(gap.end)) / 2}%` }}
          />
        ))}
      </div>
      {labelled.size > 0 && (
        <div className="relative mt-2 h-5" aria-hidden="true">
          {strip.gaps
            .filter((g) => labelled.has(g.findingId))
            .map((g) => (
              <span
                key={g.findingId}
                className="absolute -translate-x-1/2 text-sm font-semibold tabular text-red-700 dark:text-red-400"
                // Held in from the ends so the first and last aren't cut off.
                style={{ left: `clamp(1rem, ${(at(g.start) + at(g.end)) / 2}%, calc(100% - 1rem))` }}
              >
                {g.hours.toFixed(2)}
              </span>
            ))}
        </div>
      )}
      <div className="mt-1.5 flex justify-between text-sm tabular text-gray-600 dark:text-gray-300">
        <span>
          {strip.from.day}, {strip.from.tach.toFixed(2)}
        </span>
        <span>
          {strip.to.day}, {strip.to.tach.toFixed(2)}
        </span>
      </div>
    </div>
  );
}

export function AuditBars({
  name,
  unit,
  bars,
  usual,
  caption,
}: {
  name: string;
  unit: string;
  bars: AuditBar[];
  /** The band a normal month falls in. */
  usual?: { low: number; high: number };
  caption?: string;
}) {
  if (bars.length === 0) return null;
  // A little headroom, so the tallest bar's figure fits above it.
  const top = Math.max(usual?.high ?? 0, ...bars.map((b) => b.value ?? 0)) * 1.2;
  const height = (value: number) => `${(value / top) * 100}%`;
  const estimated = bars.some((b) => b.value !== null && b.logged !== null && b.logged < b.value);
  // Many months leave no room for words: a gap stands for an empty month, and
  // a phone gets "J F M".
  const crowded = bars.length > 6;

  return (
    <div className="mt-4">
      <div className="relative flex h-40 border-b border-gray-400 dark:border-gray-500">
        {usual && (
          <span
            className="absolute inset-x-0 bg-gray-200 dark:bg-gray-700"
            style={{ bottom: height(usual.low), height: height(usual.high - usual.low) }}
          />
        )}
        {bars.map((bar, i) => (
          <div
            key={`${bar.label}-${i}`}
            role="img"
            aria-label={`${name}, ${bar.label}: ${bar.value === null ? bar.empty : `${bar.value} ${unit}`}`}
            className="relative flex h-full min-w-0 flex-1 flex-col items-center justify-end"
          >
            {bar.value === null ? (
              !crowded && (
                <span className="px-1 pb-2 text-center text-xs text-gray-600 dark:text-gray-300">
                  {bar.empty}
                </span>
              )
            ) : (
              <>
                <span className={`mb-0.5 rounded bg-white font-semibold tabular dark:bg-gray-800 ${
                    crowded ? "text-xs sm:px-1 sm:text-sm" : "px-1 text-sm"
                  }`}
                >
                  {bar.value.toFixed(1)}
                </span>
                <span
                  className="flex w-1/2 flex-col gap-0.5 overflow-hidden rounded-t"
                  style={{ height: height(bar.value) }}
                >
                  {bar.logged !== null && bar.logged < bar.value && (
                    <span
                      className="bg-indigo-200 dark:bg-indigo-300"
                      style={{ flexGrow: bar.value - bar.logged }}
                    />
                  )}
                  {bar.logged !== 0 && (
                    <span className="bg-indigo-500" style={{ flexGrow: bar.logged ?? 1 }} />
                  )}
                </span>
              </>
            )}
          </div>
        ))}
      </div>
      <div className="mt-1.5 flex text-sm text-gray-600 dark:text-gray-300" aria-hidden="true">
        {bars.map((bar, i) => (
          <span key={`${bar.label}-${i}`} className="min-w-0 flex-1 text-center">
            <span className={crowded ? "sm:hidden" : "hidden"}>{bar.label[0]}</span>
            <span className={crowded ? "max-sm:hidden" : undefined}>{bar.label}</span>
          </span>
        ))}
      </div>
      <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-sm text-gray-600 dark:text-gray-300">
        {caption}
        {usual && (
          <>
            <Key className="bg-indigo-500">Logged</Key>
            {estimated && <Key className="bg-indigo-200 dark:bg-indigo-300">Worked out from cost</Key>}
            <Key className="bg-gray-200 dark:bg-gray-700">Usual</Key>
          </>
        )}
      </div>
    </div>
  );
}

function Key({ className, children }: { className: string; children: string }) {
  return (
    <span className="inline-flex items-center gap-1.5">
      <span className={`h-3 w-3 rounded-sm ${className}`} />
      {children}
    </span>
  );
}
