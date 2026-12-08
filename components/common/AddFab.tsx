"use client";
// The page's "add" action as one floating "+" in the bottom-LEFT corner, on
// every device (Dylan, 2026-12-07: Flight log, Reservations and Finances
// all add through this, with no labelled button in the page header).
//
// Where it sits:
// - phone: above the bottom pill (`bottom-26`, the pill's own flat offset);
// - from `md` up: no pill, so the corner — but the corner of the CONTENT
//   COLUMN, past the rail (`w-60` = 15rem, the same measurement AppShell's
//   `md:pl-60` uses), so it never lands on the rail's Quick Log button.
//
// Rendered through `Floating` (into <body>), because <main> moves during a
// pull-to-refresh and a fixed child of it would move too. The plus is drawn,
// not typed: a "+" glyph sits on the font's math axis, above the disc's centre.
import Floating from "@/components/common/Floating";

export default function AddFab({ label, onClick }: { label: string; onClick: () => void }) {
  return (
    <Floating>
      <button
        type="button"
        onClick={onClick}
        aria-label={label}
        title={label}
        className="fixed bottom-26 left-5 z-20 flex h-14 w-14 items-center justify-center rounded-full bg-indigo-600 text-white shadow-lg transition hover:bg-indigo-700 active:scale-95 md:bottom-6 md:left-66"
      >
        <svg
          viewBox="0 0 24 24"
          width="26"
          height="26"
          fill="none"
          stroke="currentColor"
          strokeWidth="2.5"
          strokeLinecap="round"
          aria-hidden
        >
          <path d="M12 5v14M5 12h14" />
        </svg>
      </button>
    </Floating>
  );
}

/**
 * Room at the foot of a page so its last row can scroll out from under the
 * "+" (it's 3.5rem tall, 1.5rem up on a computer, above the pill on a phone).
 */
export function AddFabSpacer() {
  return <div aria-hidden className="h-20" />;
}
