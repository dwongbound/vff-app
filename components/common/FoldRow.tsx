"use client";
// The part of a form most people skip, as one row that says what's in it:
// "Fuel and oil · None ›". Tapping opens it in place.
import { useId, useState, type ReactNode } from "react";

export default function FoldRow({
  title,
  summary,
  defaultOpen = false,
  children,
}: {
  title: string;
  /** What's inside, in a word or two, shown while it's shut. */
  summary: string;
  defaultOpen?: boolean;
  children: ReactNode;
}) {
  const [open, setOpen] = useState(defaultOpen);
  const id = useId();
  return (
    <div className="border-y border-gray-200 dark:border-gray-700">
      <button
        type="button"
        aria-expanded={open}
        aria-controls={id}
        onClick={() => setOpen((v) => !v)}
        className="flex min-h-11 w-full items-center justify-between gap-3 text-left text-sm"
      >
        <span className="font-medium text-gray-700 dark:text-gray-300">{title}</span>
        <span className="flex min-w-0 items-center gap-2 text-gray-600 dark:text-gray-300">
          {!open && <span className="truncate">{summary}</span>}
          <svg
            viewBox="0 0 20 20"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.75"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
            className={`h-4 w-4 shrink-0 transition-transform ${open ? "rotate-90" : ""}`}
          >
            <path d="M8 6l4 4-4 4" />
          </svg>
        </span>
      </button>
      {open && (
        <div id={id} className="space-y-4 pb-4 pt-1">
          {children}
        </div>
      )}
    </div>
  );
}
