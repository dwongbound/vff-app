"use client";
// "Landed at" — every field landed at, in order, on the forms that also keep
// a Landings count (post-flight, add flight, edit flight). The Quick Log box
// is the same idea with no count beside it.
//
// It's what the club's landings-by-airport report counts (the landing-fee
// reimbursement claim), and the form copies its count into Landings and its
// last field into To, so the pilot types the route once. REQUIRED on the forms
// that file a new flight (`required`, checked with
// `requiredLandingAirportsError` — Dylan, 2026-12-07); the edit modal leaves
// it optional, since older entries never had one.
import Input from "@/components/common/Input";
import {
  LANDED_AT_HINT,
  landingAirportsError,
  parseLandingAirports,
  START_AIRPORT,
  type LandingAirports,
} from "@/lib/landingAirports";

export default function LandedAtInput({
  value,
  onChange,
  hint,
  required = false,
}: {
  value: string;
  /** The new text, and what it parses to (null while it has a bad token). */
  onChange: (value: string, parsed: LandingAirports | null) => void;
  /** Shown while the box is empty, in place of the default. */
  hint?: string;
  /** A filing form's line: starred, and the submit refuses an empty box. */
  required?: boolean;
}) {
  const error = landingAirportsError(value);
  const parsed = parseLandingAirports(value);

  /** The line under the box: an empty-box prompt, or the list counted back. */
  function hintText(): string {
    if (parsed.landings === 0) {
      return hint ?? LANDED_AT_HINT;
    }
    const plural = parsed.landings === 1 ? "landing" : "landings";
    return `${parsed.landings} ${plural} · ends at ${parsed.arrival}`;
  }

  return (
    <Input
      label="Landed at"
      required={required}
      value={value}
      onChange={(e) => {
        const next = e.target.value;
        onChange(next, landingAirportsError(next) ? null : parseLandingAirports(next));
      }}
      // Every flight starts at KTOA, shown as a fixed "KTOA →" so the line is
      // landings only: "KTOA, KTOA, KTOA" after it is three circuits, never a
      // departure plus two (Dylan, 2026-12-07).
      prefix={`${START_AIRPORT} →`}
      placeholder="KLGB, KTOA"
      autoCapitalize="characters"
      autoCorrect="off"
      spellCheck={false}
      className="uppercase"
      error={error}
      hint={hintText()}
    />
  );
}

/**
 * The `landingAirports` a form sends for its "Landed at" line: the codes, or
 * an empty list when the box is empty or unreadable (the box shows the error,
 * and the submit refuses on it first).
 */
export function landedAtCodes(value: string): string[] {
  if (landingAirportsError(value)) return [];
  return parseLandingAirports(value).codes;
}

/**
 * The line written out as a route from the KTOA departure ("KTOA → KCMA →
 * KTOA" for a "KCMA, KTOA" line), or null. The forms
 * have no separate Route box any more — Dylan, 2026-12-07: "that's the same
 * thing as landed at" — so this is what fills the flight's `route` column.
 */
export function landedAtRoute(value: string): string | null {
  if (landingAirportsError(value)) return null;
  return parseLandingAirports(value).route;
}
