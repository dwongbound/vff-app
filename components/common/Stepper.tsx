"use client";
// A small number with a minus and a plus: night landings, quarts of oil. The
// answer is nearly always 0, 1 or 2, so a tap beats opening the number pad;
// the box still takes typing for the rest ("0.25", "12").
//
// The two buttons are hidden from assistive tech on purpose: a number input is
// already a spinbutton with its own up and down, and a second pair announced
// for every stepper on a form is noise.
import { useId } from "react";
import { hapticTap } from "@/lib/haptics";
import { stepValue } from "@/lib/stepper";

export default function Stepper({
  label,
  value,
  onChange,
  step = 1,
  unit,
  hint,
}: {
  label: string;
  /** The box's string, like every other input; "" = not said. */
  value: string;
  onChange: (value: string) => void;
  step?: number;
  /** Drawn inside the box after the number ("qt"). */
  unit?: string;
  hint?: string;
}) {
  const id = useId();
  const button = (direction: 1 | -1, glyph: string) => (
    <button
      type="button"
      aria-hidden="true"
      tabIndex={-1}
      onClick={() => {
        hapticTap();
        onChange(stepValue(value, step * direction));
      }}
      className="flex h-11 w-11 shrink-0 items-center justify-center rounded-lg bg-gray-100 text-xl leading-none
        text-gray-900 transition-colors hover:bg-gray-200 dark:bg-gray-700 dark:text-gray-100 dark:hover:bg-gray-600"
    >
      {glyph}
    </button>
  );

  return (
    <div className="flex items-center justify-between gap-3">
      <div className="min-w-0">
        <label htmlFor={id} className="text-sm font-medium text-gray-700 dark:text-gray-300">
          {label}
        </label>
        {hint && <p className="text-xs text-gray-500 dark:text-gray-400">{hint}</p>}
      </div>
      <div className="flex shrink-0 items-center gap-2">
        {button(-1, "−")}
        <span className="relative block">
          <input
            id={id}
            type="number"
            min="0"
            step={step}
            inputMode={Number.isInteger(step) ? "numeric" : "decimal"}
            value={value}
            placeholder="0"
            onChange={(e) => onChange(e.target.value)}
            className={`h-11 w-20 rounded-lg border border-gray-300 bg-white text-sm focus:border-indigo-500
              focus:outline-none focus:ring-1 focus:ring-indigo-500 dark:border-gray-600 dark:bg-gray-800 ${
                unit ? "pl-3 pr-8" : "px-2 text-center"
              }`}
          />
          {unit && (
            <span
              aria-hidden="true"
              className="pointer-events-none absolute inset-y-0 right-3 flex items-center text-sm text-gray-500 dark:text-gray-400"
            >
              {unit}
            </span>
          )}
        </span>
        {button(1, "+")}
      </div>
    </div>
  );
}
