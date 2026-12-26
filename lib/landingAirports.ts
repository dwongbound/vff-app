// Where you landed, as a list of fields rather than a count.
//
// "Landings: 3" is the number the FAA cares about and the number the currency
// card counts, but it is not the thing a pilot knows at shutdown. What they
// know is where they went — Torrance, Santa Monica, Torrance — and the count
// falls out of that for free. Asking for the count instead throws away the
// route and then asks the pilot to do arithmetic about their own flight.
//
// So the box takes a list and this file turns it into the three columns the
// `Flight` row already has: `landings` (how many), `arrival` (the last one,
// which is where the airplane now is) and `route` (the whole thing, written
// out). No schema change, and the flight log renders it exactly as it renders
// a route typed by hand on the post-flight form.
//
// Repeats are NOT collapsed, and that's the whole reason this counts entries
// rather than distinct fields: KTOA → KSMO → KTOA is three landings at two
// airports, and the number that matters is three. Pattern work is the same
// story from the other end — six circuits at your home field is "KTOA" six
// times, which is exactly what the pilot would write in a paper logbook.

/** What one line of airports comes to, in the columns a Flight row holds. */
export interface LandingAirports {
  /** Every field, in the order they were landed at. Uppercase, no blanks. */
  codes: string[];
  /** How many landings that is — the count the currency rules read. */
  landings: number;
  /** Where the airplane ended up: the last code, or null if there are none. */
  arrival: string | null;
  /** The whole run from the KTOA departure, the way the log shows a route. */
  route: string | null;
}

/**
 * Anything a person might reasonably put between two airport identifiers.
 *
 * Commas are what the field's placeholder asks for, but people type what they
 * type: arrows because that's how a route is written on a whiteboard, slashes,
 * or just spaces. Accepting all of them costs one regex and saves a validation
 * error that would be about punctuation rather than about flying.
 */
const SEPARATORS = /[\s,;/]+|->|→|>/g;

/**
 * An airport identifier, loosely.
 *
 * Deliberately loose: ICAO (KTOA), the FAA three-letter form people actually
 * say (TOA), and the alphanumeric identifiers small fields carry (L35, 1C5,
 * 9CL2). What it rejects is prose — somebody typing "the practice area" into
 * the box should be told, not silently logged as a landing there.
 */
const IDENTIFIER = /^[A-Z0-9]{3,5}$/;

/** Uppercase, punctuation-free, one code per entry. */
function tokenize(input: string): string[] {
  return input
    .toUpperCase()
    .replace(SEPARATORS, " ")
    .split(" ")
    .map((token) => token.trim())
    .filter(Boolean);
}

/**
 * The list, as the three columns a flight stores.
 *
 * An empty box is a legitimate answer — a flight with no landing recorded is
 * an entry with a gap, the same way a missing tach start is, and the app's
 * rule everywhere else is that a gap beats a guess. It comes back as zero
 * landings and two nulls.
 */
export function parseLandingAirports(input: string): LandingAirports {
  const codes = tokenize(input);
  return {
    codes,
    landings: codes.length,
    arrival: codes.length ? codes[codes.length - 1] : null,
    // Written out from the departure, as the box shows it: "KTOA → KLGB → KTOA".
    route: codes.length ? [START_AIRPORT, ...codes].join(" → ") : null,
  };
}

/**
 * The club's field: every flight starts here (Dylan, 2026-12-07). The Landed at
 * box shows it as a fixed "KTOA →" in front of what's typed, so the line is
 * LANDINGS ONLY — "KTOA, KTOA, KTOA" after it is three circuits, never a
 * departure plus two. That's the whole fix for the ambiguity.
 */
export const START_AIRPORT = "KTOA";

/** KTOA, or the FAA three-letter form people also type. */
function isStartAirport(code: string): boolean {
  return code === START_AIRPORT || code === START_AIRPORT.slice(1);
}

/**
 * An OLD typed route's landings, without the field it departed from.
 *
 * Only for the Route box the forms used to have, which was a whole trip
 * starting where the flight left: "KTOA → KLGB → KTOA" there is two landings
 * and "KTOA -> KTOA" is one (Dylan, 2026-12-07). A lone "KTOA" is kept: it
 * can only be the one landing. Landed-at lists need none of this — the box's fixed "KTOA →"
 * means everything in them is a landing.
 */
export function withoutDeparture(codes: string[]): string[] {
  if (codes.length > 1 && isStartAirport(codes[0])) {
    return codes.slice(1);
  }
  return codes;
}

/**
 * What's wrong with the line, or null.
 *
 * Only ever complains about a token it cannot read as an identifier, and names
 * it — "'PRACTICE' doesn't look like an airport" tells you which of the four
 * things you typed to fix, where "invalid input" does not.
 */
export function landingAirportsError(input: string): string | null {
  const bad = tokenize(input).find((token) => !IDENTIFIER.test(token));
  if (!bad) return null;
  return `"${bad}" doesn't look like an airport identifier — use codes like KTOA or L35, separated by commas.`;
}

/** The empty-box prompt every filing form shows under "Landed at". */
export const LANDED_AT_HINT = "All airports landed at, 1 minimum";

/**
 * What stops a NEW flight being filed on its "Landed at" line, or null: an
 * unreadable token (as above), or nothing at all. Dylan, 2026-12-07: the line
 * is required — the landings report counts only what pilots log, so an empty
 * box is a flight the club can't claim a landing fee back for. Kept apart from
 * `landingAirportsError` because an empty box isn't wrong while you're still
 * typing, and the edit modal still saves old entries that never had one.
 */
export function requiredLandingAirportsError(input: string): string | null {
  const bad = landingAirportsError(input);
  if (bad) return bad;
  if (parseLandingAirports(input).codes.length === 0) {
    return "Add at least one airport you landed at.";
  }
  return null;
}

/**
 * A `landingAirports` value off a request body, as the list the column stores.
 *
 * Takes either a list (what the forms send) or one line of text (what an
 * assistant writing "KTOA, KSMO" sends), and runs both through the same
 * tokenizer as the Quick Log box so "ktoa → ksmo" and ["KTOA","KSMO"] store
 * the same thing. A token that isn't an identifier is an error naming it,
 * never silently dropped: dropping it would also drop a landing from the count.
 */
export function landingAirportsFromBody(
  value: unknown
): { codes: string[] } | { error: string } {
  if (value == null) return { codes: [] };
  let line: string;
  if (typeof value === "string") {
    line = value;
  } else if (Array.isArray(value) && value.every((entry) => typeof entry === "string")) {
    line = value.join(",");
  } else {
    return { error: "Landed at should be a list of airport identifiers." };
  }
  const error = landingAirportsError(line);
  if (error) return { error };
  return { codes: parseLandingAirports(line).codes };
}

/** The "Landed at" line with one more landing on the end of it. */
export function addLanding(input: string, code: string): string {
  const typed = input.trim().replace(/[,\s]+$/, "");
  return typed ? `${typed}, ${code}` : code;
}
