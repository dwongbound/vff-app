"use client";
// Pick one of a few, with every option on screen: a flight's type, how long a
// booking is, whose card paid. A native <select> hides the options behind a
// tap and a wheel; two to seven short words are quicker read than opened.
//
// Three looks for one behaviour. `chips` wrap and suit a handful of short
// labels; `segmented` is Apple's control, for two or three sides of one
// question; `mini` is that control shrunk to sit INSIDE another field's box and
// qualify it (the oil reading's Cold / Hot), its label only spoken. All are real radio inputs laid invisibly over their label, so
// arrow keys, form semantics and screen readers work without any of it being
// written here, and the whole chip is the target.
import { useId, type ReactNode } from "react";
import { hapticTap } from "@/lib/haptics";

export interface ChoiceOption<T extends string> {
  value: T;
  label: string;
}

export default function Choice<T extends string>({
  label,
  options,
  value,
  onChange,
  variant = "chips",
  hint,
}: {
  label: string;
  options: ChoiceOption<T>[];
  value: T;
  onChange: (value: T) => void;
  variant?: "chips" | "segmented" | "mini";
  /** Muted line under the choices: what the picked one means. */
  hint?: ReactNode;
}) {
  const name = useId();
  const mini = variant === "mini";
  const segmented = variant === "segmented" || mini;

  return (
    <fieldset className="min-w-0">
      <legend
        className={mini ? "sr-only" : "mb-1 text-sm font-medium text-gray-700 dark:text-gray-300"}
      >
        {label}
      </legend>
      <div
        className={
          segmented
            ? "flex gap-0.5 rounded-lg bg-gray-200 p-0.5 dark:bg-gray-700"
            : "flex flex-wrap gap-2"
        }
      >
        {options.map((option) => (
          <label
            key={option.value}
            className={`relative flex cursor-pointer items-center justify-center
              ${mini ? "h-6 rounded-md px-1.5 text-xs" : "min-h-11 rounded-lg px-3 text-sm"}
              transition-colors has-focus-visible:ring-2 has-focus-visible:ring-indigo-500 ${
                segmented ? "flex-1 text-center" : "border"
              } ${lookOf(option.value === value, segmented)}`}
          >
            <input
              type="radio"
              name={name}
              value={option.value}
              checked={option.value === value}
              onChange={() => {
                hapticTap();
                onChange(option.value);
              }}
              // The mini one is drawn small but tapped at the full height of the
              // box it sits in.
              className={`absolute left-0 w-full cursor-pointer opacity-0 ${
                mini ? "-top-2.5 h-11" : "top-0 h-full"
              }`}
            />
            {option.label}
          </label>
        ))}
      </div>
      {hint && <p className="mt-1 text-xs text-gray-500 dark:text-gray-400">{hint}</p>}
    </fieldset>
  );
}

/** The colours of one option: picked or not, on a track or on its own. */
function lookOf(picked: boolean, segmented: boolean): string {
  if (segmented) {
    if (picked) return "bg-white font-semibold text-gray-900 shadow-sm dark:bg-gray-900 dark:text-gray-100";
    return "text-gray-700 dark:text-gray-200";
  }
  if (picked) return "border-indigo-600 bg-indigo-600 font-medium text-white";
  return "border-gray-300 bg-white text-gray-900 hover:bg-gray-50 dark:border-gray-600 dark:bg-gray-800 dark:text-gray-100 dark:hover:bg-gray-700";
}
