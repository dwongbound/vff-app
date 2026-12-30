// Shapes the API returns to the client. Prisma's own types describe db rows
// (Date objects, every column); these describe what actually crosses the wire
// after JSON.stringify — dates as ISO strings, relations flattened to what the
// UI needs.
import type { ApiFlightCharge } from "./flightCharges";
import type { CheckoutKind, Values } from "./checkouts";
import type { Purpose } from "./constants";
import type { VorCheckKind } from "./ifr";
import type { MaintenanceCategory } from "./maintenance";
import type { SquawkStatus } from "./squawks";
import type { ChargeKind } from "./finance";
import type { Capability, Position } from "./positions";
import type { SignupCodeKind } from "./signupCodes";

export interface ApiUserSummary {
  id: string;
  name: string;
  email: string | null;
}

export interface ApiAircraft {
  id: string;
  tailNumber: string;
  model: string;
  year: number | null;
  hourlyRateCents: number | null;
  fuelCapacityGal: number | null;
  homeBase: string | null;
  lastTach: number | null;
  lastHobbs: number | null;
  active: boolean;
  notes: string | null;
  /**
   * Weight & balance. `wbProfile` is an id into lib/weightBalance.ts (the
   * type's stations and envelope); the other three are this airframe's own
   * basis, off its latest W&B revision. All null on an airplane nobody has
   * entered a basis for, which is what makes the tool say so.
   */
  wbProfile: string | null;
  emptyWeightLbs: number | null;
  emptyMomentLbIn: number | null;
  weighedOn: string | null;
  /** First day ("YYYY-MM-DD") of the GPS database cycle loaded; see lib/ifr.ts. */
  navDatabaseFrom: string | null;
  /** Squawks at REVIEWED_GROUNDED — non-empty means the airplane is down. */
  groundingSquawks: ApiSquawkSummary[];
  /** Squawks at REVIEWED_IN_WORK — the airplane is in the shop. */
  inWorkSquawks: ApiSquawkSummary[];
  /** Everything not CLOSED. */
  openSquawkCount: number;
  /** Filed but not yet triaged — what the Safety Officer owes the club. */
  newSquawkCount: number;
  /** Reviewed and okay to fly — open, but cleared for dispatch. */
  okToFlySquawkCount: number;
  /**
   * What the airplane is due for — the club's maintenance sheet, still tracked.
   *
   * Carried on the AIRPLANE rather than fetched by the one page that draws it,
   * for the same reason the open squawks are: "is anything overdue" is a
   * dispatch question, and the answer has to be available anywhere the fleet
   * is — the Status header's airworthy badge reads it without a fetch of its
   * own. Only `active` items; a retired one keeps its history and drops off.
   * Every countdown is DERIVED from these four facts plus `lastTach`, in
   * lib/maintenance.ts — nothing here is a stored "days remaining".
   */
  maintenance: ApiMaintenanceItem[];
}

/** One signed VOR check. Whether it passed is derived (lib/ifr.ts). */
export interface ApiVorCheck {
  id: string;
  aircraftId: string;
  /** A calendar day, "YYYY-MM-DD". */
  checkedOn: string;
  kind: VorCheckKind;
  place: string;
  errorDeg: number;
  signedBy: ApiUserSummary;
  mine: boolean;
}

/** One row of the airplane's maintenance sheet. */
export interface ApiMaintenanceItem {
  id: string;
  aircraftId: string;
  label: string;
  category: MaintenanceCategory;
  /**
   * Required by regulation rather than by the club's own schedule. Decides
   * what OVERDUE means: a grounding, or a job that's late.
   */
  requiredByReg: boolean;
  /** The rule it comes from, as the club's sheet writes it: "14 CFR 91.413". */
  reference: string | null;
  intervalHours: number | null;
  intervalMonths: number | null;
  lastDoneTach: number | null;
  lastDoneOn: string | null;
  notes: string | null;
  active: boolean;
  updatedAt: string;
}

export interface ApiSquawkSummary {
  id: string;
  title: string;
  status: SquawkStatus;
}

export interface ApiReservation {
  id: string;
  aircraftId: string;
  aircraft: { id: string; tailNumber: string };
  /**
   * Who booked it. Null only for an event typed straight into the airplane's
   * Google Calendar by somebody with no account here — `title` names it then.
   */
  user: ApiUserSummary | null;
  startsAt: string;
  endsAt: string;
  /** A whole-day Google event: club midnight to club midnight. */
  allDay: boolean;
  purpose: Purpose;
  notes: string | null;
  /** The Google event's own title, when it isn't one the app generated. */
  title: string | null;
  /** Mirrors an event on the airplane's Google Calendar. */
  onGoogleCalendar: boolean;
  status: "CONFIRMED" | "CANCELED";
  /**
   * The CFI this lesson is booked with. Only ever set on a TRAINING booking —
   * changing the purpose to anything else clears it server-side.
   */
  instructor: ApiUserSummary | null;
  /** Whether a post-flight entry has been filed against this booking. */
  hasFlight: boolean;
  /** True when the signed-in member owns this booking. */
  mine: boolean;
}

export interface ApiPhoto {
  id: string;
  caption: string | null;
  contentType: string;
  sizeBytes: number;
  createdAt: string;
}

/**
 * One row of the flight log, as the LIST endpoints return it.
 *
 * Everything a list draws, and nothing more. The photos and squawks attached
 * to a flight are deliberately absent: they're only ever read when a member
 * opens the entry, and including them made `GET /api/flights?limit=300` carry
 * every photo record, every squawk, every squawk's photos and two user objects
 * per squawk — for pages (Plane Status, Preflight) that use the response to
 * draw a bar chart and read a tach reading. The counts below are what a list
 * row actually shows; the objects come from `GET /api/flights/[id]`.
 */
export interface ApiFlightSummary {
  id: string;
  aircraft: { id: string; tailNumber: string };
  pilot: ApiUserSummary;
  reservationId: string | null;
  flownOn: string;
  /**
   * When this entry stopped being a flight in progress and became a log line.
   * Null = the airplane is still out: a session opened by a preflight walk and
   * not yet closed out on the post-flight form. See lib/flightSession.ts.
   */
  filedAt: string | null;
  /** Wall-clock out and in, off the cards' own time fields. */
  startedAt: string | null;
  endedAt: string | null;
  /**
   * The pilot's write-up, as MARKDOWN (bold/italic/lists — see lib/markdown.ts).
   * One per entry, editable by its author for as long as the entry exists.
   * Render it with `renderMarkdown`, never as raw HTML.
   */
  logEntry: string | null;
  /**
   * Both tach readings are nullable now that an entry can exist before the
   * flight is over. `tachEnd` null = still out; `tachStart` null = closed out
   * by somebody who never walked a preflight card. Neither bills.
   */
  tachStart: number | null;
  tachEnd: number | null;
  hobbsStart: number | null;
  hobbsEnd: number | null;
  landings: number;
  /**
   * Where each landing was, in order (one entry per landing). Empty when the
   * pilot didn't say — every entry filed before the list existed, and any form
   * left blank. The landings-by-airport report reads it (lib/landingReport.ts).
   */
  landingAirports: string[];
  nightLandings: number;
  withInstructor: boolean;
  /** What kind of flight — the booking vocabulary, shown as a chip on the log. */
  purpose: Purpose | null;
  departure: string | null;
  arrival: string | null;
  route: string | null;
  fuelAddedGal: number | null;
  fuelCostCents: number | null;
  /**
   * Whose card the fuel went on. False = the club's, which records the fill-up
   * without raising a FUEL_CREDIT — see lib/finance.ts `fuelCredit`.
   */
  fuelPaidPersonally: boolean;
  landingFeeCents: number | null;
  oilAddedQts: number | null;
  /** The dipstick level (not what was added), from Quick Log. */
  oilQuarts: number | null;
  /** Engine hot when it was read; null without a reading. See lib/oilLevel.ts. */
  oilHot: boolean | null;
  tiedDown: boolean;
  cabinClean: boolean;
  /** The turn-off checkout — after landing / shutdown / parking — as { itemId: true }. */
  turnoffAnswers: Record<string, boolean>;
  /** Which version of the turn-off checkout those answers were given against. */
  turnoffCheckoutVersion: number | null;
  /** Readings recorded on the turn-off items (tach, flight timer). */
  turnoffValues: Values;
  notes: string | null;
  /** How many photos are attached — the list shows the count, not the images. */
  photoCount: number;
  /**
   * How many of this flight's squawks are still open. A count rather than the
   * rows because the list only asks a yes/no question of it ("does this entry
   * still have something wrong hanging off it?").
   */
  openSquawkCount: number;
  /**
   * The instructor's endorsement of this entry.
   *
   * `instructor` is who is expected to sign; `signedBy`/`signedAt` are who did
   * and when. Both names are kept because they can differ in the trail even
   * though only the named instructor may sign today.
   */
  instructor: ApiUserSummary | null;
  signedBy: ApiUserSummary | null;
  signedAt: string | null;
  /**
   * When the entry's CONTENT was last corrected; null = never since filing.
   * Read against `signedAt` to tell whether a signature still covers what's on
   * screen — see lib/flightSignature.ts.
   */
  editedAt: string | null;
  createdAt: string;
  mine: boolean;
}

/**
 * One flight with everything hanging off it — `GET /api/flights/[id]`, which is
 * what FlightDetailModal fetches when a member opens a log entry.
 *
 * An extension of the summary rather than a separate shape, so anything that
 * takes a log row (the hours maths, the signature rules) accepts either.
 */
/**
 * The member's flight still in progress — GET /api/flights/active, for the
 * app-wide "pick up where you left off" banner. `cards` are the checkouts
 * already signed off against it, which is how the banner knows what's next.
 */
export interface ApiActiveFlight {
  id: string;
  aircraft: { id: string; tailNumber: string };
  /** When the preflight opened it. */
  openedAt: string;
  cards: ("PREFLIGHT" | "RUNWAY")[];
}

export interface ApiFlight extends ApiFlightSummary {
  photos: ApiPhoto[];
  squawks: ApiSquawk[];
  /**
   * The flight's statement lines the viewer may see (lib/flightCharges.ts).
   * Only `GET /api/flights/[id]` fills it; absent elsewhere.
   */
  charges?: ApiFlightCharge[];
}

export interface ApiSquawk {
  id: string;
  aircraftId: string;
  title: string;
  description: string | null;
  status: SquawkStatus;
  reportedBy: ApiUserSummary;
  resolvedBy: ApiUserSummary | null;
  resolvedAt: string | null;
  resolution: string | null;
  /**
   * The Safety Officer's note — read by everyone, written only with
   * `squawk:manage`. Null when there isn't one.
   */
  note: { text: string; by: ApiUserSummary | null; at: string | null } | null;
  photos: ApiPhoto[];
  createdAt: string;
}

/** One run of one card — GET/POST /api/checkouts. */
export interface ApiCheckout {
  id: string;
  aircraft: { id: string; tailNumber: string };
  user: ApiUserSummary;
  /** Which card: PREFLIGHT or RUNWAY. The turn-off one rides on ApiFlight. */
  kind: CheckoutKind;
  /**
   * The flight session this walk belongs to, set when the card is signed off.
   * Null while the run is in progress, and on a card walked but never flown.
   */
  flightId: string | null;
  checkoutVersion: number;
  answers: Record<string, boolean>;
  /** Readings recorded on the items, keyed by field id. */
  values: Values;
  /** PREFLIGHT only — nothing is measured on the runway checkout. */
  fuelOnBoardGal: number | null;
  oilQuarts: number | null;
  /** Engine hot when the dipstick was read; null = not recorded. */
  oilHot: boolean | null;
  notes: string | null;
  completedAt: string | null;
  photos: ApiPhoto[];
  createdAt: string;
  /**
   * Last written. On an OPEN run this is when progress was last saved, which
   * is what the resume banner shows — `createdAt` would report when the walk
   * was begun, so a card put down and picked up twice would claim to be older
   * than the work in it.
   */
  updatedAt: string;
}

/**
 * GET /api/members — one row of the club roster.
 *
 * Contact details are shared club-wide on purpose (members swap bookings with
 * each other), but pilot paperwork — medical, flight review, total time — is
 * not: that stays on the member's own profile, behind /api/me.
 */
export interface ApiMember {
  id: string;
  name: string;
  email: string | null;
  phone: string | null;
  certificate: string | null;
  isAdmin: boolean;
  /** Club offices held. Public to the roster — this is who to call. */
  positions: Position[];
  /**
   * Whether they fly here, as opposed to only teaching here. False is the
   * instructor-only account: no bookings, no statement. Admin-editable from
   * this same roster.
   */
  clubMember: boolean;
  joinedAt: string;
  /** True when this row is the signed-in member. */
  me: boolean;
}

/** GET /api/me — the signed-in member's own profile. */
export interface ApiMe {
  id: string;
  name: string;
  email: string | null;
  phone: string | null;
  isAdmin: boolean;
  positions: Position[];
  /** Whether they fly here — see ApiMember. Drives the tabs an account gets. */
  clubMember: boolean;
  /**
   * What this member may do, resolved server-side (admins hold everything).
   * The client shows or hides officer tools on this rather than re-deriving
   * permissions from isAdmin + positions and getting it subtly wrong.
   */
  capabilities: Capability[];
  certificate: string | null;
  totalTimeHours: number | null;
  medicalExpiresOn: string | null;
  flightReviewOn: string | null;
  /** When they finished or skipped the guided tour; null = never shown. */
  tourSeenAt: string | null;
  /** Invited to their bookings' calendar events (lib/calendarInvites.ts). */
  calendarInvites: boolean;
  /** Where those invites go; null = `email`. */
  calendarInviteEmail: string | null;
  /** Whether this server can talk to Google at all — gates the picker button. */
  googleConfigured: boolean;
}

/** GET /api/calendar/mine — the member's own calendars, for the invite picker. */
export interface ApiMyCalendars {
  configured: boolean;
  needsConsent?: boolean;
  calendars?: { id: string; name: string; primary: boolean }[];
}

/**
 * One fill-up — GET/POST /api/servicing.
 *
 * Deliberately NOT a flight with zero hours: nothing was flown, so it must not
 * appear in the log, count toward anyone's currency, or bill an hourly rate.
 */
export interface ApiServicing {
  id: string;
  aircraft: { id: string; tailNumber: string };
  user: ApiUserSummary;
  servicedAt: string;
  fuelAddedGal: number | null;
  fuelCostCents: number | null;
  oilAddedQts: number | null;
  /** Member's own card (so the club owes them) rather than the club's. */
  paidPersonally: boolean;
  notes: string | null;
  createdAt: string;
  /** True when the signed-in member filed it. */
  mine: boolean;
  /** Its fuel receipts. */
  photos: ApiPhoto[];
}

/** One line on a member's statement. Negative cents = a credit to them. */
export interface ApiCharge {
  id: string;
  /**
   * Whose statement this line is on. NULL = the club's own line, on nobody's
   * statement — only ever returned to a club-wide reader.
   */
  member: ApiUserSummary | null;
  kind: ChargeKind;
  amountCents: number;
  description: string;
  period: string;
  incurredOn: string;
  flightId: string | null;
  recurringChargeId: string | null;
  voided: boolean;
  voidReason: string | null;
  /**
   * When this line was marked settled, and by whom. Null = still outstanding.
   * Distinct from `voided`: a voided line should never have stood, a paid one
   * stood and has been met.
   */
  paidAt: string | null;
  paidBy: ApiUserSummary | null;
  createdAt: string;
  /** True when the line belongs to the signed-in member. */
  mine: boolean;
  /**
   * Attachments — a receipt, a bill — stored exactly like a squawk's photos
   * and read back through /api/photos/[id]. Empty when there are none.
   */
  photos: ApiPhoto[];
  /**
   * A fuel credit's receipts, off the flight or fill-up that raised it. Read
   * only here: they belong to that entry, not to this line.
   */
  receipts: ApiPhoto[];
}

/** A standing monthly rule — the club's dues, or a private arrangement. */
export interface ApiRecurringCharge {
  id: string;
  label: string;
  amountCents: number;
  /** Null = billed to every member (or nobody, on a club rule). */
  member: ApiUserSummary | null;
  /** The club's own standing cost, booked at each month's end; never billed. */
  club: boolean;
  /** On a club rule: priced per tach hour on this airplane, not flat. */
  aircraft: { id: string; tailNumber: string } | null;
  startsOn: string;
  endsOn: string | null;
  active: boolean;
  createdAt: string;
}

/** One member's month: their lines and what they add up to. */
export interface ApiStatement {
  member: ApiUserSummary;
  period: string;
  charges: ApiCharge[];
  chargedCents: number;
  creditedCents: number;
  balanceCents: number;
  /** Of the balance, what has been marked settled. */
  paidCents: number;
  /** What's still owed — balance less what's been paid. */
  outstandingCents: number;
}

/**
 * One code off the club's sign-up lists — GET/POST /api/signup-codes.
 *
 * Admin-only in both directions. The code itself is returned in full: an admin
 * managing the list has to be able to read one out to the person joining, so
 * there is nothing to be gained by masking it behind a route only admins can
 * reach in the first place.
 */
export interface ApiSignupCode {
  id: string;
  code: string;
  kind: SignupCodeKind;
  label: string | null;
  active: boolean;
  /** How many accounts this code has created. Not a limit — see the schema. */
  uses: number;
  lastUsedAt: string | null;
  createdAt: string;
}

/** GET /api/finances — your own statement, or everyone's for an officer. */
export interface ApiFinances {
  period: string;
  /** True when these are all the club's statements rather than just yours. */
  clubWide: boolean;
  statements: ApiStatement[];
}

/** One month of the all-months ledger: its lines, newest first. */
export interface ApiLedgerMonth {
  period: string;
  charges: ApiCharge[];
}

/**
 * GET /api/finances/ledger — a page of months, newest first.
 *
 * `summary` rides on the FIRST page only (no `before`): it covers every month,
 * loaded or not, which is what lets the page show a true running balance while
 * holding only the months scrolled to so far.
 */
export interface ApiLedgerPage {
  /** True when these are all the club's lines rather than just yours. */
  clubWide: boolean;
  months: ApiLedgerMonth[];
  /** Pass back as `before` for the next (older) page; null = nothing older. */
  nextBefore: string | null;
  /** The ledger's span, newest and oldest month — the month picker's range. */
  newestPeriod: string;
  oldestPeriod: string;
  summary: {
    /** What each member still owes across every month (negative = owed to them). */
    members: { member: ApiUserSummary; outstandingCents: number }[];
    /**
     * The club's worth, across every month: member lines once PAID, plus every
     * standing club line (no member) straight away — money members paid in
     * and club money in, less credits paid back and club money out.
     */
    paidCents: number;
  } | null;
}

/** Club settings' view of the Google Calendar sync (GET /api/calendar). */
export interface ApiCalendarStatus {
  /** GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET are set on this deployment. */
  configured: boolean;
  connection: {
    accountEmail: string;
    connectedBy: string | null;
    connectedAt: string;
  } | null;
  /**
   * The viewer is the admin who connected the Google account, and so the one
   * who may see its calendar list and pick from it. Everyone else gets an
   * empty `calendars`.
   */
  canPick: boolean;
  /** Calendars the connected account can write to (connector only). */
  calendars: { id: string; name: string }[];
  calendarsError: string | null;
  aircraft: {
    id: string;
    tailNumber: string;
    calendar: {
      calendarId: string;
      calendarName: string | null;
      syncedAt: string | null;
      syncError: string | null;
    } | null;
  }[];
}

/** One member as the Finance Officer's "Send invoices" window sees them. */
export interface ApiInvoiceRecipient {
  member: ApiUserSummary;
  /** Where it would go; null when the account has no usable address. */
  address: string | null;
  /** What the invoice asks for (negative = the club owes them). */
  amountDueCents: number;
  lineCount: number;
  /** Why this member can't be sent one; null = sendable. */
  skipReason: string | null;
  /** When this scope's invoice last went to them, if it ever did. */
  lastSentAt: string | null;
}

export interface ApiInvoicePreview {
  scope: string;
  /** Whether this server can send email at all, and if not, why. */
  email: { configured: boolean; reason: string | null };
  recipients: ApiInvoiceRecipient[];
}

export interface ApiInvoiceSendResult {
  sent: { memberId: string; name: string; address: string }[];
  skipped: { memberId: string; name: string; reason: string }[];
  failed: { memberId: string; name: string; error: string }[];
}

/** A personal access key as the profile lists it — no part of the key itself. */
export interface ApiAccessKey {
  id: string;
  name: string;
  /** May also book, cancel the member's bookings and file their flights. */
  canWrite: boolean;
  /** May also read the whole club's flight log and pilots (admins only). */
  canReadClub: boolean;
  createdAt: string;
  lastUsedAt: string | null;
}

/** POST /api/access-keys: the new key, shown once. */
export interface ApiNewAccessKey extends ApiAccessKey {
  key: string;
}
