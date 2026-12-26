"use client";
// Labeled text input. The <label> is tied to the <input> by id, which
// associates them for accessibility (and lets Playwright's getByLabel find
// them). The required "*" sits BESIDE the label rather than in it: getByLabel
// reads a label's whole text, aria-hidden or not, so a star inside turned
// "Password" into "Password*" and broke every exact match (sign-in included).
//
// The hint/error line sits OUTSIDE the <label> on purpose: anything inside it
// becomes part of the field's accessible name, so a hint would turn "Password"
// into "Password At least 8 characters" for screen readers (and break
// getByLabel("Password", { exact: true })).
import { InputHTMLAttributes, ReactNode, useId } from "react";

interface InputProps extends InputHTMLAttributes<HTMLInputElement> {
  label: string;
  /** Muted helper text under the field (units, format, why we ask). */
  hint?: ReactNode;
  /** Red validation message; replaces the hint while present. */
  error?: string | null;
  /**
   * Marks the field as one the form won't go without: a red "*" after the
   * caption, and `aria-required` for screen readers. Deliberately NOT the
   * native `required`, which would let the browser block a submit with its own
   * bubble instead of the page's message.
   */
  required?: boolean;
  /**
   * Fixed text drawn inside the box before what's typed ("KTOA →" on the
   * Landed at line, "$" on a price). Not part of the value and can't be
   * deleted; aria-hidden so it stays out of the field's accessible name.
   */
  prefix?: string;
  /**
   * Something at the box's right-hand end: a unit, or a small control about
   * the value. The caller makes room for it with a `pr-*` in `className`.
   */
  suffix?: ReactNode;
}

export default function Input({
  label,
  hint,
  error,
  required = false,
  prefix,
  suffix,
  className = "",
  ...props
}: InputProps) {
  // A number field asks for a number, so it opens the number pad — on the phone
  // in a member's hand on a ramp, that's the difference between two taps and a
  // QWERTY keyboard they have to switch out of. `type` alone doesn't do it
  // reliably on iOS, `inputMode` is what the keyboard actually reads.
  //
  // Defaulted rather than restated at every call site: every numeric field in
  // the app already passes one, and this is what stops the next one from
  // quietly not. A field that counts things (landings) should still pass
  // `inputMode="numeric"` for a pad with no decimal point on it.
  const inputMode =
    props.inputMode ?? (props.type === "number" ? "decimal" : undefined);
  // A caller's own id wins (it may be pointed at from elsewhere); otherwise
  // one is made so the label can name the field.
  const generatedId = useId();
  const inputId = props.id ?? generatedId;

  return (
    <div className="block">
      <div className="mb-1 text-sm font-medium text-gray-700 dark:text-gray-300">
        <label htmlFor={inputId}>{label}</label>
        {required ? (
          <span aria-hidden="true" className="ml-0.5 text-red-600 dark:text-red-400">
            *
          </span>
        ) : null}
      </div>
      <span className={prefix || suffix ? "relative block" : "contents"}>
        {prefix ? (
          <span
            aria-hidden="true"
            className="pointer-events-none absolute inset-y-0 left-3 flex items-center text-sm text-gray-500 dark:text-gray-400"
          >
            {prefix}
          </span>
        ) : null}
        <input
          id={inputId}
          aria-invalid={error ? true : undefined}
          aria-required={required ? true : undefined}
          inputMode={inputMode}
          className={`w-full rounded-lg border bg-white px-3 py-2 text-sm
            focus:outline-none focus:ring-1
            disabled:cursor-not-allowed disabled:opacity-60
            dark:bg-gray-800
            ${
              error
                ? "border-red-500 focus:border-red-500 focus:ring-red-500"
                : "border-gray-300 focus:border-indigo-500 focus:ring-indigo-500 dark:border-gray-600"
            } ${prefixPadding(prefix)} ${className}`}
          {...props}
        />
        {suffix ? (
          <span className="absolute inset-y-0 right-1.5 flex items-center">{suffix}</span>
        ) : null}
      </span>
      {error ? (
        <p className="mt-1 text-xs text-red-600 dark:text-red-400">{error}</p>
      ) : hint ? (
        <p className="mt-1 text-xs text-gray-500 dark:text-gray-400">{hint}</p>
      ) : null}
    </div>
  );
}

/** Room for the prefix: a "$" needs a little, "KTOA →" a lot. */
function prefixPadding(prefix: string | undefined): string {
  if (!prefix) return "";
  return prefix.length === 1 ? "pl-7" : "pl-18";
}
