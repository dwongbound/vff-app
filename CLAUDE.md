# VFF app — quick map

Dense index so you can jump straight to files without searching. The README is
the human-facing setup guide; this file is the "where is it" lookup.

## Stack (verified against package.json)

Next **16** (App Router) · React **19** · TypeScript **6** · Tailwind **4**
(`@tailwindcss/postcss`) · NextAuth 4 (credentials + optional Google) · Prisma
**7** (`prisma-client` generator → `lib/generated/prisma`, imported via
`lib/prisma.ts`) · PostgreSQL · Vitest (unit) · Playwright (e2e) · Docker.

## Commands

- Dev (docker): `docker compose --profile dev up` → `http://localhost:3001` (3001 on the host — 3000 is usually another app's)
- Dev (host): `npm run dev` (loads `env/dev.env`)
- Unit: `npm run test:unit` · E2E: `npm run test:e2e` (needs `db-test` up).
  Three e2e projects, one per layout: `desktop` (1280), `ipad` (834 — the
  narrowest width that still gets the rail, so the tightest content column) and
  `iphone` (402 — bottom pill + the narrow page branches). `tour.spec.ts` runs
  in all three; everything else is scoped by `testMatch`/`testIgnore`.
  One project: `npx playwright test --project=ipad`.
  Faster locally: `npm run test:e2e:parallel` (or `scripts/e2e-parallel.sh 4`)
  runs N SHARDS at once, each its own compose project (`vff-e2e-N`) with its own
  Postgres and server — `workers` stays 1 because specs share a database
  and depend on order WITHIN a run, but separate shards share nothing. Logs in
  `test-results/shards/`, traces in `test-results/shard-N/`. The speed-up is
  capped by Docker Desktop's CPU allowance, not the Mac's: at Docker's default
  4 CPUs three shards (three builds at once) were SLOWER than
  one — give Docker ~2 CPUs per shard. CI splits the desktop leg into three
  shards on separate runners, where there's no such contention.
  CI runs only when something lands on dev, staging or main (Dylan, 2027-01-01);
  feature branches and PRs run NOTHING, so run the tests locally before merging
  to dev ("Run workflow" in the Actions tab runs the whole suite on any branch).
  It tests a given set of files ONCE (Dylan, 2026-12-31): the `plan` job
  (`scripts/test-plan.mjs` ✅tested) looks through past runs and compares FILES
  (the git tree), not commit ids, so staging and main skip what passed on dev. If
  dev's run hasn't finished, staging runs it again. On top of
  code that passed, a docs-only change runs nothing and a tests-only change runs
  the unit tests plus the specs that changed. Anything else runs everything. It
  finds a pass by the job name "All tests passed". A run in flight is never
  cancelled; of the pushes landing meanwhile only the newest waits. Migrations are
  not CI's: Vercel's build applies them on staging and main, tests or no tests.
  They are NOT all the same browser engine: desktop is Chromium, but the iPad
  and iPhone presets are Safari device profiles and run on **webkit**. CI runs
  the three as parallel matrix jobs, each installing only its own engine.
  The suite runs against a PRODUCTION BUILD (`scripts/e2e-server.sh`, Dylan
  2026-12-26), not `next dev`: far faster, and it tests
  the code members are served. `npm run e2e:server:dev` in another terminal gets
  hot reload back while you work on a spec (Playwright reuses the port). CI
  builds once (`build` job) and hands `.next` to every leg. `E2E_PORT`,
  `DATABASE_URL` and `NEXTAUTH_URL` together make a second isolated run;
  `E2E_FRESH_DB=1` skips the reset for a database made for the run; `TZ` must be
  `America/Los_Angeles` or "walked today" disagrees with the seed.
  `signIn` posts the credentials callback directly and marks the tour seen;
  `signInWithForm` (auth.spec) is the one that drives the login page.
- Everything in containers: `docker compose --profile test up --abort-on-container-exit`
- `npm run typecheck` · `db:push` · `db:seed` · `db:studio` ·
  `db:migrate -- --name <change>` (writes `prisma/migrations/`, which is what
  production applies — see the schema-change gotcha).
- Image: `docker build --build-arg COMMIT_SHA=$(git rev-parse HEAD) -t vff-app .`
  CI builds and pushes the same image to `ghcr.io/<owner>/vff-app` on green main.
- Env: templates in `env.example/`, real values in gitignored `env/{dev,test,prod}.env`.
- No Node on the host? Run any of these through
  `docker run --rm -e DATABASE_URL=… -v "$PWD":/app -w /app node:24 sh -c "…"`.

## Data model (`prisma/schema.prisma`)

- **User** — email doubles as username; `isAdmin` is club-wide (first account
  created gets it, see `app/api/signup`; after that admins promote each other
  from the Members tab). Pilot paperwork (`certificate`, `medicalExpiresOn`,
  `flightReviewOn`) is informational. `certificate` and `totalTimeHours` are
  shown for every pilot to a club-data key (`/api/agent/club`, admin-made);
  the medical and flight review dates go nowhere but the member's own profile. `clubMember` is the OTHER half of "what is this
  person to the club": it says they FLY here, as opposed to only teaching here.
  Independent of the INSTRUCTOR position on purpose — a club CFI who also rents
  the airplane is both, a visiting instructor is only the office — and it's
  what gates booking and the Finances tab (`reservation:book` /
  `finance:read-own` in `lib/positions.ts`). Admin-only, from the same Members
  tab; defaults true, which is what every pre-instructor account was.
  `calendarInvites` (default true) / `calendarInviteEmail` (null = `email`)
  are the member's own answers on /profile's Calendar invites card, mirroring
  TapWorship: off drops them from bookings' GUEST LISTS only; the address is
  the only choice of calendar (Google files an invite by the address it was
  sent to; a secondary calendar's id IS one). `lib/calendarInvites.ts`
  `inviteAddress` is the one reading, and `staleInviteAddresses` is what a
  PATCH drops, so a change lands on each booking the next time it's written
  (no re-sync of existing bookings). `googleListTokenEnc` is the member's OWN
  sealed `calendar.calendarlist.readonly` token for the picker — never events.
  It arrives two ways, both through `storeMemberListToken`: the picker's own
  consent trip, or Google SIGN-IN, which asks for the same scope
  (`GOOGLE_SIGN_IN_PARAMS`, no forced consent) so a Google member's picker
  works straight away.
  `removedAt`/`removedById` are Members › Remove, a SOFT delete (rows that
  point at the person — flights, statement lines — stay): a removed member
  can't sign in (`authorize`, Google `signIn`, `getSessionUser`), their keys
  stop (`getKeyUser`) and are revoked, and every forward-looking read filters
  `removedAt: null` — roster, pickers, split "everyone", new charges and
  recurring rules, invoices, the club-data pilots list, squawk mail. Dues bill
  THROUGH the month they were removed in (`membersBilledBy`'s `leftAt`). Their
  address can't sign up again (409 saying why); there is no restore in the UI.
- **Aircraft** — tail number, model, `hourlyRateCents`, `fuelCapacityGal`,
  `homeBase`, plus `lastTach`/`lastHobbs` advanced by each filed flight.
  Everything else is keyed by aircraft, so a second airplane is a row.
  Weight & balance splits in two: `wbProfile` names a profile in
  `lib/weightBalance.ts` (the TYPE's stations + CG envelope, code because the
  airframe's design doesn't change), while `emptyWeightLbs` /
  `emptyMomentLbIn` / `weighedOn` are THIS airframe's basis off its latest
  signed W&B revision — which changes with every radio swap, so it's columns.
  Either half missing ⇒ the tool declines rather than assuming an airplane.
- **Reservation** — `startsAt`/`endsAt`, `purpose`, `status`. Overlap enforced
  in the API via `lib/reservations.ts`; DELETE removes an app-only row (owner or
  admin; the UI calls it Delete). A row with a `googleEventId` MIRRORS an event
  on the airplane's Google Calendar, which is the source of truth for it (see
  `lib/googleCalendarSync.ts` and the gotcha): DELETE on one CANCELS — renames
  the event "CANCELLED - <title>" and keeps the row as `CANCELED`, which every
  read filters out. Mirrored rows bring three things app bookings never had:
  `userId` NULL (the event's creator has no account here), `allDay` (a
  date-only event, club midnight to club midnight) and `title` (the event's own
  words; null when the app generated it).
  `instructorId` is the CFI a lesson is booked with — only ever set when
  `purpose` is TRAINING, and the API NULLS IT OUT for every other purpose
  rather than leaving a stale name on a booking that changed.
  `TRAINING_SOLO` ("Training (Solo)", appended to the enum) is a student's
  solo: training, but nobody beside you, so it takes no instructor.
- **Flight** — tach/Hobbs in-out, landings, route, fuel/oil, `landingFeeCents`,
  `tiedDown`, `cabinClean`. `fuelPaidPersonally` is the club sheet's "Fuel
  Purchase Personal Card" column, the same one `Servicing` carries and for the
  same reason: fuel on the CLUB's card is the club buying its own fuel and owes
  nobody anything, so only a personal card raises a FUEL_CREDIT. Defaults TRUE,
  which is both the safe direction and what every row predating the column
  meant — recording a cost WAS how you claimed it back. `reservationId` is `@unique` (one filed flight per booking).
  `turnoffAnswers` + `turnoffCheckoutVersion` hold the TURN-OFF checkout
  (`TURNOFF_CHECKOUT`), and `tiedDown`/`cabinClean` are DERIVED from it in the
  API (`derivePutAway`) whenever it's been answered — they mean "confirmed",
  not "a toggle nobody moved".
  A Flight row IS THE FLIGHT SESSION, and that's the biggest thing to know
  about this model. It no longer begins life at the post-flight form: signing
  off the PREFLIGHT card opens one, carrying the meters and the clock that walk
  read off the panel, the RUNWAY card joins the same row, and the post-flight
  form FINISHES it. `filedAt` is the whole difference — null means the airplane
  is out. `startedAt`/`endedAt` are the wall-clock out and in, off the cards'
  own time fields. Both TACH columns are nullable, and each null says something
  specific: no `tachEnd` = still out; no `tachStart` = closed out by somebody
  who never walked a preflight card, which is a row with a gap and is a better
  record than no row. Nothing bills until both are known (`flightCharge`
  returns null on an unmeasurable span), so an open session is free until it's
  closed. `logEntry` is the pilot's own write-up, MARKDOWN, one per entry,
  editable by its AUTHOR ALONE for as long as the entry exists — see
  `lib/markdown.ts` and the author-vs-admin gotcha.
- **Oil LEVEL vs oil ADDED** — `oilAddedQts` is what was poured in;
  `oilQuarts` + `oilHot` (on **Checkout** and **Flight**, Dylan 2026-12-26) is
  what the dipstick read and whether the engine was hot. Optional, COLD by
  default, null `oilHot` = no reading or one from before the question. The
  preflight card's oil item (a `choice` field, which never ticks its item) and
  Quick Log record it, the log's edit form corrects it, and Plane Status and the
  preflight hint show whichever reading is newer (`latestOilReading` in
  `lib/oilLevel.ts`, ✅tested).
- **Servicing** — fuel or oil put IN, with no flight attached. The post-flight
  form still records what went in after a flight (on `Flight`); this is the
  before-you-fly / nobody-flew-today case, which previously had nowhere to go,
  so it went unrecorded. `paidPersonally` is the club sheet's "Fuel Purchase
  Personal Card" column, and it's the only thing that decides whether a
  FUEL_CREDIT is written (`servicingCredit` → `syncServicingCharges`). Never
  touches the tach: no flight happened.
- **MaintenanceItem** — what the airplane is DUE for: the annual, the 50-hour
  oil change, the pitot-static and transponder checks, the ELT. Transcribed
  from the club's own spreadsheet, whose ten columns are arithmetic on FOUR
  stored facts — `intervalHours`/`intervalMonths` (either may be null; the
  tighter one wins) and `lastDoneTach`/`lastDoneOn`. Everything else (hours
  remaining, days remaining, tach due, date due, which item is next) is derived
  in `lib/maintenance.ts`, because a stored countdown is wrong by one the
  morning after it's written. `requiredByReg` is the sheet's own column and is
  the whole difference between "overdue" and "grounded": only a legally
  required item stops dispatch.
- **VorCheck** — one signed VOR check (14 CFR 91.171: day, how, place, error in
  degrees; `userId` is the signature). ANY member may log one. One over its limit
  is kept but never restarts the 30 days. No edit: delete (signer or admin) and
  sign again. `checkedOn` is `@db.Date`, "YYYY-MM-DD" on the wire, so no time zone
  can move it. `Aircraft.navDatabaseFrom` is the other half of IFR status: the
  first day of the GPS database cycle loaded; its name and expiry are derived.
- **AuditOk** — one audit finding an admin marked OK: `aircraftId` + `key`
  (unique). The key carries the figures it was OK'd at, so correcting the entry
  brings the finding back; Undo OK deletes the row.
- **Squawk** — ONE status enum, the club's own sheet vocabulary:
  `NEW | REVIEWED_OK_TO_FLY | REVIEWED_IN_WORK | REVIEWED_GROUNDED | CLOSED`.
  There is deliberately no separate `severity`: "reviewed, aircraft grounded"
  is triage state and dispatch impact at once, and holding it as two columns
  gave the club two sources of truth for "can it fly". Members FILE squawks
  from the checkouts (always lands at `NEW`, status is not readable off the
  POST body); everything else — status, wording, closing — needs
  `squawk:manage`. `REVIEWED_GROUNDED` ⇒ app-wide red banner (Navbar) + the
  Status tab's "do not fly" card; `REVIEWED_IN_WORK` ⇒ an amber "in
  maintenance" card that is explicitly NOT a grounding.
  `officerNote` (+ `officerNoteById`/`officerNoteAt`) is the Safety Officer's
  note: ONE per squawk, read by every member on the Squawks tab, written only
  through `PATCH /api/squawks/[id]` `{ note }` (squawk:manage; empty removes
  it). Kept apart from `description`, which is what the reporter SAW.
  PHOTOS: every squawk card has a 44px camera button in its control row
  beside the status/pencil, and its thumbnails under that only when there
  are any (`useSquawkPhotos` in `components/SquawkPhotos.tsx`, Dylan
  2026-12-16: no row-wide "+ Photo" box), gallery or camera (no
  `capture`), shrunk on the device, sent straight to `/api/photos`; ANY
  member may add one to ANY squawk (the route's owner check skips squawks).
  Tapping ANY photo (squawk, flight, finance attachment) opens
  `components/PhotoViewer.tsx`: full screen, "x" top right (and Escape),
  swipe sideways / arrow keys between that context's photos, rules in
  `lib/photoViewer.ts` (Dylan, 2026-12-16). Nothing opens a new tab.
  Every photo from /api/photos draws through `components/LoadingImage.tsx`:
  a circular spinner in its box while loading, then a 300ms fade in (the
  viewer does the same full screen).
- **Checkout** — one run of ONE of the airplane's cards. `kind` is
  `PREFLIGHT | RUNWAY` (the third, TURNOFF, lives on Flight — it belongs to
  that flight, not to a standalone row). `flightId` is the SESSION this run
  belongs to, set the moment the card is signed off (null while it's a draft,
  and null forever on a card walked but never flown). `SetNull`, not Cascade:
  deleting a mis-filed log entry must not take the record of the walkaround
  with it — the walk happened. `answers` JSON `{ itemId: true }`
  against `lib/checkouts.ts` + `checkoutVersion` (per-kind: PREFLIGHT is at 8,
  continuing the old checklist's v3; RUNWAY at 4; TURNOFF at 5);
  `completedAt` = signed off. Photos and squawks point at `checkoutId`.
- **Flight** `landingAirports` (String[], default empty) — where each landing
  was, one entry per landing. Empty = not said (every row before 2026-11-22
  except Quick Log entries, which the migration backfilled from their route).
  When the API is given it, `landings` is its length, so the currency rules and
  the landings report read one answer; the edit modal sends it only when the
  box changed, so saving an old entry never writes a guess.
- **Flight** also carries `nightLandings` (full-stop, for currency) and
  `withInstructor` (selects the third column of the operating rules) and
  `purpose`, the flight's TYPE in the booking vocabulary (`ReservationPurpose`,
  nullable — an entry nobody typed stays blank rather than "Local"). Copied off
  the booking when filed against one, else the open session's, else TRAINING
  when a CFI is named; every flight form sets it with `FlightTypeSelect` and the
  log row shows it as a short `FlightTypeChip` (components/FlightType.tsx). On a
  phone the row's status badges (signature, Needs tach end…) drop into the
  wrapping subline beside the chip — one DOM copy via `useMediaQuery` — so the
  name and route aren't squeezed; from `sm` up they stay on the right;
  **User** carries self-declared `totalTimeHours`.
- **Flight**'s instructor endorsement — `instructorId` (who is to sign),
  `signedById`/`signedAt` (who did, and when), `editedAt` (when the entry's
  CONTENT last changed). Copied off the booking when a flight is filed against
  a TRAINING reservation, settable by hand for a lesson never booked in the
  app. `editedAt` exists rather than reusing `updatedAt` because signing is
  itself a write — see the gotcha.
- **SignupCode** — the club's front door. `code` (stored normalised),
  `kind` (`MEMBER | INSTRUCTOR`), `active`, `uses`/`lastUsedAt`. Reusable;
  retired by clearing `active`, and DELETE is refused once it has let anyone in
  so the record of how they joined survives.
- **Photo** — storage `key` + metadata; `flightId` / `squawkId` / `checkoutId` /
  `chargeId` / `servicingId`. `receipt` marks a FUEL RECEIPT (Dylan,
  2026-12-26): every form that takes fuel has an optional Receipt button
  (`FuelReceipt` in FlightFields). It belongs to the flight or fill-up, never
  the FUEL_CREDIT line, which is deleted and rewritten on every correction;
  Finances reads it across as `ApiCharge.receipts` (`CHARGE_INCLUDE`). Sent
  through the outbox: `flightJob`'s `receipts`, or `receiptJob` for an entry
  that already exists.
- **GoogleConnection** (singleton, `id` "club") — the ONE Google account the
  club's calendars are written through: its email and a refresh token SEALED
  with `lib/secretBox.ts` under NEXTAUTH_SECRET. **AircraftCalendar** — which
  calendar is an airplane's schedule, plus Google's `syncToken` cursor,
  `syncedAt` and the last `syncError`. No row = app-only booking, exactly as
  before the feature.
- `clientRequestId` (unique, nullable) on **Flight**, **Checkout** (sign-offs
  only), **Squawk** and **Photo** — the outbox's idempotency key, so a
  submission retried after its reply was lost returns the row it already wrote
  instead of a duplicate. See `lib/idempotency.ts`.
- **Position** (enum on `User.positions`) — club offices. Powers live in
  `lib/positions.ts`, never inline in a route. `INSTRUCTOR` (CFI) is in here
  too: not an elected office, but handed out by an admin from the same roster
  screen and carrying a capability (`flight:sign`).
- **RecurringCharge** — the RULE for a standing monthly charge (dues). Editing
  it never restates months already billed. `amountCents` may be NEGATIVE, and
  that is the whole payback feature: a negative rule is the club paying a
  member every month (the $50 for running the website) rather than billing
  them. Same rule shape either way — an amount, a member or everyone, a start
  and an optional end — and the SIGN is what picks the line's kind
  (`recurringKind`). The API takes a positive amount plus a `payback` flag
  rather than a signed number, because a minus sign in a money box is the sort
  of thing that gets lost, and losing it bills somebody instead of paying them;
  a club-wide payback is refused outright.
  A CLUB rule (`club`, Dylan 2026-12-08) is the club's own standing cost —
  the aircraft lease, or with `aircraftId` the engine reserve priced per TACH
  HOUR on that airplane. It bills nobody (`membersBilledBy` returns []): ON
  each month's LAST DAY (Dylan, 2026-12-08), `ensureClubRuleLines`
  (lib/ledger.ts) books ONE memberless CLUB_RECURRING line for it, dated that day
  (`clubRuleLine`: the flat amount, or that month's filed tach hours × the
  rate), made idempotent by `Charge.clubRuleKey` ("<ruleId>:<period>"). Never
  per flight. A per-tach line for this month or last follows the hours filed
  (the last day's own flying lands after it books); older months don't restate.
- **Charge** — one statement line, positive = owed, negative = credit.
  `memberId` is NULLABLE: a line with no member is the CLUB's own money (a
  deposit, a grant, an insurance bill it paid) — positive = money in,
  negative = money out. With nobody to chase it has NO paid/unpaid state: it
  counts toward the club balance the moment it exists, unless voided, and is
  never outstanding (`isClubLine` / `balanceContribution` / `owedContribution`
  in lib/finance.ts; the UI shows it no Paid button). It may still carry a
  `paidAt` set from the pencil's "Paid on" box (Dylan, 2026-12-09: every line
  has one) — a record of when the club paid out, which changes no total. Only ever ONE_OFF, only
  ever filed with an explicit `club: true` (a missing memberId is still "pick
  a member"), and only visible in the club-wide views.
  `deletedAt`/`deletedById` TOMBSTONE a deleted DERIVED line (dues, flight,
  fuel credit, landing fee, payback): its source would only write it back, so
  the row stays — holding its place in the unique indexes — and every read
  skips it. Hand-entered lines (`isHandEntered`) are removed outright. Kinds:
  `DUES | FLIGHT | FUEL_CREDIT | ONE_OFF | LANDING_FEE | PAYBACK |
  REIMBURSEMENT | CLUB_RECURRING` (the last four appended, the safe kind of
  enum change).
  REIMBURSEMENT is money owed to a member for something they bought for the
  club, often filed by the member themselves — its own kind so an officer can
  tell a self-filed claim from a line they wrote. PAYBACK is deliberately not negative
  DUES: a statement showing the club paying somebody $50 under "Dues" would be
  wrong on the line a member reads AND in the dues half of every total that
  groups by kind.
  `paidAt`/`paidById` is SETTLED and is deliberately not `voided`: a voided
  line should never have stood, a paid one stood and has been met, so paying
  leaves the month's totals alone and only moves `outstandingCents`. `period`
  is stored ("YYYY-MM") rather than derived, so correcting a date can't silently
  move money between settled months. Two unique indexes make the derived kinds
  idempotent — `(memberId, recurringChargeId, period)` and `(flightId, kind)` —
  and rely on Postgres treating NULLs as distinct, which leaves hand-entered
  lines free to repeat.
- **Running balances (Dylan, 2026-12-09).** There is NO "paid" state on a
  member line any more. A member's balance is the SUM of every standing line;
  money changing hands is its own Charge of kind `PAYMENT` (negative = the
  member paid the club, positive = the club paid them out), filed by an
  officer through `POST /api/finances/charges { payment: true, memberId,
  amountDollars, paidOut? }` (AddMoneyModal's "A payment changed hands"). The club
  balance is club lines minus member payments (`clubBalanceCents`). Month
  headers read what that month's member charges come to ("$X owed") plus any
  payments. `/api/finances/charges/paid` and PATCH `{ paid }` are gone;
  `paidAt` survives only as a CLUB line's "Paid on" record. Old paid marks on
  member lines were NOT converted (Dylan, 2026-12-09): they're ignored, so
  those lines count as owed until an officer records the payments by hand. Invoices:
  month = its BIG figure is what that month's own lines come to (charges −
  owed − payments, Dylan 2026-12-11), with "Total balance $X / as of <send
  date>" quieter under it; how-to-pay follows the total; "all" = account
  statement of every line. Every figure on the PDF is from the MEMBER's side
  (Dylan, 2026-12-11): the box says "Credit", "+$X" green when the club owes
  them, "−$X" red when they owe; no STATUS column; the note says "Please
  Zelle @vardafreeflyers. Balances automatically roll over to the next month."
- **Charge attachments.** `Photo.chargeId` (cascade): a receipt or bill on a
  finance line, uploaded through `POST /api/photos` with `subject: "charge"`
  after the line exists (`lib/chargeUploads.ts`), stored under `charges/`.
  Who may attach / see: `lib/chargeAttachments.ts` (the line's member, its
  filer, the Finance Officer; club-wide readers may also see). Rows show a 📎
  link per attachment; the pencil adds/removes them; when storage isn't
  configured `PhotoUploader` shows the "no image support" line instead.
- **AccessKey** — a member's personal access key for their own assistant
  (Jarvis): `name`, `keyHash` (SHA-256, unique — the key is 256 random bits,
  so no slow hash), `canWrite` (may also book, change and cancel its member's
  bookings and file and correct their flights; set at creation only, default false),
  `canReadClub` (admins only, set at creation: may also read who flew each airplane last
  and every pilot's ratings plus 90-day landings, Hobbs and tach hours at `/api/agent/club`; `getKeyUser` ANDs it with the member's CURRENT `isAdmin`), `lastUsedAt`
  (written at most every 5 min), `revokedAt` (revoke stamps rather than
  deletes). NO part of the key is stored or shown
  again after creation, not even a prefix (Dylan, 2026-11-10).
- **InvoiceSend** — one invoice emailed to one member (`scope` = "YYYY-MM"
  or "all", `amountCents`, `sentTo`, `sentBy`). A record only, never money:
  it's what lets the Send invoices window say "Sent Oct 3" beside a name so a
  month doesn't go out twice.

## Pages (`app/*/page.tsx`)

`login` · `quick-log` · `status` (+ `status/squawks`, `status/maintenance`) · `preflight` · `runway` ·
`postflight` · `servicing` (Tools › Add Fuel) · `tools/my-plane` ·
`tools/weight-balance` (nav order under Tools: My plane, W&B, Add Fuel) ·
`log` · `reservations` · `members` ·
`finances` (every month in one scroll, sticky month headers carrying "Mark
all paid" for officers, older months lazy-loaded off an IntersectionObserver
on `#app-scroll`; views Me / Club (one list per month across members, a "+" on each month's
header; Club (by person) was removed 2026-12-07 as "the same thing"); an Everything/Outstanding switch beside the view
switch filters both (Everything by default); the club summary's member
chips narrow the club views to one member, server-side, with a loader while
it lands. Paid turns a row green and Void strikes it through, both on the
spot; only Delete confirms. Lines are a TABLE from `sm` up and a
stacked LIST below it — one or the other via `useIsWide`, never both in the
DOM. Money is added through ONE "+" ("Add transaction") — the floating
`components/common/AddFab.tsx`, bottom-RIGHT on every device (Dylan,
2026-12-07; Reservations' "New reservation" and the log's "Add flight" are the
same button, as is Squawks' "Add a squawk" (Dylan, 2026-12-11), and none of these pages has a header add button any more) →
`components/finances/AddMoneyModal.tsx`, which opens on a LIST, "What happened?"
(Dylan, 2026-12-26), and each row leads to a short form with Back: a member gets
"I paid for club stuff" (their own claim) / "Charge members" (charge or split with
anyone, lands at once — `finance:charge`, Dylan 2026-11-22); an officer gets
"Someone paid for club stuff" / "Charge members" / "A payment changed hands" /
"Club money in or out" / "Monthly charges and rate" (its own window,
`RecurringModal`). Mine's headline is RED when you owe, GREEN when owed.
The page file holds state and layout only; what it draws is in
`components/finances/`: `BalanceSummary`, `ChargeLines` (table/list/month
headers), `ChargeModals` (edit, delete, set balance), `RecurringModal`) ·
`profile` (AUTOSAVES — no Save button: `lib/autosave.ts` queues edits into one
PATCH a moment after typing stops, one request in flight at a time, and the
`AutosaveStatus` line says "Saved" only once nothing is pending; the form is
seeded from `me` ONCE, since re-seeding from each save's reply would overwrite
what's being typed. A blank name, non-number total time or half-typed invite
address is held back client-side, not sent) ·
`profile` (ends with `AccessKeysCard`, outside the form: keys are made and revoked on the spot) ·
`settings` (org settings, admin-only, reached from the avatar menu — the fleet,
its Google Calendar link, Airports and their landing fees, then the sign-up
code lists).
`audit` (admins only, Dylan 2026-12-31): did anybody fly without logging it,
and do fuel and oil look right. Three cards (Tach strip, Fuel and Oil bars) over
Month / 3 months / All, each with its findings; tapping one opens
`FindingModal` (its entries, any booking inside the gap nobody logged, Add
flight, Mark OK). Pieces in `components/audit/`. Its tab is YELLOW with a
shield at rest and when current (`NavLeaf.adminOnly`), under the menu in the
rail and last in the pill, and stays hidden until `me` says you're an admin.
An instructor-only account gets Plane Status, the checkouts, Tools and the
flight log, a READ-ONLY reservations calendar (no New, no per-day "+", every
booking opens the read-only view the modal already had for somebody else's),
and no Finances at all.
`quick-log` is the TOP tab and the only one carrying a permanent tint (see the
nav gotcha). It files a flight in four numbers — tach and Hobbs at both ends,
where you landed, optional fuel — and is the fast alternative to walking the
three cards. It is NOT a checkout: nothing is ticked, so nothing there can
be mistaken for a walkaround, and the club's record of an inspection is still
the preflight card or nothing. It keeps the
checkout pages' smarts that make it four numbers instead of eight — it finds
your open session and CLOSES THAT OUT rather than inserting (so it deliberately
does not send `standalone`, unlike `FlightEntryModal`), prefills the start
meters from your open session (your preflight walk) ▸ the last FILED flight ▸
today's preflight (Dylan, 2026-12-21; `pickStartReading` in lib/flightSession.ts) and
names WHOSE reading each is and when, and validates through the same
`validateMeters`. Landings are entered as a list of AIRPORTS rather than a
count (`lib/landingAirports.ts`). Tach start, tach end and "Oil added" are
REQUIRED (Dylan, 2026-12-09): oil added opens at 0 and takes
quarters (0.25, 0.5); File is never greyed out, the box that needs something
turns red, and nothing is filed (the API still takes an incomplete entry with `acknowledgeIncomplete`,
but Quick Log no longer sends it). The Fuel section stays optional. It AUTOSAVES on the device
(`lib/quickLogDraft.ts`, per member AND per airplane, swept with the other
drafts) — only what the member brought counts as a draft, never the prefilled
start boxes — and the draft goes on File or Discard. `deviceStore()`
(components/deviceStore.ts) is the one localStorage accessor all three draft
hooks share.
`tools/` is a nav GROUP — planning arithmetic isn't only W&B, and promoting a
leaf to a group later moves a link people have learned. `tools/my-plane` is the
airplane's own manual as data: V-speeds, arcs, stall matrix, climb rates,
runway distances, engine limits, every figure with an (i) and a page number.
STATIC FACTS ONLY — no tach, no Hobbs, nothing that moves with the flying, because a spec sheet with one
stale number on it is a page you can't trust at a glance. Speeds LEAD with the
manual's own MPH (the published figure, checkable against the page number),
with KNOTS — what N8318B's instrument reads — under each one; see
`lib/pohReference.ts` for why the conversion rounds the way it does.
Weight & Balance stores nothing: a W&B is true of one load on one day, so the
page is pure calculator over the aircraft's stored basis.
Plane Status › Overview also carries the MAINTENANCE sheet (`MaintenancePanel`),
below the day-to-day panels: anything that stops a flight is already a banner at
the top, so what's left there is reference.
`status/layout.tsx` owns the tail-number header and the dispatch banners —
ONE LINE each, a (!) + headline + link, never a list: an inspection run out
(red, → Maintenance; `grounding()` over the sheet, which is also what the
Airworthy badge reads), then the squawks' line (`squawkBanner` in
lib/squawks.ts: red for a grounding and nothing else; otherwise ONE amber line
joining in work · unreviewed · reviewed-okay-to-fly — `newSquawkCount` /
`okToFlySquawkCount` on the aircraft — → Squawks). A banner is NOT drawn on the tab it
links to. The Navbar also carries the member's own unfinished-flight line —
`ActiveFlightBanner`, see Components. Both are true of the AIRPLANE rather than of a view, so every child
tab gets them. The squawk cards and maintenance rows lay out by the CARD's
width (`@container` / `@xl:` container queries), not the screen's: the
control (status picker, Mark done) goes under the text until the card is
wide, which on an iPad — narrower column, because of the rail — it isn't.
A squawk's description is simply shown from `md` up; on a phone it's clamped
to two lines and the card's HEADER (title + chevron) is the button that opens
it (`useMediaQuery`). The officer's note is a 44px pencil beside the status
picker, not a text link — two small links on one line read as one word. Sub-tabs rather than rail entries: the rail lists places you go
during a flying day, and Navbar's `isActive` uses `startsWith`, so
`/status/squawks` keeps the Status entry lit for free. `preflight` and `runway` are the two before-the-
flight checkouts — separate pages with separate sign-offs, because they're
walked at different times and an interrupted member must never re-tick the
airplane. Both AUTOSAVE (no Save button — see `lib/checkoutDraft.ts`), so their
one remaining submit means exactly one thing: this walk is done and I'm putting
my name to it. The button says **Complete** and is NEVER disabled by the state
of the card: a member who genuinely can't answer an item — a check this airframe
doesn't allow, a fault already squawked — must still be able to file the walk
they DID do, so an incomplete card is confirmed in a modal
(`CompleteCheckoutButton`) rather than met with a button that won't press and no
explanation. Completing one card opens the NEXT: preflight → `/runway` →
`/postflight`, because the walk ends at the cabin door, the runway card starts
in the seat, and the flight ends at the form. The runway
page carries no "preflight done today" banner: the card's own `start.preflight`
row is the app's answer to that and can't be scrolled past.
`postflight` is usually FINISHING something rather than starting one: signing
off the preflight card OPENS the flight's log entry (see the Flight model), and
this form closes it out. It loads the member's open session as it opens, says
so in a line above the card, and prefills the start meters the same way Quick
Log does: the open session's own columns first (YOUR preflight walk — Dylan,
2026-12-21: "it should use the preflight if I'm continuing off of it"), then
where the last FILED flight left the airplane (the higher of `lastTach` and
the newest filed flight's end, `lastFiledReading`), then today's preflight. A
restored device draft saved BEFORE the open session started is from an older
flight and is dropped (`draftPredatesSession` in lib/postflightDraft.ts) —
one once filed his Dec 21 flight as Dec 16 with Dec 16's start. There are NO meter boxes on this form (Dylan, 2026-12-07: "that
information can already be found in Shutdown"): the turn-off card's
`shutdown.tach` item IS the end readings, the chosen start is shown as a hint
under its Tach box ("Start 1592.31 · from the last filed flight · 1.2 hr"), and
a wrong start is corrected from the log entry. Only the tach END is required to
file (a flight with no start at all is filed from Quick Log). The turn-off
checkout is the TOP of `postflight`, rendered by the same `CheckoutList` the
other two use — no wrapper card, no heading of its own — and the form's own
groups (The flight, Servicing, Squawks) carry on the SAME
numbered accordion beneath it through `CollapsibleSection`. One piece of state
owns the whole run (`CheckoutList`'s `openSectionId`/`onOpenSection`), so "one
section open at a time" is true of the PAGE rather than true twice over. That page AUTOSAVES too (device
only — see `lib/postflightDraft.ts`), and its draft bar rides in the sticky
strip's `status` slot exactly as the checkout pages' does.
`layout.tsx` = pre-hydration theme script + Vercel Analytics + `AppShell`
(the analytics tag is gated on `VERCEL_GIT_COMMIT_REF` being main or staging —
the same gate `scripts/vercel-build.sh` uses, because the insights script is
served by Vercel's edge and 404s in the Docker image, `next dev` and e2e);
`AppShell` = top bar +
nav rail + content column + swipe pager, and is a CLIENT component only because
the column reserves the rail's width (`md:pl-60`) and `/login` — which has no
rail — must not. `providers.tsx` = session/loading/aircraft/me. There is NO
`app/loading.tsx`: a route-level splash is a second `LoadingScreen` stacked on
the provider's overlay, and the swap restarts the animation. `LoadingProvider`
owns the only splash in the app.
`/` redirects to `/reservations` (next.config.js).

## API (`app/api/**/route.ts`)

- Auth: `auth/[...nextauth]`, `signup`, `me` (GET/PATCH). Signup needs one of
  the club's codes; the code's LIST decides the account (member vs CFI), so an
  applicant never picks. The ONE exception is the very first account at a fresh
  install — nobody could have issued a code yet — and that one becomes admin.
  Google sign-in (when `GOOGLE_CLIENT_*` are set — the same pair the calendar
  sync uses) is a way into an EXISTING account only: an email with no row here
  is bounced to `/login?error=GoogleNoAccount`. It used to find-or-create,
  which skipped the code entirely.
- `signup-codes` (GET/POST, admin) · `signup-codes/[id]` (PATCH to retire /
  relabel, DELETE only while `uses` is 0). The code STRING is deliberately not
  editable: somebody is holding a slip of paper with it on.
- `checkouts` (GET `?kind=PREFLIGHT|RUNWAY`, POST; `complete:true` with items
  still unticked is ALLOWED, but only with `acknowledgeIncomplete:true` — the
  member's own call, made in a modal that names what's missing, and without the
  flag it's still a 400 so a stale client can't file a half-walked card by
  accident. The answers column records exactly which items were left, so
  "completed" never means more than it should). An
  unrecognised `kind` is a 400, never a silent "show me everything".
  COMPLETING A CARD WRITES TO THE FLIGHT LOG — `attachCheckoutToSession` runs on
  both the POST and the PATCH that can sign one off, and the response carries
  the session's `flightId`. A draft doesn't: half a walkaround is not a flight
  anyone has committed to, and opening a log row on the first tick would fill
  the log with sessions for members who changed their minds at the fuel truck.
  Two housekeeping rules ride on this route, and they exist because the pages
  AUTOSAVE: an open run is now created a couple of seconds after the first tick
  rather than by someone pressing a button, so unclaimed ones would pile up
  forever. POSTing a PARTIAL run retires any the caller already had open on
  that card (`supersedeOpenRuns`), which is the "at most one open run per
  member per airplane per card" invariant `resolveResume` leans on; and
  `?mine=1&open=1` — the resume query — sweeps the caller's runs left idle
  past `ABANDONED_DRAFT_DAYS` (`sweepAbandonedRuns`). Both live in
  `lib/checkoutCleanup.ts`. Sweeping inside a read is the same deliberate
  pattern as finances materialising dues: the read happens exactly when the
  answer matters, so the club needs no cron. `?open=1` also orders by
  `updatedAt`, not `createdAt` — with `limit=1` you want the run you last
  touched, not the one you started first.
- `members` (GET roster, any member; removed members left out) · `members/[id]` (PATCH `isAdmin`,
  `positions` and/or `clubMember`, admin; 409 if it would leave the club with
  no admin, and 409 on un-membering an admin. DELETE = remove from the club,
  admin, soft — `removalError` refuses yourself, an admin (demote first) and a
  second removal. There is no matching "last
  Finance Officer" rule — admins can already do the job).
- `aircraft` (GET all + open squawks, POST admin) · `aircraft/[id]` (PATCH,
  admin — includes renaming the tail number and the W&B basis; an unknown
  `wbProfile` is a 400, since a stored typo reads later as "this airplane has
  no W&B data" and looks like a bug in the tool. ONE exception: `hourlyRateCents`
  is also writable with `finance:manage`, since the rate is the club's price
  rather than a fact about the airframe. An officer sending any other field
  gets a 403 instead of a silent partial write).
- `finances` (needs `finance:read-own`, so an instructor-only account gets a
  403 rather than an empty month. GET one month's statements — your own, or
  everyone's with `&all=1` and `finance:read-all`. Reading a month is what materialises its
  dues, idempotently, which is why the club needs no cron).
- `finances/ledger` (same auth and privacy rule as `finances`) — what the
  page actually reads: every month NEWEST FIRST, `months` at a time (default
  3), `?before=YYYY-MM` for the next older page, `nextBefore: null` when the
  books start. The FIRST page (no `before`) also materialises every standing
  rule's months since the earliest rule started (`ensureRecurringChargesFor`,
  one createMany) — a running balance over months nobody opened would
  otherwise be missing their dues — and returns the `summary`: each member's
  outstanding across ALL months (member lines only; club-wide, every club
  member is listed even at $0.00, Dylan 2026-12-07) and `paidCents`, the
  club's WORTH: paid member lines plus every standing club line
  (`balanceContribution`). There is NO running balance column — the headline
  is the balance. "Club balance" is `paidCents`, with what members still owe
  or are owed bracketed beside it ("missing $X" / "owes $X"); an unpaid member
  line changes the bracket, never the balance. `&member=<id>` (club-wide
  readers) narrows the MONTHS to one member — the summary's chips — while the
  summary itself stays club-wide. The page folds a line's Paid/Void/Delete
  (and a month's Mark all paid) into that summary as a DIFFERENCE
  (`owedContribution` / `balanceContribution`) rather than refetching.
- `finances/charges` (POST). Three shapes: `reimbursement: true` (positive
  dollars, stored negative as kind REIMBURSEMENT — a member may file one for
  THEMSELVES with `finance:claim-own`, anyone else's needs `finance:manage`);
  `club: true` (the "Club funds" form — the club's own money, officer only,
  which changes the club's balance on the spot); or `memberId` (a one-off
  against a member: any member may CHARGE with `finance:charge`, positive only;
  a negative credit needs `finance:manage`). Sending a member and `club` together is a 400.
  PAST MONTHS are the Finance Officer's and admins' alone (Dylan,
  2026-12-16): a line dated before this month needs `finance:manage`
  (`pastMonthError` in lib/finance.ts, also on `split`); the form's date box
  stops at the 1st for everyone else. Editing/voiding/deleting already needs
  `finance:manage`.
  `finances/charges/split` (POST, `finance:charge` — any flying member) — one amount over many
  members, `mode: "split"` (a TOTAL, shared to the cent by `splitCents`, odd
  cents to the first BY NAME, each line saying "share of $X") or `"each"`;
  no `memberIds` = every `clubMember`. One transaction.
  `finances/charges/paid` (POST `{ ids }`, `finance:manage`) — the month
  header's "Mark all paid"; skips voided and already-paid lines and returns
  every named line as it now stands. · `finances/charges/[id]`
  (PATCH to void/restore, `{ paid }` to tick a line off as settled, or the
  row's pencil — Edit — amending `amountDollars`/`description`/`incurredOn`
  (moves `period`; a dues/payback line stays in its month)/`paidOn`, rules in
  `lib/chargeEdit.ts`;
  DELETE on ANY line — hand-entered ones removed, derived ones tombstoned.
  On the page, Paid/Unpay/Void/Restore and a month's Mark all paid happen ON
  THE SPOT, drawn first and put back if the server refuses; Delete is the only
  action behind a `ConfirmModal`).
- `finances/balance` (POST `{ balanceDollars }`, `finance:manage`) — the club
  balance's "Change" (Dylan, 2026-12-07): the officer types what the bank
  holds and the route writes ONE club line for the difference
  (`balanceAdjustment` in lib/finance.ts, from `clubBalanceCents` in
  lib/ledger.ts — the same sum the ledger's summary reads), described "Club
  balance set to $X (was $Y)". The balance stays a sum of the books, so later
  lines move from the new figure, and voiding that line undoes the reset.
- `finances/invoices` (GET `?scope=YYYY-MM|all` = the preview, POST
  `{ scope, memberIds? }` = send; both `finance:manage`, both built by
  `prepareInvoices` in `lib/invoiceRun.ts` so the window shows exactly what
  goes out). Materialises the month's dues first, sends EVERY club member one —
  a $0.00 statement says "Nothing due" (Dylan, 2026-12-07) — skipping only a
  member with no address (and says so), sends one Resend batch, records an
  `InvoiceSend` per email that went. 503 with the reason when `emailStatus()`
  says email isn't set up. The button lives on the club summary card
  (`BalanceSummary`'s `onSendInvoices`), and the window confirms before it
  sends.
- `finances/recurring` (GET/POST) · `finances/recurring/[id]` (PATCH, DELETE —
  refuses once it has billed anyone; deactivate instead). Both take a POSITIVE
  `amountDollars` plus a `payback` boolean and combine them server-side; PATCH
  KEEPS the existing direction unless the body names it, so editing a payback's
  amount can't turn a monthly credit into a monthly bill.
- `reservations` (GET window, POST — needs `reservation:book`, and resolves the
  TRAINING instructor) · `reservations/[id]` (PATCH, DELETE=cancel). The
  instructor is re-resolved on every PATCH against the purpose the booking will
  HAVE, not the one it had. For a Google-linked airplane GET syncs first
  (throttled), and POST/PATCH force a sync before the conflict check and write
  to Google BEFORE the row — a Google refusal is a 502 and nothing changed.
- `calendar/mine` (GET, any member) — the member's OWN calendars for the
  /profile invite picker: `{calendars}` or `{needsConsent}`; `?connect=1` is
  the consent trip, asking `calendar.calendarlist.readonly` alone. It returns
  through the club's `calendar/callback` (one registered redirect URI), told
  apart by the state's `me.` prefix (`MEMBER_STATE_PREFIX`), and lands on
  `/profile?calendarPicker=connected|denied|error`.
- `access-keys` (GET the caller's live keys, POST `{ name }` → the key ONCE,
  at most `MAX_ACCESS_KEYS`) · `access-keys/[id]` (DELETE = revoke your own).
  Session only: a key can't make keys. `canReadClub: true` is a 403 unless the
  caller is an admin.
- `agent/club` (GET) — a club-data key only (else 403): who flew each
  airplane last (`clubLastFlown`: pilot + day of its latest FILED flight, one
  line per airplane), every pilot
  (`clubPilot` in lib/agentView.ts: certificate, then landings, Hobbs hours
  and tach hours over the last 90 days of FILED flights, a flight with no
  landing count counting as 1; deliberately NOT the profile's self-declared
  total, Dylan 2026-11-14) and the schedule
  (lib/agentClub.ts). Deliberately narrow — it is what the club officer asked
  for, so no flight-by-flight log or emails. MCP twins: `get_last_flown`, `get_pilots`,
  listed only for such a key. `openapi` (GET, public) serves lib/openapi.json,
  rendered by `public/api-docs.html` (Swagger UI); `tests/unit/openapi.test.ts`
  holds the spec to the code's field names.
- `agent` (GET) and `mcp` (POST) take `Authorization: Bearer vff_…`
  (`getKeyUser` in lib/accessKeyAuth.ts) and NOTHING ELSE: a browser session
  gets 401 there. A `canWrite` key is ALSO taken by exactly five routes —
  `POST /api/reservations`, `PATCH`/`DELETE /api/reservations/[id]`,
  `POST /api/flights`, `PATCH /api/flights/[id]` — through `getActingUser` (session first, else a write key), which hands the
  route the member stripped of `isAdmin` and positions, so a key on an admin's
  account still edits and cancels only its own bookings and flights. The MCP
  writers (`book_airplane`, `update_booking`, `cancel_booking`, `file_flight`,
  `update_flight`, listed only for a write key) call those route handlers in-process with the same key header, so every
  rule is the route's; `lib/agentWrites.ts` only parses arguments (club-time
  strings via `clubInstant`, never the server's zone) and matches tail number /
  CFI name. Both read
  `agentSnapshot` (lib/agentSnapshot.ts): fleet + squawks + maintenance, the
  next 30 days of bookings, the KEY HOLDER's own log/currency and own unpaid
  lines. Read-only by construction — no Google sync, no dues materialised, so
  money is what's already on the books. `mcp` is a stateless Streamable HTTP
  MCP server written by hand (lib/mcp.ts, tools in lib/agentTools.ts); GET is
  405 because it never streams.
- `calendar` (GET status + the connected account's writable calendars, DELETE
  disconnect — both admin). The calendar LIST, and PUT-ing a calendar from it,
  belong to the admin who CONNECTED the account alone (`canPick`): it's their
  own Google account, so other admins see only the one linked calendar's name. · `calendar/connect` → Google consent →
  `calendar/callback` (a `state` cookie between them) ·
  `calendar/aircraft/[id]` (PUT `{ calendarId | null }` link/unlink, which runs
  a FULL sync; POST = Sync now).
- `flights` (GET `?instructing=1` for the lessons you're the CFI on,
  `?mine=1&open=1` for "have I got the airplane out"; POST FILES A SESSION —
  the one the caller's preflight walk opened, which the route finds for itself
  rather than trusting the client's `flightId`, because the walk may have been
  done on the clubhouse iPad and the form filled in on a phone. With nothing
  open it inserts, which is the post-flight-without-preflight entry. Requires
  `tachEnd` and not `tachStart`. An admin may add `pilotId` to a `standalone`
  entry: the audit's Add flight files (and bills) it to whoever flew. Also advances the aircraft's meters; both
  routes read `turnoffAnswers` and re-derive the put-away flags) ·
  `flights/active` (GET — the caller's newest OPEN (unfiled) flight on any
  airplane, of ANY age, with the cards signed against it; feeds
  `ActiveFlightBanner`) ·
  `flights/[id]` (GET also returns `charges`: the flight's own statement lines
  — tach time, landing fee, fuel credit — filtered by `visibleFlightCharges`
  in lib/flightCharges.ts to what the viewer could read in Finances, drawn as
  the detail modal's Charges list; Finances links each such line back with
  `/log?open=<flightId>`, Dylan 2026-12-07. PATCH stamps `editedAt` — except on a write-up-only edit, see
  the gotcha; reads every meter and time through `in body` so they can be
  CLEARED as well as set; `{ filed: true }` closes out an open session from the
  log) · `flights/[id]/sign` (POST/DELETE — the instructor's endorsement, its
  own route so a signature can never be confused with an edit).
- `maintenance` (POST) · `maintenance/[id]` (PATCH/DELETE) — all three need
  `maintenance:manage`. There is deliberately NO GET: the sheet rides on
  `GET /api/aircraft` beside the open squawks (`AIRCRAFT_INCLUDE` in
  `lib/aircraft.ts`), so every page already holds it and there is one answer to
  "is anything overdue". The common write is PATCH `{ lastDoneTach, lastDoneOn }`
  — the shop handed it back, restart both clocks.
- `squawks` (GET `?status=open|closed|all|<STATUS>`, POST — POST ignores any
  status in the body, and EMAILS the Safety Officer(s) about every NEW row
  inside `after()`; a replayed request returns before it, so a retry never
  mails twice) · `squawks/[id]` (PATCH; the WHOLE route needs
  `squawk:manage`, wording included, because the description is what the next
  pilot reads to decide whether to fly).
- `audit` (GET `?aircraftId=`, all three ranges at once; POST / DELETE
  `{ aircraftId, keys }` = mark OK / undo). All need `club:audit`, which only
  admins hold: no office lists it.
- `vor-checks` (GET `?aircraftId=`, newest first; POST = sign one) ·
  `vor-checks/[id]` (DELETE, signer or admin) · `aircraft/[id]/database` (PUT
  `{ from }`, a real 28-day cycle's first day, at most one ahead). Any member:
  its own route because the rest of `aircraft/[id]` is admin-only.
- `servicing` (GET window, POST — one fill-up, no flight; refuses a row that
  records nothing at all, since "something happened but not what" is worse
  than no row).
- `photos` (POST multipart) · `photos/[id]` (GET streams bytes, DELETE). Both
  503 with the reason when `storageStatus()` says photos aren't configured,
  rather than 500ing out of `getStorage()`'s throw — nothing is broken, the
  feature is off.

## lib (pure logic, unit-tested where noted)

- `reservations.ts` — `overlaps` (half-open, so back-to-back bookings are
  legal), `findConflict`, `validateReservation`, `upcoming`/`past`. ✅tested
- `hours.ts` — tach/Hobbs math, `validateMeters` (catches the mis-read meter),
  totals, cost, formatting. ✅tested
- `checkoutDraft.ts` — a half-walked card, kept on the device it's being walked
  on. The checkouts AUTOSAVE: there is no Save button any more, because a button
  you have to remember to press while holding a dipstick is one that doesn't get
  pressed, and closing the tab used to throw the walk away. Two stores answer
  two questions — localStorage answers "is my work safe right now" without a
  network, the `Checkout` row answers "can I finish this on the iPad". The
  device is therefore allowed to be AHEAD of the server, and `resolveResume` is
  the rule that reconciles them: NEWEST WINS, a tie goes to the device (the
  sync had just landed, so they agree anyway, and it keeps the rule off
  phone-vs-server clock skew), and the server's row id is adopted either way so
  one walk can't fork into two rows. `parseDraft` DISCARDS rather than repairs —
  wrong card version above all, since item ids survive a rewording by design,
  which is exactly why the version is the thing that has to match. Plus
  `pruneDrafts` (bounded storage, by age only, so a shared clubhouse iPad never
  eats a walk somebody else has in progress), `draftHasProgress` (which ignores
  items the APP answers, or merely opening the runway page would autosave a
  draft for a member who has done nothing) and `savedAgo`. Nothing here touches
  `window`: every entry point takes its store, which is what makes it testable
  under vitest's node environment. ✅tested
- `postflightDraft.ts` — the same promise for the POST-FLIGHT form, which is
  filled in standing at the tail and used to lose everything if you walked away.
  ONE store rather than two, and that's the whole difference: a post-flight
  entry has no server row to sync to, because the turn-off answers belong to a
  `Flight` that doesn't exist until the form is filed — so the bar says "on this
  device" and means it. Keeps the form's fields as the STRINGS the inputs hold
  (a half-typed "150" on its way to 1506.1 is a state you're entitled to walk
  away from) plus the turn-off ticks and which meter boxes were hand-edited.
  Does NOT keep files: photos are `File` handles that don't survive a reload, so
  a squawk's TEXT is kept and `hadPhotos` records that pictures were attached,
  which is what lets the bar say "attach those again" instead of leaving the
  member to assume. Swept by the same `pruneDrafts` at the same age — the key
  prefixes live together in `checkoutDraft.ts` for exactly that reason. ✅tested
- `checkoutCleanup.ts` — the db half of the above. See the `checkouts` API
  bullet: `supersedeOpenRuns` + `sweepAbandonedRuns`, sharing
  `ABANDONED_DRAFT_DAYS` with the device's own sweep so the two stores can't
  disagree about which walks are dead.
- `checkouts.ts` — the three checkouts, transcribed item-for-item off
  N8318B's two laminated cards, every item with a `why` for the (i) popover.
  `PREFLIGHT_CHECKOUT` = I'M SAFE + homework + consumables + cockpit + the walk
  (left wing → nose → right wing → fuselage/empennage) + the club's closing
  360 (`walkaround` — ONE item, `walkaround.lap`: step back and do a slow lap,
  for the whole-airplane problems you can't see with your nose against a
  bracket. It had four lines once; the club cut the other three, because a lap
  with a list is just another list)
  + standard briefing;
  `RUNWAY_CHECKOUT` = passengers → before start → pre-lube → start → runup →
  pre-takeoff, which is exactly three lines — lights, transponder, mixture full
  rich; trim and flaps end the runup (the 5 Ps came off in v4);
  `TURNOFF_CHECKOUT` = after landing / shutdown / outside
  parking, answered on the post-flight form. Every helper takes a
  `CheckoutKind`: `parseAnswers`, `countChecked`, `isComplete`, `missingItems`,
  `totalItems`; plus `derivePutAway`. A SECTION may be `optional` (the
  cold-start pre-lube) and so may an ITEM (the card's IFR-only VOR/GPS line):
  stored when ticked, never counted toward sign-off. Items the club adds to the
  cards are flagged `club: true` and render a "club" chip. Three are whole
  SECTIONS (I'M SAFE, the closing walkaround, and the turn-off card's outside
  parking — tie-downs, chocks, cover, and one row for the pitot/air-vent/
  engine-inlet plugs; the control lock and cabin rows came off in TURNOFF v5,
  so `derivePutAway` now always reports `cabinClean: true` and nothing nags
  about the cabin) and seven are single lines inside a card's own section (the
  open-squawks review, the tach/Hobbs reading, the tail controls moving freely,
  the starter crank at the end of the cold-start pre-lube, the CO detector ON
  before the start and OFF after the master, and the shutdown's dead-mag check,
  "Magnetos — check OFF", which replaced the card's idle line); a test asserts
  nothing else creeps in. Two of the airplane's own lines are deliberately NOT transcriptions any
  more: both brake items dropped "pads", because N8318B wears wheel fairings and
  a card asking for a check nobody can make is a line that gets ticked anyway. Two
  more rules about FIELDS: a `defaultNow` time field fills with the club's
  current clock when its SECTION is opened, not when the page loads
  (`stampOpenedSection`, run by `CheckoutList`; only an empty box; Dylan,
  2026-12-21 — Shutdown's "Stopped" used to read the page-load time). A
  default, never a stamp, and it does NOT tick its item, and the fuel dip is
  recorded per WING, with `deriveFuelOil` summing the two into the
  `fuelOnBoardGal` column. ✅tested
- `pohReference.ts` — N8318B's own manual as data: the ASI arcs, takeoff/climb,
  approach/landing, the stall matrix, the climb-rate table, runway distances,
  engine markings and weights, every figure carrying a `why` and a PAGE NUMBER
  so any of it can be checked in a minute. Two rules run through it. (1) THE
  UNIT: the manual is MPH, the airplane's instrument is knots, so every airspeed
  is stored as the manual's MPH and CONVERTED (`knots`, `knotsRange`,
  `displaySpeed`) rather than hand-typed — and the rounding is a safety
  property, not formatting: a ceiling rounds DOWN, a floor (stall, approach)
  rounds UP, a range narrows inward, a target with no dangerous side rounds to
  nearest. (2) NOTHING IS INVENTED: the three figures a 1958 manual doesn't
  print — Va, best glide, any descent rate — are `FROM_ELSEWHERE`, carrying
  figures found ONLINE for related airframes (the 170B's published Va, the
  1974–75 172's, the FAA's best-glide guidance), each labelled "found online"
  on the page with what the manual gives instead and why it can't just be
  adopted. Keyed on the same profile id as `weightBalance.ts`, and null for an
  unknown one for the same reason. ✅tested
- `landingAirports.ts` — the "Landed at" line (Quick Log, and `LandedAtInput`
  on the post-flight form and both flight modals): a line of identifiers →
  `{ codes, landings, arrival, route }`. The codes are stored too, as
  `Flight.landingAirports` (one per landing; `landingAirportsFromBody` is the
  API's reader, list or line, 400 naming a bad token), and when given they ARE
  the count and the default arrival. Repeats are counted every time (six
  circuits is KTOA six times), any sane separator is accepted, and an empty box
  is a gap rather than a zero-landing claim. ✅tested
  The box shows a fixed "KTOA →" in front (`Input`'s `prefix`, `START_AIRPORT`,
  Dylan 2026-12-07): every flight starts at KTOA, so the line is LANDINGS ONLY
  and "KTOA, KTOA, KTOA" is three circuits; `route` is written out from that
  departure. Only an OLD typed route drops its leading KTOA as the departure
  (`withoutDeparture`, read by `landingsOf`; "KTOA -> KTOA" there is one).
  REQUIRED on the three filing forms (Quick Log, post-flight, Add flight —
  Dylan, 2026-12-07): `requiredLandingAirportsError` refuses an empty line,
  a "+ KTOA" button adds one more landing at home (`addLanding`), the hint reads `LANDED_AT_HINT`, and the field carries a red "*" (`required`
  on `Input`/`DateTimeField`, aria-hidden so labels still match exactly). The
  edit modal leaves it optional for old entries; the API doesn't enforce it.
- `landingReport.ts` — the club's landings by airport, month by month, for
  claiming landing fees back (Dylan, 2026-11-22). `landingsOf` counts only
  what a pilot LOGGED (Dylan, 2026-12-07: no "assumed"): the Landed-at list,
  else the old typed route read as one ("the same thing as landed at"); a
  flight with neither adds nothing. The forms have NO Route box any more: the
  Landed at line fills `route` (`landedAtRoute` in LandedAtInput). Fees go to the last field
  landed at ("Not recorded" when none). Served club-wide by
  `GET /api/reports/landings?months=N` (any member; default 12, max 120; filed
  flights only), drawn by `LandingsByAirport`, a pop-up opened from the log's
  Club-view "Landings / month" tile (the one tile that's a button, with a
  chevron after its label; a bar per airport, month picker, Export in the
  footer; fetched on first open) and exported by `landingReportSheet` in
  `exports.ts`. ✅tested
- `oilReport.ts` — quarts of oil put into ONE airplane, month by month
  (Dylan, 2026-12-09: "the same as" the Landings tile): filed flights'
  `oilAddedQts` plus Add Fuel fill-ups, every month in the window kept (0 when
  none), newest first. Served by `GET /api/reports/oil?aircraftId=…&months=N`
  (any member; default 24), read by the log page with its flights: the Club
  view's fourth tile, "Oil / month" (the Club tiles are 2×2 on a phone), opens
  `OilByMonth`, a month picker over the quarts and each entry. ✅tested
- `inflightReference.ts` — the card's takeoff/climb/cruise/descent phases and
  the KTOA (Zamperini Field, the club's home) frequency block, as read-only data. Deliberately NOT checkout items:
  nothing ticked in the air, nothing blocking a sign-off. The climb's Vx / Vy /
  cruise-climb come from `pohReference.ts` by id (`manualSpeed`, "60 MPH · 52
  kt") rather than being retyped; the descent is the club's five lines (ATIS,
  altimeter, GUMPS, primer, belts).
  Rendered at the foot of the RUNWAY page (it's the next thing you read).
- `weightBalance.ts` — the loading stations and CG envelope as data, plus the
  sum. Arms are RECOVERED from the POH's own worked example (p.38) rather than
  guessed: oil −20, front seats 36, fuel 48, rear seats 70, baggage 95, each
  dividing out to a round station, which is the check that they were read
  right. `computeWeightBalance` (lines + totals + CG + what's wrong with it),
  `stationHeadroom` ("how much more fits here", against gross / either CG
  limit / the station's placard — the question people ask after "am I legal"),
  `withStationEmptied` for the landing check (tanks at 48 in are aft of the
  loaded CG, so every flight drifts FORWARD as it burns), `envelopePolygon`.
  The envelope is the POH's (p.37) with exact corners from FAA type certificate
  3A12: forward 36.4 in up to 1733 lb, then a line straight in MOMENT (not
  inches) to 40.8 in at 2200 lb; aft 46.4 in throughout. So a heavy front row
  with full tanks can be nose-heavy well under gross. Oil defaults to 0 because a modern basic empty weight already includes
  it and re-entering it double-counts 15 lb at the nose. ✅tested
- `maintenance.ts` — the club's maintenance sheet as arithmetic. `dueAtTach`,
  `dueOn` (calendar months to the END of the month, reusing `calendarMonthsFrom`
  — 8 Jul + 12 months is 31 Jul, not 8 Jul), `hoursRemaining`, `daysRemaining`,
  `maintenanceDue` (state + which clock is binding + whether it grounds),
  `byUrgency`/`nextDue`/`grounding`. Two rules run through it: the TIGHTER
  interval wins, and the two clocks are compared in units of "about to be due"
  (`urgency` = remaining ÷ the DUE_SOON threshold) — raw hours against raw days
  would rank an annual with 300 days left above an oil change with 3 hours left.
  Hours are a spent budget (0 left ⇒ overdue); a calendar month is good THROUGH
  its last day (0 days left ⇒ due today, still legal). ✅tested
- `ifr.ts` — IFR status: `vorStatus` (30 days from the newest check that PASSED;
  ±4°, airborne ±6°), `databaseStatus`, `cyclesAround`/`cycleFrom` (28-day cycles
  off one anchor date), `ifrSummary` (the preflight card's `consumables.ifr`
  line, which the app TICKS while both are green and leaves blank otherwise —
  Dylan, 2026-12-29). Amber at a week left or run out, NEVER a grounding: the
  airplane still flies VFR. `OFFERED_VOR_KINDS` leaves out "Dual VOR" because
  N8318B has one receiver as far as the club knows (Dylan, 2026-12-29); add it
  there if that's wrong. ✅tested
- `audit.ts` — `auditReports`: flights walked in TACH order (a gap is a start
  past the highest end so far; red from 0.1 hr), fill-ups against the club's
  median price, the same fuel typed on the flight and in Add Fuel (counted
  once; not flagged when an officer already took back one of the two credits,
  `creditGone`), gallons worked out from cost where nobody typed them (never
  flagged), tach hours per quart of oil, blanks. What counts as usual is the constants at the top.
  Dates are the club's, whatever the machine's zone. ✅tested
- `operatingRules.ts` — VFF-OR-A as data: `pilotTier`, `ruleFor`,
  `landingCurrency`, `hoursInLastYear`, the mnemonics. ✅tested
- `members.ts` — `MEMBER_SELECT` (roster columns; deliberately no paperwork),
  `adminChangeError`, whose one rule is "never demote the last admin", and
  `removalError` (who Members › Remove refuses). ✅tested
- `signupCodes.ts` — the front door as rules: `normalizeCode` (upper, space-free
  — a code gets read down a phone), `signupCodeError`, `accountFromCodeKind`
  (the ONE place a code's list maps to what the account is),
  `signupCodeRequired` (the fresh-install exception) and `redemptionError`,
  which gives an unknown and a retired code the SAME message so a stranger who
  guesses a real one isn't told they guessed right. ✅tested
- `flightSession.ts` — one flight, from the preflight walk to the shutdown, as
  rules. `sessionState`/`isOpenSession` (keyed on `filedAt` ALONE — an entry
  filed with a blank tach end is a record with a gap, not a flight still in the
  air), `SESSION_WINDOW_HOURS` (24 — a card walked three weeks ago and never
  flown must not be joined by today's flight; the window is applied in
  `findOpenSession`'s query rather than filtered after it),
  `startFromPreflight` / `startFromRunway` / `endFromTurnoff` (what each card
  contributes to the log entry, off the field ids named in
  `START_FIELDS`/`RUNWAY_FIELDS`/`END_FIELDS` — a test asserts all six still
  exist on their card, because renaming one would silently open sessions with
  no meters), `resolveTimes` (an overnight leg's end rolls forward a day, ONCE,
  so a mistyped time stays visibly wrong), `sortFlightLog` (the log page's
  order — day, then TACH within a day, open sessions as the latest; newest
  first by default, the button beside Club/Mine flips it), and the two
  permission rules:
  `canEditFlight` (yours, or an admin's correction — the log page asks this
  rather than spelling it out) and `canEditLogEntry` (the AUTHOR alone — see
  the gotcha). ✅tested
- `flightSessions.ts` — the db half. `findOpenSession`, `attachCheckoutToSession`
  (the whole "a checkout writes to the flight log" rule, called from both routes
  that can complete a run) and `advanceMeters`. The invariant it holds: A MEMBER
  HAS AT MOST ONE OPEN SESSION PER AIRPLANE — the same shape as the checkout
  cleanup's "at most one open run per card", and for the same reason.
  Joining fills GAPS rather than overwriting, the start time included: the
  preflight's clock is the flight's OUT time, and the runway card's timer only
  fills it when the walk left none (Dylan, 2026-12-02 — a runway card signed
  after landing opens its timer at "now" and used to make Out → In read
  11:33 → 11:33).
- `markdown.ts` — the flight log's write-up, as text the club owns. A small
  subset (bold, italic, bullet and numbered lists), hand-written for the same
  reason `xlsx.ts` and `ics.ts` are — a markdown dependency brings a parser
  that accepts raw HTML by default, which is the exact thing this exists to
  avoid. The safety rule is one line and load-bearing: EVERYTHING IS ESCAPED
  FIRST and the only tags that can appear are the ones written literally in the
  file, which is what makes `RichTextView`'s `dangerouslySetInnerHTML` the one
  safe use of it in the app. Plus `markdownToText` (for the spreadsheet export),
  `normalizeLogEntry` and `MAX_LOG_ENTRY_CHARS`. ✅tested
- `flightSignature.ts` — what an instructor's endorsement means:
  `signatureState` (`NOT_APPLICABLE | AWAITING | SIGNED | SIGNED_THEN_EDITED`),
  `isAwaitingSignatureFrom`, `signatureError`/`unsignError`. Accepts a flight
  in either spelling (`instructorId` on a row, `instructor` on the wire) so one
  rule set serves the route and the pages. The narrow rule is the point: the
  instructor NAMED on the entry signs it and nobody else — not another CFI, not
  an admin. That is the single deliberate exception to "admins can do
  anything", because a signature anyone could apply isn't a signature. ✅tested
- `instructors.ts` — the db half of the above: `resolveInstructor` /
  `resolveBookingInstructor`, which refuse a member who isn't a CFI rather than
  silently dropping the name. In `lib/` because three routes need it and a
  `route.ts` may only export Next's own handlers.
- `squawks.ts` — the status vocabulary and, more importantly, what each value
  MEANS: `isOpen` (everything but CLOSED — note `REVIEWED_OK_TO_FLY` is
  reviewed, not fixed, so it stays on the list), `isGrounding`,
  `isInMaintenance`, `isAwaitingReview`, plus `SQUAWK_TRIAGE_ORDER`. That last
  one exists because Postgres sorts an enum in DECLARATION order, which would
  bury the grounded squawks at the bottom of every list. Nothing outside this
  file may switch on a status string. ✅tested
- `squawkAlert.ts` — who a new squawk is mailed to (`squawkAlertRecipients`:
  every SAFETY_OFFICER; the admins while the office is empty; never the
  reporter) and what it says (`squawkAlertEmail`, member text escaped).
  `squawkAlertSend.ts` is the db half, and NEVER throws — the squawk landed
  whatever the mail service says, and a failure goes to the server log. Mail
  itself is `email.ts` (Resend by fetch, `EMAIL_DRIVER=log` in dev/e2e).
  ✅tested
- `positions.ts` — club offices and what each may do. The ONLY place an office
  maps to a capability; routes ask `can(user, "finance:manage")`, never "is
  this person the Finance Officer". **Admins hold every capability implicitly**,
  so the club is never blocked by one member being away. FINANCE_OFFICER holds
  `finance:read-all` + `finance:manage`; PRESIDENT holds `finance:read-all`
  alone (sees the Club view, edits nothing — Dylan, 2026-12-08); SAFETY_OFFICER holds
  `squawk:manage` AND `maintenance:manage` — the club has no separate
  maintenance office; MAINTENANCE_OFFICER was folded in by migration
  `20261011000000_fold_maintenance_into_safety`, which moved its holders to
  Safety Officer (`maintenance:manage` is the write
  side of the due list — reading it is open to every member, because "the annual
  is out next week" is not privileged); INSTRUCTOR holds `flight:sign`. MEMBERSHIP (rather than any
  office) carries `reservation:book` + `finance:read-own` +
  `finance:claim-own` (file a reimbursement for yourself) + `finance:charge`
  (charge or split with other members), which is what an
  instructor-only account lacks — `Principal.clubMember` is optional and absent
  means TRUE, so every caller predating instructor accounts still behaves.
  `isInstructor()` is the one place a position is tested DIRECTLY, and the
  exception proves the rule: "who are the club's CFIs" is a roster question, and
  `can(user, "flight:sign")` would put every admin in the instructor picker.
  Adding a power is: name the capability, list it under an office, check it with
  `can()`. ✅tested
- `finance.ts` — the books as arithmetic: periods ("YYYY-MM", local month),
  `totals` (credits are stored NEGATIVE so a balance is one addition; `paidCents`
  and `outstandingCents` come off the same lines, so a settled month still
  reports what it cost),
  `flightCharge`/`fuelCredit`, `ruleAppliesTo`/`membersBilledBy`,
  money parsing/formatting. ✅tested
- `fuel.ts` — fuel money as THREE boxes, any two of which give the third:
  gallons × price per gallon = total. Every fuel form draws them through
  `components/FuelFields.tsx` (Quick Log, post-flight, Add Fuel, both flight
  modals); all three are optional, so a member who lost the receipt can give
  just a total, or nothing. Labelled "Gallons", "Per gallon", "Fuel total", always
  one row. The two most recently TYPED boxes are the inputs (`editFuel`) and the
  third is "worked out for you"; typing into the worked-
  out one drops the PRICE first, because it's the one figure nothing stores.
  Only gallons and the TOTAL reach the server (`fuelPayload` →
  `fuelAddedGal` + `fuelCostDollars`); there is no price column — it's always
  total ÷ gallons, which is how the log shows "22.1 gal × $6.99 = **$154.48**"
  (`fuelSummary` / `FuelSummary`). Drafts keep all three strings. ✅tested
- `landingFees.ts` — what a field charges to land. The fee TABLE is the
  **Airport** model (`code` id, `landingFeeCents` nullable; the migration and
  the seed both start it at KTOA $6), edited by admins in Club settings ›
  Airports (`AirportsPanel`) through `GET/POST /api/airports` (GET any member)
  and `PATCH/DELETE /api/airports/[code]`. The forms read it with
  `useLandingFees()` (components/useLandingFees.ts) and pass the map to
  `landingFeeFor(airport, table)` / `landingFeeInputFor(airport, table)`;
  `feeTableFrom`, `airportCodeError`, `feeFromBody` are the rest. Only a DEFAULT — what the club bills is
  `Flight.landingFeeCents`, the figure the pilot left in the box, because rates
  change and fees get waived. Per LANDING (Dylan, 2026-12-07: two landings at
  KTOA is $12): `landingFeesFor(codes, table)` adds each listed landing's fee;
  Quick Log has no fee box and sends that figure itself. ✅tested
- `ledger.ts` — the db half. `syncFlightCharges` rebuilds a flight's two derived
  lines on every file/correct (skipping any an officer has voided);
  `ensureRecurringCharges` materialises a month's dues AND paybacks, idempotent
  via the unique index, never for a future month — the kind of each line comes
  from `recurringKind`, i.e. from the sign of the rule. It READS which lines
  exist and writes only the missing ones (nearly always none); the index still
  settles a race. A flight's or fill-up's lines are swapped in one transaction
  (`replaceDerivedLines`).
- `aircraft.ts` — `normalizeTailNumber` (upper-case, space-free),
  `tailNumberError`, `modelError`. ✅tested
- `outbox.ts` — submissions kept on the device until the club has them. A JOB
  is one press of Complete/File, FROZEN at that moment (photos included), and
  is an ordered list of STEPS — the flight, then its photos, then each squawk
  and its photos — where a later step's body can name an earlier one's result
  (`OutboxRef`, resolved just before sending, never sent unresolved). Results
  are recorded per step, so an interrupted job resumes mid-way; every step has
  its OWN idempotency key, which covers the lost-reply case recording can't.
  `classifyResponse` → `ok | retry | signedOut | refused` (a 2xx that isn't
  JSON is a RETRY — a captive portal's login page). A refused PRIMARY step
  (`PRIMARY_STEP`) refuses the job; a refused secondary one is skipped with its
  dependents and the job lands `partial` (`settle`), kept so the member can read
  why. Jobs carry `userId` and `sendableJobs` only ever sends the signed-in
  member's own, oldest first. Builders: `checkoutSignOffJob` (PATCH the draft,
  `onNotFound` → fresh POST), `flightJob`, `attachmentsJob`, `squawkJob`.
  ✅tested
- `outboxStore.ts` — IndexedDB (Blobs as Blobs; localStorage's 5 MB of strings
  can't hold three photos), hand-written, with a MEMORY fallback where IDB isn't
  usable (`durable: false`, which the details modal admits to).
- `idempotency.ts` — `requestIdFrom` (strict: it lands in a unique index) and
  `isUniqueViolation`. The routes' half: `POST /api/flights`, `POST` +
  `PATCH /api/checkouts[/id]` (sign-offs only), `POST /api/squawks` and
  `POST /api/photos` look the key up FIRST and return the row already written
  (200), store it in `clientRequestId` (unique, nullable) on create, and catch
  the P2002 of two copies racing. Another member's key is a 409, never their
  row. `checkoutReplay.ts` is the checkout lookup, in lib/ because two routes
  share it. ✅tested
- `serviceWorker.ts` — registers `public/sw.js?v=<commit>` (PRODUCTION ONLY;
  `next dev` and the e2e build unregister any worker) and empties
  the API cache on sign-out and whenever the signed-in member changes
  (`forgetOfflineDataIfUserChanged`) — cached reads are one member's flights and
  statement.
- `offline.ts` — every word the app says about being offline: `QUEUED_NOTICE`
  (the line under a page's button after `submit` came back `queued`) and
  `stripMessage` (the outbox strip's one line, red ▸ amber ▸ grey). ONE SHORT
  LINE each, and a test holds them to it — a banner that takes a third of a
  phone to say "nothing is wrong" teaches members to read past banners,
  including the grounded one. Detail lives behind the strip's Details button.
  Never "error", never "press it again". ✅tested
- `swipe.ts` — the tab-swipe gesture's rules: `touchIntent` (a touch is a
  SWIPE only if sideways beats vertical by `H_BIAS`, and once a scroll always a
  scroll), `commitDistance`, `pullProgress` (the arrow's opacity). Only a full
  pull, released, changes tab; no flick shortcut. ✅tested
- `xlsx.ts` — rows → a real `.xlsx`, by hand and with no dependency, for the
  same reason `ics.ts` is hand-written. An xlsx is a ZIP of a few XML parts;
  this is those parts plus a STORE-only ZIP writer (`crc32` included, because
  readers check it). Deliberately narrow: strings and numbers only — no date
  cells (callers format their own, so there's no serial-number/1900-leap-year
  surface), no styles, no shared string table, no deflate (there's no
  synchronous one in the browser, and the export has to build on the device).
  `buildXlsx` returns `Uint8Array<ArrayBuffer>` — the buffer parameter is
  spelled out because a bare `Uint8Array` isn't a `BlobPart`. ✅tested
- `invoices.ts` — what an invoice SAYS: `invoiceLines` (a month's standing
  lines, or every unpaid one for "all"), `invoiceFor` (subject, text, HTML
  and the PDF `attachment` — null when there's nothing to send; every
  interpolated string escaped), `invoiceAddress`. The EMAIL carries NO money
  (Dylan, 2026-11-16): what's attached, `PAYMENT_INSTRUCTIONS` ("Please Zelle
  to the club account or bring a check to the finance officer(s)."), the app
  link and who to reply to. A CREDIT statement (the club owes the member) says
  `PAYBACK_INSTRUCTIONS` instead ("The finance officer will pay this back to
  you."), and the PDF's box reads "Getting paid back" — `paymentNote(dueCents)`
  picks one. Every figure is in the PDF. ✅tested
- `invoicePdf.ts` — the statement PDF: orange band, an Amount Due box (a
  credit reads "The club owes you", never "-$40 due"), the lines (grouped by
  month for "all", paginated with the header repeated), How to pay, totals.
  A paid line is tagged by WHICH WAY the money went — green PAID CLUB on a
  charge the member paid, blue PAID OUT on a credit the club paid back; never
  a bare "PAID". `statementTotals` is the totals block, Dylan's own sum:
  Charges − Owed (every credit) + Paid out − Paid club = Amount due, which is
  the ledger's outstanding figure by another route, and is what the send
  records. ✅tested
- `pdf.ts` — a PDF writer by hand, for the same reason as `xlsx.ts`: the two
  built-in Helvetica faces (nothing embedded), WinAnsi text (anything else
  prints "?"), rects and lines, TOP-LEFT coordinates, uncompressed streams so
  a test reads the words straight out of the bytes. ✅tested
- `email.ts` — `emailStatus(env)` (the single "can this server send mail"
  answer, like `storageStatus`) and `sendEmails` (Resend's batch API by hand,
  or the `log` driver that dev and e2e run on — a test run must never mail a
  member). Resend's batch endpoint takes no attachments, so a message WITH one
  (every invoice) goes to `/emails` on its own, `SINGLE_SEND_GAP_MS` apart to
  stay under the rate limit. Never throws; one result per message, in order. ✅tested
- `ledgerView.ts` — the Finances page's grouping and narrowing of WIRE lines
  (ApiCharge): `statementsFor` (club lines first, then by name),
  `exportPeriods`/`monthsSpanned`/`selectLines` for the export window. ✅tested
- `exports.ts` — the club's own spreadsheets, rebuilt from what the app knows:
  `flightLogSheet`, `maintenanceSheet`, `financesWorkbook`. The COLUMN ORDER IS
  THE CLUB'S, off the Google Sheet these replace, which is why the flight log
  opens with a two-box "until next Mx due" band above a blank row 4 and why
  both sheets run OLDEST-FIRST while the app's log is newest-first. Anything
  the app knows that the sheet never had a column for goes to the RIGHT of the
  club's columns; nothing is invented to fill one (the sheet's own CheckSum
  column stays empty — it holds a formula there, and a value here would be this
  app's opinion). Money is written as summable NUMBERS of dollars rather than
  "$291.50", dates as `sheetDate`'s M/D/YYYY. Two figures are derived rather
  than guessed: the per-gallon price only when both halves are known (and never
  over zero gallons), and "Fuel Purchase Personal Card", which is answerable
  because a fuel cost on a flight is exactly what raises that member's
  FUEL_CREDIT. ✅tested
- `dates.ts` — formatting, `toLocalInputValue`, `calendarMonthsFrom`.
- `calendarEvents.ts` — Google event ⇄ booking as pure rules:
  `eventToBooking` (the app's private `extendedProperties` FIRST, then the
  creator's email and a title guess — `guessPurpose` is deliberately timid),
  `isCancelledTitle`/`cancelledTitle`, all-day dates read as CLUB midnights
  (`eventInstant`), `appEventTitle`/`eventTimes`/`appEventProps` for writing — a
  title is the club's format, "Dylan - N8318B (Training w CFI)": FIRST name,
  tail number (carried on `CalendarLink`), flight type — a lesson with its
  CFI named says "(Training w Matt)", by first name; maintenance is just
  "N8318B (Maintenance)", and `guessPurpose` reads every one back — and
  `bookingAttendees` — the member and their CFI are INVITED to every booking
  the app writes (`sendUpdates=all`), and since a PATCH's guest list replaces
  the event's, it edits only the app's part and keeps anyone added in Google.
  The club account is the organiser of every event, so a member needs no
  access to the airplane's calendar to book.
  ✅tested
- `accessKeys.ts` — key generation, hashing, `bearerKey` (only `vff_` keys are
  even looked up), names, the last-used throttle. `accessKeyView.ts` — the
  wire shape (no key, no hash) and the card's "Made … · last used …" line.
  `agentWrites.ts` — the writing tools' arguments → route bodies, plus
  `pickAircraft` / `pickInstructor` (ambiguity is an error, never a guess).
  `agentView.ts` — the pure shaping of what a key reads (status in words:
  AIRWORTHY / IN_MAINTENANCE / GROUNDED with reasons, the same grounding rules
  as Plane Status). `mcp.ts` — JSON-RPC: initialize (version negotiation),
  ping, tools/list, tools/call, batches, notifications → 202. ✅tested
- `googleCalendar.ts` — OAuth + Calendar REST by hand with fetch, same reasoning
  as `storage/s3.ts`. Reuses the sign-in OAuth client through its OWN consent
  flow. `googleCalendarSync.ts` — the db half: `syncAircraftCalendar`
  (incremental via sync token, FULL on first link / 410 / Sync now, never
  throws — a failure lands in `syncError`), and the insert/patch/cancel calls
  the booking routes make. Every redirect it sends a browser to is built from
  `appBaseUrl` (NEXTAUTH_URL first), never `req.url` — inside the dev container
  that's `0.0.0.0:3000`, which on the host is a different app.
  `secretBox.ts` — AES-GCM for the refresh token. ✅tested
- `constants.ts` — club name, purposes/severities + tones, policy limits.
- `auth.ts` — `authOptions`, `getSessionUser()`, `getAdminUser()` (re-reads db).
- `serialize.ts` — row → wire shapes; `types.ts` — the `Api*` interfaces.
- `storage/` — `index.ts` (driver choice + `photoKey` + `storageStatus`),
  `local.ts`, `s3.ts` (SigV4 by hand, no AWS SDK). `storageStatus(env)` is pure
  and is the SINGLE source of truth for "can this deployment do photos": local
  (the default) always can, s3 can once its three vars are set, and
  `STORAGE_DRIVER=none` switches it off. `getStorage()` is built on it, which
  is what stops the UI's "(no image support)" and the upload route's refusal
  from ever disagreeing. ✅tested
- `pageCache.ts` — what each DISPLAY page last showed, in memory for 5 minutes,
  so returning to a tab is instant: `useState(() => recall(key))` plus
  `fetchRemembered(key, url)`, which re-reads on every visit. Emptied with the
  offline data on sign-out / change of member. Never use it for a form that
  prefills meters or sessions. `LoadingProvider.begin` waits `NAV_GRACE_MS`
  (120) so such a switch shows no splash. ✅tested
- `schedule.ts` — `readSchedule`: asks `/api/reservations` twice at once, with
  `&sync=0` (the mirror, no Google) and without; the copy fills an empty page,
  the synced answer has the last word. ✅tested
- `api.ts` — `fetchJson`/`fetchJsonArray`/`sendJson` client helpers. The two
  readers also note the worker's `x-vff-cached-at` header (`staleDataSince` /
  `onStaleDataChange`), which is how the outbox strip knows to say "showing
  what this device last saw".
- `theme.ts` (light/dark/system) · `navDirection.ts` (swipe slide direction).
- `splitFlap.ts` — the loading screen's split-flap board as rules: `boardLines`
  (any text wrapped and centred to `BOARD_WIDTH` cells), `changedCells`,
  `scrambleSteps`. ✅tested

## Components

The flight log no longer carries a squawk panel: Plane Status › Squawks is the
one sheet, and two lists of the same rows meant two places to look and two to be
out of date. A squawk still appears in the log where it BELONGS to something —
on the entry it came from, in the detail modal — and links through with
`/status/squawks#<id>`, which that page scrolls to and rings. The Navbar's
grounded banner points there too.
`FlightDetailModal` reads in two modes: VIEW (the record) and EDIT (the
correction), gated on `canEdit` — your own entry or an admin, the same rule
PATCH enforces. Same modal rather than a separate screen, because a correction
is made while looking at the thing that's wrong — but a successful Save
CLOSES it (the row already shows the new figures), while "File this flight"
keeps it open on the filed entry. Delete is `danger` red and hides while
editing. Est. cost carries an (i) that writes the sum out, and it
exists because the headline and the money round differently: the title says
"1.2 hours" while the bill is 1.19 tach hr × the rate, plus any landing fee.
EDIT now covers the whole session: both meters (clearable), the out and in
times, and the **Log** — the pilot's write-up, a `RichTextEditor` over
markdown, which is AUTHOR-ONLY and so is hidden rather than disabled for an
admin correcting somebody's tach. An entry still in progress says so at the
top, above every figure that is an answer about a flight that isn't over.

The flight log's Club/Mine switch changes what the page is about, not just the
rows, and it OPENS on Mine (the same way Finances opens on your own statement): Club = the airplane (hours this month, club totals, everyone's flights,
squawks); Mine = your flying (your totals + landing currency, with the
operating rules as a popover opened from that currency card). For an
instructor-only account that second tab is **Teaching** instead: they have no
flying of their own here, so it lists the lessons they're named on and leads
with what's awaiting their signature. A CFI who is ALSO a member keeps the
ordinary Mine — they have flying to look at. The tiles follow the switch:
Club reads "Hours / month", "Flights / month", "Landings / month"; Mine reads
ALL TIME — "Total hours", "Total flights", "Total landings" (Dylan, 2026-12-02).

Feature: `AppShell` (the frame: top bar + rail + content column), `Navbar` (a
full-width top bar — club name at the left, then airplane chip /
replay-the-tour / settings gear / profile menu along the right — with a fixed
LEFT-hand rail hanging BELOW it from `md` up, holding only the vertical tabs
with Checkouts expanding inline; below `md`, the rail is replaced by the
floating bottom pill, whose group sheet opens ABOVE THE TAB it belongs to
rather than centred on the pill — a menu is the answer to the thing you just
touched, and on a five-tab bar "centred" is a different tab entirely; while
one is open the page is FROZEN — `useScrollLock`, see below — and a
backdrop above everything but the pill takes the first outside tap and only
closes it),
`ActiveFlightBanner` (in the top bar under the grounded banner: "N8318B is out
with you since 10:05 AM — continue: runway card →" whenever the member has an
unfiled session. Where it goes is `resumePoint` in lib/flightSession.ts — runway
card signed ⇒ the post-flight form, else the runway card — and tapping it
SELECTS that airplane first, since the cards act on the selected one. Off on
the pages that are the way to finish (`showsResumeBanner`: runway, post-flight,
Quick Log), off while that flight is queued in the outbox, re-asked on every
navigation, on returning to the foreground and when the outbox lands
something; ✕ hides it for the visit only. An open flight OLDER than
`SESSION_WINDOW_HOURS` still gets a banner, amber, on every page but /login
(Dylan, 2026-12-02: any flight not closed) — "N8318B flight from Tue, Nov 25
isn't closed out — close it out →" — pointing at `/log?open=<id>`
(`isResumable` / `closeOutHref` / `showsCloseOutBanner`), since the cards and
the post-flight form can't join it any more; the log opens that entry, where
"File this flight" closes it),
`SwipePager`/`SwipeProvider`
(touch tab swipe, PHONES ONLY — off from the `md` breakpoint up, where the rail
is there to tap (`swipeEnabledAt`); the page never moves sideways; a clearly
horizontal pull fades in an edge arrow and only a FULL pull, released, changes
tab, so a vertical scroll that drifts laterally does nothing — rules in
`lib/swipe.ts`. `touchcancel` never commits. `.app-scroll` is
`overflow-x: hidden` for the same reason, and touches starting in an
`overflow-x-auto` box are left to it), `PullToRefresh` + `usePullToRefresh(refetch)` (pull down from
the TOP of a page to fetch it again — the native shape: `<main>` follows the
finger (`contentOffset`) and uncovers a fixed circled arrow that fades in and
turns over once armed, parking at `REVEAL_PX` while it fetches, with the
transform taken back off at rest, only a full pull released
counts; rules in `lib/pullRefresh.ts`, reusing `touchIntent` so a touch is never
both. Reservations, Plane Status, Squawks, the log and every Finances view opt in. Because `<main>` moves, anything pinned to the window from inside a page (the phone "+") renders through `common/Floating`, a portal into <body> — a fixed child of a transformed <main> rides along with it. While a page is loading (the overlay is up) or refreshing, `<main>` and every `Floating` are `inert` + `aria-busy` (`components/pageBusy.ts`, held by `LoadingProvider` and `PullToRefresh`); the chrome stays live. `lib/haptics.ts`
taps on release: Vibration API on Android, a hidden switch checkbox on iOS 18+,
nothing elsewhere), `LoadingProvider` (one shared splash), `AuthGate`,
`MeProvider`, `AircraftProvider` (fleet + grounded state, refetches on
sign-in), `ReservationCalendar` (desktop month grid), `ReservationList`
(phone), `ReservationModal` (a booking is a Start plus "How long" chips; "Other"
reveals the End box; flight type is chips too; a new one opens at
`defaultBookingStart`), `FlightFields` (the groups of boxes every flight form
shares: meters, night landings, landing fee, instructor, whose card, fuel; oil is
`OilFields`. ASK ONCE is the rule: Landed at gives the count and both ends, so only an
old entry with no airports on file gets Landings / From / To),
`FlightDetailModal`, `FlightEntryModal` (add a flight to
the log by hand — the flight that never got filed at the time, so it asks for
no turn-off checkout: those ticks mean "I confirmed this at the airplane" and
there is no honest way to answer them a fortnight later), `MaintenancePanel` (Plane Status' maintenance sheet: the next-due strip, a
countdown bar per clock, and — with `maintenance:manage` — Mark done / Edit /
Add), `CheckoutDraftBar` +
`useCheckoutDraft` (autosave: everything about the SAVED STATE of a walk, and
the only place Reset lives. It renders INSIDE `CheckoutList`'s sticky bar, as
that component's `status` slot — how far down the card you are and whether that
work is kept are one glance, in the one strip that follows you down the card.
The old objection to putting it there was Reset: it destroys a walk, and the
sticky bar is parked under a member's thumb for the whole card. Answered rather
than dropped — Reset is ghost weight at the bar's far edge and still confirms in
a modal that says what goes. It absorbed the old `ResumedRun` banner as one of
its states, and that one is a GREETING: "picking up where you left off" gives
way to the ordinary saved line on the first tick, or a permanent amber
two-liner would tax the height of every screen of the card),
`PostflightDraftBar` +
`usePostflightDraft` (the same, for the post-flight form — deliberately NOT
CheckoutDraftBar, which has a whole vocabulary for the gap between the device
and the server that would be a lie here),
`useKeepInViewport` (every popup anchored to a control — the pill's group
sheet, `Dropdown`, `ChipSelect`, `DateTimeField`'s calendar — is measured once
open and nudged back inside the window, by `viewportShift` in
`lib/viewport.ts`. Applied as a MARGIN on both sides, not a transform: these
popups already use `-translate-x-1/2` and the fade-in animation, and a box
anchored by `left` moves by its left margin while one anchored by `right`
moves by its right one. InfoTip and GuidedTour clamp themselves; the
utilisation chart's hover labels open inward at the chart's two ends),
`usePrefetchRoutes` (the checkouts run in a fixed order with a FLIGHT in the
middle of it, so each card pulls the ones downstream into the router cache while
the clubhouse wifi is still in reach — preflight fetches `/runway` and
`/postflight`, runway fetches `/postflight`. What it buys is that the
client-side navigation at the end of a card needs no network; what it can't buy
is a hard reload, which still fetches the document — see the offline gotcha),
`OutboxProvider` + `OutboxStrip` (the runner and the one-line strip at the top
of the content column — wording in `stripMessage`; nothing in the ordinary
case, and nothing for a job still on its FIRST attempt, or every online squawk
would flash it. `aria-live`, not `role="status"`: the draft bar owns that role
inside `<main>`, and `waitForCheckoutSaved` asks for it by role. Details opens
a modal with Try sending now and a two-press Discard),
`CheckoutList` (the collapsible
section renderer shared by the preflight and runway pages — one section open at
a time, sticky progress bar showing WHICH STEP you're on and your place in that
section (scrolled into a 15-item section with its header off screen, a bare
percentage tells you neither), with a segmented gauge whose segments are as wide
as their sections are long AND are buttons that jump to their section — it's the
one control on screen the whole way down the card, so the obvious thing for it
to do when tapped is take you there (which is also why the bar is no longer
`aria-hidden`: you can't hide a row of buttons from a keyboard); it is deliberately not a `role="status"` live region
— that would re-announce the whole thing on every tap — "next section"
affordance, and opening a section
scrolls it to the top of the column so it can't expand below the fold. It opens
on section one EXCEPT when a walk is resumed (`resumed`, flipped by the page when
`draft.resume` lands): coming back mid-card it opens the first section with
required work left in it, since on a resumed card section one is usually the
finished one. Once only — after that the accordion is the member's. Three
optional props: `hints` puts a muted note under a FIELD — the preflight page
uses it for "last recorded 6 qts on Tue by Alex Rivera" under the oil box, a hint and
never a prefill — `derived` marks an ITEM the app answers for itself, and `itemNotes` puts a
TONED live note under one, optionally with a link out (rendered OUTSIDE the tick
button — an `<a>` inside it is the same invalid nesting as the (i)). The
open-squawks line is what both exist for: with nothing open it's `derived`
(green, ticked by the app, untappable — there is no list to read), and otherwise
it's a note counting them — "3 open squawks — 1 being worked, 1 not yet
reviewed" — plus a link to `/status/squawks` for the wording. RED IS RESERVED
FOR GROUNDED there; in-work and untriaged are amber, because "reviewed — in
work" is a flyable airplane and painting it like a grounding teaches members to
read past the colour that stops a flight. With anything open the item is still
TICKED by the pilot: the app knows the list, it can't know you read it. The IFR line is the other
`derived` row, and always one: blank is `tone: "amber"`, never red, and an
optional line the app left blank drops out of its section's count),
`CollapsibleSection`
(the numbered, collapsible shell EVERY section on a checkout page is drawn in —
`CheckoutList` uses it for a card's sections, and the post-flight form uses it
for its own groups. It knows nothing about checkouts: a number, a title, a
right-hand `meta` slot and children. There is no `TurnoffCheckout` component any
more — the post-flight page renders `CheckoutList` directly with
`TURNOFF_CHECKOUT`, in the same call shape the other two pages use, so all three
checkouts are literally the same interface rather than merely similar ones), `InflightReference`
(collapsed card at the foot of the runway page), `WeightBalanceChart` (the CG
envelope as inline SVG — plotted against CG in INCHES rather than the POH's
moment axis so the limits can be checked against the printed numbers by eye,
with takeoff and landing both marked and the axes stretching to contain a load
that falls outside), `SquawkPanel`,
`ExportButton` (the "Export" button on the flight log and the maintenance
panel: builds the workbook LAZILY in the click handler — sheets as a prop
would rebuild every row on every render of a page whose export nobody
pressed — and downloads it client-side via `downloadWorkbook`, exactly as
`ReservationModal` does its .ics. Each caller exports WHAT IS ON SCREEN: the
log follows the Club/Mine switch),
`finances/ExportFinancesModal` (Finances' Export is a WINDOW instead: months —
all time by default, this month, last 3/12, or a range — kinds of line (all
by default) and, for a club-wide reader, people (everyone by default, the
club's own money as a "person"). It READS the months it was asked for from
`/api/finances/ledger` rather than reusing what's loaded, so the file doesn't
depend on how far down the page you'd scrolled; the narrowing rules are
`exportPeriods`/`selectLines` in `lib/ledgerView.ts`, which also holds the
by-person grouping (`statementsFor`, `CLUB_ACCOUNT`) the page and the export
share),
`status/IfrCard` (Overview: VOR check | Database, with `VorCheckModal` and
`NavDatabaseModal`; its "VOR log" row opens `status/VorLogDrawer`, a full-page
drawer that scrolls within itself — Dylan, 2026-12-29: not a page. It is `Modal`
`size="drawer"`: up from the bottom on a phone, a full-height panel docked right
from `sm` up. A window opened over it is a sibling, and the drawer's `onClose`
stands down meanwhile, or one Escape closes both),
`GoogleCalendarPanel` (Club settings: connect the account, pick each
airplane's calendar, sync status), `SquawkDraftModal`, `SignupCodesPanel` (org settings' two code lists, side by
side because which list a code is on is the only thing about it that matters
when you read it out), `PhotoUploader` (SHRINKS each photo on the device first — `lib/shrinkPhoto.ts`, ~2000 px JPEG at 0.82, original kept when it can't decode or the copy isn't smaller (Dylan, 2026-12-11: save storage) — and refuses a file at PICK time through
`lib/photoTypes.ts`'s `photoProblem` — the same rule the upload route
applies, so the outbox never discovers a GIF after the member has left the
airplane; an untyped file, iOS's HEIC, is judged by its extension),
`useMediaQuery` (a media query as a live boolean, for the few places a width
changes WHICH elements render — Finances' table vs list, squawk details),
`Logo`, `GuidedTour` (first-run walkthrough
that SPOTLIGHTS live nav controls — each step names `data-tour` keys, the nav
stamps them on both the rail and the pill via `tourKey`, and the tour takes
whichever copy is on screen and measures it; a step whose keys match nothing
visible falls back to a centred card), `OperatingRules`
(`MyLimitsCard` on preflight — COLLAPSED to its verdict by default, because it
sits above the card the member came to walk; the solo-or-instructor banner is on
it at every state, the minimums and the reasoning are behind the disclosure / `RulesModal` off the log's currency card /
`GumpsCard`).
Primitives in `components/common/`: `Badge Banner Button Card ChipSelect
ConfirmModal DateTimeField Dropdown InfoTip Input Modal MoneyInput RichText
Select Stepper SwitchRow Textarea LoadingDots LoadingScreen Choice FoldRow`. `Badge` takes an optional
`className` for LAYOUT only (the type chip's truncation). `MoneyInput` is a dollar
box: a fixed "$", digits and one decimal point only, and the cents filled in
on blur ("590" → "590.00") — its value is the box's string, parsed with
`parseDollars`; use it for every amount rather than a `type="number"`. `ConfirmModal` is the one "are
you sure" — a title, a body saying WHAT will happen to WHICH thing, and a
confirm button whose `tone` (`success`/`danger`/`primary`/`secondary`) is the
stakes; refusals show inside it. `Button` has a `success` (green) variant for
"settled/confirmed" actions. `Choice` is one answer out of a few NAMED ones, with
real radio inputs underneath: `variant="segmented"` for two or three short ones
("My card | Club card"), `"mini"` for a tiny one inside another field's box (the oil
reading's "Cold | Hot", in an `Input`'s `suffix`), chips for more (a booking's length and
flight type). In e2e it's `getByRole("radio", { name }).check()`. `Stepper` is a
small number with − and + (night landings), still typeable, rules in
`lib/stepper.ts` ✅tested. `FoldRow` is the part most people skip as one row that
says what's in it ("Fuel · None ›"). `SwitchRow` is the other shape
(the post-flight page's, shared now that /profile's invites switch uses it):
one switch, one label, an on/off assertion whose opposite doesn't want a word. Prefer extending these. `RichText` is two exports:
`RichTextEditor` (a formatting toolbar over a plain textarea — deliberately not
a contenteditable, see the file) and `RichTextView` (the renderer, and the ONLY
sanctioned `dangerouslySetInnerHTML` in the app). Its `applyTool` is exported
and unit-tested, because "bold with nothing selected leaves the caret between
the markers" is a fact worth pinning rather than a DOM interaction. `Input` DEFAULTS `inputMode` to
"decimal" for `type="number"`, so a numeric field opens the number pad on a
phone without every call site remembering to say so; a field that counts things
(landings) still passes `inputMode="numeric"` for a pad with no decimal point.
`DateTimeField` = native picker on
touch, themed popover on desktop; `InfoTip` = the (i) marker (hover opens,
click pins); `ChipSelect` = a select whose options are COLOURED CHIPS, for the
small vocabularies where the colour is half the meaning (the squawk status
picker). Native `<select>` is still right for everything else — reach for this
only when the options carry tones. Not built on `Dropdown`, which opens on
hover: brushing past a control that changes a stored value shouldn't open it.

## Form rules (Dylan, 2026-12-26: "make them more intuitive")

- A submit button is not greyed out because something is missing: it's pressable,
  and pressing it says what, at the box where there is one.
- Ask for a thing once; derive the rest. Units and `$` go in the box, not a hint.
- The same question looks the same on every form (`FlightFields`, `Choice`).
- Say less: no label or note a member can do without. Oil is ONE row
  (`OilFields`): the reading with its Cold / Hot, then oil added. Fuel is its own
  optional panel (Quick Log) or fold (the long forms).
- Members: a row is one button ("Open <name>") onto that person's window, which
  holds the contact links and, for an admin, roles, Make/Remove admin and Remove.
- Modals blur the page behind them.

## Gotchas

- **The log page loads the WHOLE log and draws it in batches** (`limit=5000`,
  `ROWS_PER_BATCH`): its all-time totals are summed in the browser, so a capped
  read silently drops the oldest flights from them. Plane Status reads 300 for
  its chart and only shares them with the log when that was all of them. In e2e
  a row past the first batch needs a scroll before it exists.
- **The functions run in `pdx1` because the database is in us-west-2**
  (`regions` in vercel.json). They sat in Vercel's default, Virginia, so every
  query crossed the country and a page's queries queued up one trip each. If the
  Neon project ever moves, move this with it. Same reason to `Promise.all`
  independent queries in a route, and why `AuthGate` / `AircraftProvider` ask
  for `/api/me` and the fleet without waiting for `/api/auth/session`.

- **A Google-linked airplane's schedule is Google's, not the database's.**
  Reservation rows with a `googleEventId` are rewritten by every sync, so an
  edit made only to the row is overwritten — every write path goes to Google
  first (`googleCalendarSync.ts`). A FULL sync deletes this airplane's mirrored
  rows whose event is gone (guarded by `updatedAt` against a booking written
  mid-listing); app-only rows are never touched. Cancelling RENAMES the event
  ("CANCELLED - …", the club's own habit) rather than deleting it, so DELETE
  on a mirrored booking leaves a CANCELED row behind. Events typed into Google
  bypass `validateReservation` (a 4-day trip, last week's lesson) — the rules
  apply only to times a member picks, which is why the modal re-validates only
  when the times moved. The OAuth app must be **In production** on Google's
  consent screen: in Testing, refresh tokens die after 7 days and the symptom
  is `invalid_grant` in Club settings a week after connecting.

- **A schema change now needs a migration.** Dev still uses `db push` (fast,
  no migration written), but every deployed environment's schema is whatever
  `prisma/migrations/` says — push-only changes reach dev and never reach prod,
  and the symptom is a deploy that boots clean then 500s on the one query
  touching the unmigrated column. Run `npm run db:migrate -- --name <change>`
  and commit the result. CI's `migrations` job replays the directory into a
  shadow database and diffs it against `schema.prisma`, so drift fails the
  build rather than the deploy.
- **There are TWO deployment targets and they apply migrations differently.**
  The Docker image runs `prisma migrate deploy` from its CMD, so a container
  migrates itself on boot. **Vercel — which is what actually serves
  vardafreeflyers.com — never runs that CMD**, and its build was
  `prisma generate && next build`, which touches no database. Both Neon
  databases therefore sat at ZERO of six migrations while looking perfectly
  deployed: the build passed, the site came up, static pages rendered, and
  every request reaching Postgres 500'd with an EMPTY body (an unhandled
  throw, not one of a route's own JSON errors — that empty `Content-Length: 0`
  is the tell, and `/api/signup` failing that way looks like a broken sign-up
  form rather than a schema-less database). Fixed by `scripts/vercel-build.sh`
  via the `vercel-build` npm script, which npm prefers over `build` on Vercel.
  Two things about it are load-bearing: it gates on `VERCEL_GIT_COMMIT_REF`
  so only `main` and `staging` (the two branches that own a database) migrate
  and a PR preview never mutates a shared schema, and it only runs at all
  while the Vercel project's **Build Command is left on its default** — an
  explicit Build Command in the dashboard overrides package.json and silently
  restores the original bug.
- **Only `main` and `staging` deploy to Vercel; everything else is off.**
  `vercel.json` sets `git.deploymentEnabled` to `false` for `*` and `**` and
  back to `true` for those two branches — Vercel resolves a branch matching
  several rules by deploying if ANY match is `true`, so listing the two by name
  is what re-enables them. Both wildcards are listed on purpose: minimatch's
  `*` does not cross a `/`, so `*` alone would let a `feature/x` branch through.
  This is what stops a push to `dev` (and every PR preview) from building.
  It is deliberately the same `main | staging` gate `scripts/vercel-build.sh`
  already applies to migrations — those two branches are the only ones that own
  a database, and now the only ones that deploy. The file sets ONLY `git`
  and `regions`: adding a `buildCommand` here would override package.json and silently stop
  `vercel-build` running, which is the migration bug described below.

- **`output: "standalone"` is for Docker only and must stay OFF on Vercel.**
  Vercel does its own file tracing and ends every build by reading
  `.next/next-server.js.nft.json`; standalone output writes the traced tree
  into `.next/standalone` and never emits that manifest, so the build gets all
  the way through "Finalizing page optimization" and then dies inside Vercel's
  `onBuildComplete` with a bare `ENOENT: … next-server.js.nft.json` — an error
  about a file the app never mentions, from a step the app doesn't run.
  `next.config.js` therefore spreads the option in only when `VERCEL` is unset
  (Vercel sets `VERCEL=1` in every build environment), which leaves the
  Dockerfile's `COPY /app/.next/standalone` exactly as it was.
- To apply migrations to a Neon database BY HAND (recovery, or a database that
  predates the above), don't use compose — its `env_file` would override
  `DATABASE_URL` with the dev one. Pass it explicitly, and don't mount the
  host's `node_modules`: its Prisma engines are darwin binaries and the
  container is linux.

  ```sh
  DB=$(grep '^DATABASE_URL=' env/prod.env | cut -d= -f2-)   # or env/staging.env
  docker run --rm -e DATABASE_URL="$DB" \
    -v "$PWD/prisma":/work/prisma \
    -v "$PWD/prisma.config.ts":/work/prisma.config.ts \
    -w /work node:24 sh -c '
      echo "{\"type\":\"module\"}" > package.json &&
      npm i --no-audit --no-fund prisma@7.9.1 tsx &&
      npx prisma migrate deploy'
  ```

  The `package.json` with `"type": "module"` and the LOCAL prisma install are
  both required: `prisma.config.ts` is ESM and does
  `import { env } from "prisma/config"`, which Node resolves from the config
  file's own directory — the same constraint the Dockerfile satisfies by
  putting the config beside `/prisma-cli`. `migrate status` in place of
  `migrate deploy` is the read-only version, and is how you check an
  environment without writing to it.
- The Dockerfile is multi-stage and ships Next's `output: "standalone"` bundle
  (~1.5GB → ~420MB, 140MB compressed) because the image is now PULLED by the
  server rather than built there. Three things about it are load-bearing:
  `.next/static` is not part of Next's trace and needs its own COPY; the
  Prisma CLI is installed on its own under `/prisma-cli` (it's a
  devDependency, so the standalone bundle has none of it); and
  `prisma.config.ts` has to sit BESIDE that CLI, because it does
  `import { env } from "prisma/config"` and Node resolves that from the config
  file's own directory — left in `/app` every boot dies with "Cannot find
  module 'prisma/config'".
- **The home-screen icon is a different file from the favicon, on purpose.**
  `app/icon.svg` draws its own disc on a transparent field, which is right for
  a tab strip and wrong for a phone: iOS composites transparency onto BLACK and
  rounds the corners itself, Android masks to the launcher's silhouette — so
  the disc installs as a circle inside a circle with black corners behind it.
  `public/icons/icon-square.svg` is the same two bands with the disc clip and
  the rim taken away, bleeding to all four edges of an opaque white square. It
  is the SOURCE; what phones install is `app/apple-icon.png` (180px, which the
  App Router turns into the `apple-touch-icon` link) and
  `public/icons/icon-{192,512}.png` (what `app/manifest.ts` points at). Those
  PNGs are COMMITTED, and re-rasterising them by hand after a change to the
  mark is the price: nothing in `next build` rasterises an SVG, and a phone
  installing the site needs bytes at a stable URL. The recipe is in a comment
  at the top of the square SVG. iOS ignores an SVG apple-touch-icon completely
  and falls back to a SCREENSHOT of the page, which is the symptom to
  recognise. The mark now lives in THREE files (favicon,
  `components/Logo.tsx`, square) — change one, change all three.
- **There is a `public/` now, and Next's standalone output does not trace it.**
  It holds the manifest's icons and the service worker (`sw.js`). The Dockerfile needs
  its own `COPY /app/public ./public` beside the `.next/static` one for exactly
  the same reason; miss it and the app boots fine while "Add to Home Screen"
  404s on its icon.
- `npm ci` and `next build` both need `DATABASE_URL` set even though neither
  opens a connection: `postinstall` runs `prisma generate`, which loads
  `prisma.config.ts`, which resolves `env("DATABASE_URL")` eagerly. The
  Dockerfile and CI both pass a placeholder. The REAL url is runtime-only —
  baking one into the image would be a bug.
- `.dockerignore` excludes `.git`, so `next.config.js` can't read the commit
  sha for the login screen's build stamp inside a container. It's handed in as
  the `COMMIT_SHA` build arg (CI passes `github.sha`); unset just renders the
  stamp bare.
- **Stay on TypeScript 6.** TS 7 (the Go port) does not expose the compiler API
  Next 16 needs, so `next dev`/`next build` die with "TypeScript 7.x does not
  provide the compiler API required by Next.js". `tsc --noEmit` passes on its
  own, so `npm run typecheck` will NOT catch this — only a real build does.
- `.gitignore` patterns without a leading slash match at every depth: a bare
  `storage/` (for local photo uploads) also swallowed `lib/storage/`, so the
  module was never committed and CI failed with "Cannot find module
  './storage'". It's `/storage/` for exactly that reason.
- `postcss` and `sharp` are pinned through `overrides` in package.json: Next
  depends on versions with open advisories, and `npm audit fix` "solves" it by
  proposing a downgrade to Next 9. `next/image` is unused here (photos stream
  through `/api/photos/[id]`), so the sharp override costs nothing.
- `InfoTip` closes when its marker actually MOVES, not on any scroll event.
  Scroll events keep arriving for a frame or two after scrolling stops, so the
  old "hide on any scroll" closed the bubble the instant it opened whenever
  opening it had itself caused a scroll — a tap on a half-off-screen (i), and
  every Playwright `click()`, which scrolls into view first.
- `next dev`'s overlay (only if you run e2e against `e2e:server:dev`) renders a floating
  `<nextjs-portal>` indicator that eats pointer events over its corner of the
  viewport — right on top of the phone bottom tab bar, so every mobile tab tap
  fails with "`<nextjs-portal>` … intercepts pointer events". `next.config.js`
  sets `devIndicators: false` when `E2E=1`, which the `e2e:server` script sets.
- Only Next's own exports (GET, POST, `dynamic`, …) may leave a `route.ts`;
  a shared const like `MEMBER_SELECT` has to live in `lib/`, or the generated
  route types fail the build.
- "Checkout" means two unrelated things in this codebase and both are correct
  aviation English: `lib/checkouts.ts` is a walkthrough of one of the
  airplane's cards, while `CHECKOUT_AIRPORTS` in `lib/operatingRules.ts` is a
  pilot being signed off to fly into Catalina or Big Bear. Don't merge them.
- **A checkout now WRITES TO THE FLIGHT LOG, and the log row is the session.**
  Completing the preflight opens a `Flight` with `filedAt: null`; the runway
  card joins it; the post-flight form fills in the end and stamps `filedAt`.
  Three consequences worth holding on to. (1) `tachStart`/`tachEnd` are
  NULLABLE, so every reader has to cope — `tachHours` returns `number | null`
  and totals treat that as contributing nothing rather than as zero, because
  "the club doesn't know" and "the airplane logged no time" are different
  answers and only one of them is a claim. (2) An open session bills NOTHING,
  and filling the missing reading in later from the log bills it then, because
  every write to a flight re-runs `syncFlightCharges`. (3) The log PAGE puts open
  sessions FIRST (`sortFlightLog`), and the API is newest first by day, so an
  open session is at or near the top either way — anything reading
  `flights[0]` as "the last flight" (Plane Status did) has to filter them out
  first. The API must NOT float them up by ordering on `filedAt`: that is
  oldest-FILED first, and with `take` it dropped the newest flights off every
  `limit=N` read (`FLIGHT_LIST_ORDER` in lib/flights.ts).
- **`PATCH /api/flights/[id]` does not touch the airplane's meters, and the
  detail modal's "File this flight" inherits that.** Correcting a tach reading
  re-bills the flight (`syncFlightCharges` runs on every PATCH) but leaves
  `lastTach`/`lastHobbs` where the last POST left them — long-standing
  behaviour, not something the session work changed. It's most visible on the
  new "File this flight" control, which closes an open entry out from the log:
  the entry is filed and billed. The start-meter prefill copes by taking the
  higher of `lastTach` and the newest filed flight's end (`lastFiledReading`),
  but the airplane row itself (Plane Status, the preflight card's meter
  prefill) still reads off the last POST.
- **Only a FILED flight moves the airplane's meters.** The preflight card reads
  the panel, so advancing `lastTach` from it is tempting and is a trap: the
  airplane hasn't flown yet, and one member's fat-fingered `15070.5` would
  become every other member's prefill with nothing to catch it. A disagreement
  between the walked reading and the stored one is worth SHOWING (the
  post-flight form's meter hints name which reading each box came from), not
  adopting. `advanceMeters` is called from `POST /api/flights` and nowhere else.
- **`FlightEntryModal` sends `standalone: true`, and it has to.** Adding a
  flight to the log BY HAND is the one POST that must never adopt the caller's
  open session — a hop somebody flew in June would otherwise close out the
  flight they have out right now, with June's numbers, and nothing on screen
  would say so.
- **A member has at most one open session per airplane, and the SERVER is what
  holds that.** `POST /api/flights` looks for the caller's open session itself
  rather than trusting the client's `flightId`: the preflight may have been
  walked on the clubhouse iPad and the form filled in on a phone that never
  heard of it, and a second row for the same flight is the bug the whole
  feature exists to prevent. The window is `SESSION_WINDOW_HOURS` (24) — a card
  walked three weeks ago and never flown stays in the log as an unfinished
  entry rather than being joined by today's flight.
- **The write-up belongs to its author, and no admin exception applies.**
  Everywhere else in this app "admins can do anything" holds, and
  `PATCH /api/flights/[id]` follows it for every field but `logEntry`, which is
  refused with a 403 from anyone but the pilot (`canEditLogEntry`). The rest of
  a log entry is the club's record of an airplane; this is one member's account
  of their flight, and there is no version of "the club needed it corrected"
  that ends with someone else's words under a member's name. The modal HIDES
  the field rather than disabling it — a disabled field invites a member to
  wonder what they'd have to do to enable it, and the answer is "be someone
  else".
- **`editedAt` is stamped by a real CHANGE, not by which fields were sent.**
  `PATCH /api/flights/[id]` compares the incoming values against the stored row,
  because the detail modal PATCHes the whole form on every Save — so "which
  fields arrived" is always "all of them". Without the comparison, pressing Save
  having changed nothing would stamp the entry and quietly demote an
  instructor's signature to "signed, then edited". `flownOn` is compared by
  local DAY and the two times to the MINUTE, matching the precision their inputs
  offer, or a round-trip through the form would report a change it didn't make.
  `logEntry` is excluded outright: what a CFI endorses is the flight — meters,
  landings, route, who was on board — and a debrief typed up a week later is not
  a change to the version they signed.
- **`lib/markdown.ts` is the only thing standing between the write-up field and
  stored XSS.** `RichTextView` is the app's one `dangerouslySetInnerHTML`, and
  it is safe for exactly one reason: `renderMarkdown` escapes every character of
  its input BEFORE adding a single tag, and emits only `p/br/strong/em/ul/ol/li`
  with no attributes. There is no path from input text to a tag or to an
  attribute position. Don't "improve" it by adding links, images or raw-HTML
  passthrough without replacing that argument with a real sanitiser.
- **`Flight.editedAt` is not `updatedAt`, and the difference is the whole
  feature.** An instructor's signature is only worth something if it names a
  version, so the flight log compares `signedAt` against when the entry was
  last CORRECTED. Signing is itself a write, so Prisma's `updatedAt` lands a
  hair after `signedAt` on every signed flight — using it would report
  "signed, then edited" for all of them, forever. `editedAt` is stamped only by
  PATCH /api/flights/[id] (the fields a reader would call the log entry); the
  sign route deliberately touches neither it nor the pilot's own columns. A
  unit test pins the same-instant case.
- An edit after a signature does NOT clear it. The endorsement was really
  given; it just no longer covers what's on screen, and the log says so
  (`SIGNED_THEN_EDITED`) rather than quietly erasing it.
- **Requiring a sign-up code has to exempt the first account**, or a fresh
  install is a club nobody can get into: there is no admin yet, so there is
  nobody who could have issued a code. `signupCodeRequired(memberCount)` is
  that rule, and it's why the seed also creates one code per list — a seeded
  club has members, so it would otherwise be closed.
- Adding a value to the `Position` enum is the SAFE kind of enum change (append
  only — Postgres sorts an enum by declaration order, and renumbering the
  existing values is the destructive case the squawk-status gotcha describes).
  It still needs a written migration like anything else.
- `capabilitiesFor` now reads `Principal.clubMember`, which is OPTIONAL and
  absent-means-true. That's deliberate compatibility — every account predating
  instructor accounts is a flying member — but it means a caller that simply
  forgets to select the column gets the permissive answer. `getSessionUser()`
  and `/api/me` both select it.
- The Weight & Balance tool OPENS its fuel box at the last preflight dip rather
  than at full tanks, and deliberately does NOT do the same for oil: N8318B's
  basis is a modern basic empty weight that already includes its 8 quarts, so
  entering the dipstick reading again would double-count 15 lb at the furthest
  forward station. The recorded oil is shown UNDER the box instead.
  An UNFILED dip beats a filed one: the page reads this member's own PREFLIGHT
  draft off `localStorage` (`readDraft` + `deriveFuelOil`) and prefers it to
  anything `/api/checkouts` returns, because the half-walked card in somebody's
  pocket is today's tanks while a filed preflight is some previous flight's.
  That's the case `checkoutDraft.ts` letting the device run AHEAD of the server
  is for. The note under the box always says which it is, since the whole risk
  is a number nobody knows the age of. The preflight card links here from its
  own W&B item (`CheckoutItem.link`), which is the walk that makes this happen.
- **The rail has one pinned ACTION, drawn as a button, and that is why it may
  be permanently coloured.** Reservations was once a tinted tab and it was
  removed, because a tab that looks the same on every page stops being a signal
  and competes with the one mark that actually changes — which tab you're on.
  Quick Log gets colour back without reopening that argument by not being a tab
  at all: `NavLeaf.action` pins a leaf to the FOOT of the rail, under a
  divider, drawn centred and outlined (`railActionClassName`). A button below
  the menu is a different KIND of thing from the rows in it, so a reader never
  has to work out whether its colour means "current". It is also deliberately
  QUIETER than an active tab — a tint and a border against the tab's solid fill
  — because the loudest thing in the rail has to stay "which page am I on".
  The leaf is LAST in `NAV` rather than positioned by the renderer, since the
  swipe pager walks that array in order; on a phone there is no rail to pin
  under, so it stays the last pill tab and carries the tint instead.
- The UI calls `/settings` **Club settings**; an empty fleet tells members to
  ask an admin to add an airplane there rather than naming a shell command
  nobody reading the page can run.
- The nav is filtered per viewer (`navFor` in Navbar), and the flattened route
  list the SWIPE PAGER walks is derived from the filtered nav — so a hidden tab
  is hidden from the gesture too. While `me` is still loading the full nav is
  shown: a tab that appears a beat late is a flicker, but one that's briefly
  there and then vanishes reads as a bug.
- The squawk status picker is a `ChipSelect`, not a `<select>` — so e2e drives
  it as a BUTTON that opens a listbox (`getByRole("button", { name: /^Status/ })`
  then `getByRole("option", …)`), never `selectOption`. Its accessible name is
  "Status" followed by the current value, which is why specs match on the
  prefix.
- **Offline has three layers now, and each one has a job the others can't do.**
  (1) Drafts — every tick in localStorage, synchronously (`checkoutDraft.ts`,
  `postflightDraft.ts`). (2) The OUTBOX — every Complete/File/squawk goes
  through `useOutbox().submit(job)` (components/OutboxProvider.tsx), which
  freezes it into IndexedDB and sends it; with signal the page hears `filed` in
  the same breath as before, without it `queued`, and it goes by itself on load,
  `online`, foregrounding and a 20 s tick while visible. (3) The SERVICE WORKER
  (`public/sw.js`) — the pages, their hashed chunks and the last answer to each
  API GET, so a hard reload in a hangar opens the app instead of a blank page.
  What still does NOT work: anything in the BACKGROUND on iOS (no Background
  Sync — the queue only moves while the app is open, and the strip says so), a
  page never visited or warmed (the worker serves a small "not saved yet"
  page), and booking/editing (only the submit paths above are queued).
- **The outbox replaced "press Complete again", and the reasoning is worth
  keeping.** The old rule was no auto-retry on `online`, because a member who
  kept ticking after a failed press would have a half-edited card filed out from
  under them. A FROZEN job answers that: what goes out is exactly what was
  pressed, and the page clears the card (`draft.finish()`) on `queued` just as
  on `filed`. A refusal is still the server's message in the red slot, with
  `draft.thaw()` and the card left on screen; `submit` removes a job refused on
  the spot, so the outbox only ever holds refusals the member wasn't there for.
  Two pages read the outbox back: the runway card counts a QUEUED preflight as
  done (`hasPending`), and `useCheckoutDraft` won't resume a draft row whose
  sign-off is queued. Pages call `useOutboxSent(refresh)`, because a job landing
  later changes what they show.
- **A queued job is only ever sent as the member who made it.** On the clubhouse
  iPad, member A's unsent flight must not go up under member B's session — the
  server would file it as B's. `sendableJobs` filters on `userId`; another
  member's jobs show in the strip as held for them.
- **The service worker never handles a write, and never Next's RSC requests.**
  POSTs are the outbox's (it can key, freeze and report them; a worker silently
  replaying them can do none of that). RSC payloads depend on router-state
  headers, so they pass through; when one fails offline Next falls back to a
  full navigation, which the worker answers from the page cache. A page is only
  cached when it is a real 200 HTML response and NOT a redirect — caching the
  /login redirect under /preflight would show the login screen offline.
  `sw.js` is excluded from proxy.ts's matcher (a redirected worker script
  silently fails to update) and served `no-cache` from next.config.js.
- `quick-log.spec.ts` sorts between `preflight` and `runway`, which is safe on
  both sides: it never signs off a card, so the runway spec's "the airplane has
  NOT been walked today" assertion is untouched. It reads the flight it just
  created off the POST RESPONSE rather than off `?mine=1&limit=1` — several
  specs file on the same day against one database, and the list hands back
  whichever it sorts first, which is how an assertion once passed against
  another spec's flight and then failed only in a full run.
- **An e2e spec that SIGNS OFF a preflight has to sort after `runway.spec.ts`.**
  That's why the session spec is `sessions.spec.ts` rather than
  `flight-session.spec.ts`. The suite runs serially against one database in
  filename order; a sign-off is permanent (`DELETE /api/checkouts/[id]` refuses
  a completed run on purpose), so nothing can clean it up; and
  `runway.spec.ts`'s "the preflight row cannot be ticked without a signed-off
  preflight" asserts the airplane has NOT been walked today. The runway page
  asks that of the AIRPLANE (`?kind=PREFLIGHT`, no `mine=1`) — any member's walk
  counts — so running the offending spec as a different pilot does not help.
  The symptom is that runway test failing every attempt with "No preflight
  completed" not found, from a spec that never mentions the runway page.
- **A signed-off checkout leaves a FLIGHT behind in e2e, not just a draft.**
  `clearCheckoutDrafts(page)` now also deletes the caller's open sessions
  (`clearOpenSessions`), which stretches its name and is the same stretch that
  already sends it after the post-flight draft family: what a spec needs before
  it walks a card is "none of my own half-finished flying is lying around", and
  the two are never wanted apart. Specs that file a flight through the API
  without walking a card — `finances`, `flight-edit` — call `clearOpenSessions`
  directly, because a POST with a session open FINISHES that entry rather than
  inserting, which is correct behaviour and the wrong precondition.
- **The checkout pages autosave, so every e2e spec that ticks anything leaves a
  booby trap for the next one.** A resumed half-ticked card turns "Check all"
  into "Clear" and makes a bare `0 of N checked` assertion fail for reasons
  that have nothing to do with the test. `clearCheckoutDrafts(page)` in
  `tests/e2e/helpers.ts` is the fix (it sweeps the post-flight family too) and belongs in the `beforeEach` of any spec
  that walks a card. It has to clear BOTH stores: clearing only localStorage
  leaves the server's copy to be resumed, and clearing only the server leaves
  the device's — which wins a tie anyway. The symptom when it's missing is not
  an obviously stale tick: a section that is ALREADY complete offers "Clear"
  rather than "Check all", so the spec waits ninety seconds for a button that
  will never appear.
- **The other half of that trap: ticking is instant, syncing is not.** A spec
  that ticks something and then navigates tears the page down with the sync
  still in flight (`page.goto` destroys the JS context and the request with it),
  and what goes missing is whatever rides on that sync — a squawk, most
  importantly. `waitForCheckoutSaved(page)` is the barrier. It works because the
  draft bar deliberately distinguishes "Saved … on this device · syncing to the
  club" from "Saved · just now", and only the second means the server has it —
  the bar must never say "Saved" for a write that hasn't happened, or it stops
  being something a member (or a test) can believe. An earlier version said
  "Saved just now" the instant the tick hit localStorage, and a spec asserting
  on `/^Saved/` passed while the squawk it was testing was silently dropped.
- Scope page-content assertions in e2e to `getByRole("main")`. The rail, the
  bottom pill and GuidedTour's spotlight all render their own copies of nav
  controls, so a bare `getByRole("button", { name: "New" })` is a strict-mode
  violation on a good day and a false pass on a bad one. GuidedTour is also why
  a spec that SIGNS UP a new account has to `dismissTour` exactly like
  `signIn` does — a brand-new account has `tourSeenAt: null`.
- Renaming a checkout ITEM ID is a history rewrite, not a refactor: rows store
  the ids, and `parseAnswers` silently drops any it doesn't recognise, so a
  rename turns old runs into blank ones. Reusing an id for the SAME physical
  check reworded is fine (bump the checkout's `version`); reusing one for a
  DIFFERENT check is what must never happen. REORDERING items needs no bump at
  all — answers are keyed by id, not position — and a bump would be actively
  wrong there, since `parseDraft` discards on a version mismatch and every
  half-walked card in the club would be thrown away for a cosmetic move.
- The checkout rename (`preflight_checks` → `checkouts`, `checklistVersion` →
  `checkoutVersion`, `Flight.secureAnswers` → `turnoffAnswers`,
  `preflightId` → `checkoutId`) went through `db push`, which for a rename is a
  DROP + ADD. Any database predating it needs `db:push` + `db:seed`, and the
  app container restarted afterwards — see the next gotcha for why.
- **Changing an enum's VALUES needs a hand-written migration, and `db push`
  can't do it at all.** Both the generated migration and `db push` emit
  `ALTER COLUMN status TYPE X_new USING (status::text::X_new)`, which aborts
  with `invalid input value for enum` the moment ONE existing row holds a value
  the new enum lacks — and `--accept-data-loss` does not help, because this is
  an invalid cast rather than data loss. Write the `USING` clause yourself with
  a `CASE` that maps every old value (see
  `20260807000000_squawk_status_vocabulary`, which maps
  severity/status → the single squawk status and deliberately sends
  `GROUNDING` to `REVIEWED_GROUNDED` first so a grounded airplane can't quietly
  come back on the line). Then apply the SQL to your dev db by hand — dev uses
  `db push`, which never reads `prisma/migrations/`.
- Deployed environments apply `prisma/migrations/` (Docker at boot, Vercel in
  `scripts/vercel-build.sh` — see the two-targets gotcha above) while dev uses
  `db push`, so a schema change with no migration builds, tests and runs
  locally and then simply never reaches production. The CI
  `migrations` job is what catches it: `prisma migrate diff --from-migrations
  … --to-schema … --exit-code` must say "No difference detected".
- `prisma db push` REFUSES a destructive change without `--accept-data-loss`,
  and the dev container runs it on boot — so before that flag was added to the
  dev profile, any renamed column made `vff-app-vff-app-dev-1` exit(1) and
  boot-loop with "You are about to drop the `x` table, which is not empty".
  Both the dev and test profiles now pass it; `db:push` run by hand from the
  host still doesn't, which is the right default for a database you care about.
  Production never uses push at all — it goes through `db:migrate:deploy:prod`.
- **`prisma generate` does not reach a running `next dev`.** After a schema
  change, the dev server keeps serving the client it imported at boot, and every
  query touching a new column dies with "Unknown field `x` for select statement
  on model `User`" — a 500 that looks like an auth bug, because `/api/me`
  failing is what signs you out. `db push` + `generate` is not enough; restart
  the app container.
- **The splash is "Big sky" (Dylan, 2026-12-25)**: `LoadingScreen` fills its
  box with a sky — N8318B drawn as a 1958 172 (fastback, straight tail, wheel
  fairings), clouds at three depths (one in FRONT of the airplane), hills
  sliding below — over a split-flap board cycling CLEAR PROP, the club name and
  the tail number. Inline SVG + CSS only, so it costs nothing to open. It is a
  size container: the clouds' keyframe is `100cqw`, one screen width whatever
  the box. The board's first line is plain text (server and first paint agree);
  the flips are a client effect.
- `LoadingProvider` owns the ONLY splash. On the FIRST boot (and on /login) it
  takes the whole window at z-50, above the navbar — there is nothing behind it
  worth seeing, and chrome framing an empty hole reads as a half-drawn app.
  Every later load is a navigation between pages you can already see, so it
  covers only the CONTENT COLUMN rather than the window — `top: var(--app-header-h)` + `md:left-60`,
  the same two measurements the rail uses, with `/login` excepted the way
  AppShell excepts it. `LoadingScreen` is therefore `absolute inset-0` and
  fills whatever box it's given; centred in the window it sits 7.5rem left of
  the space it covers. Two more rules keep it from flashing:
  reports are ref-counted (during a route change the incoming page registers
  before the outgoing one unregisters, so a plain boolean blinks off between
  them), and `usePageLoading` reports in a LAYOUT effect — a normal effect gives
  the page one painted frame of its empty state before the overlay covers it.
  `AuthGate` reports through the same hook instead of rendering its own screen.
- The nav rail's `w-60` and `AppShell`'s `md:pl-60` are one measurement in two
  places — change one and pages run under the rail. The breakpoint is `md`
  (768px = the narrowest iPad), not the `sm` most of the app uses: tablets get
  the desktop layout, only phones fall back to the bottom pill.
- `--app-header-h` is load-bearing in THREE places now: the reservation
  calendar's height, preflight's sticky section header, and the rail's own
  `top`. The rail hangs below the top bar rather than beside it, so it offsets
  itself by the same live measurement — which is why a banner appearing pushes
  the rail down in step with the page instead of leaving a seam.
- The app is written entirely in `indigo-*` classes; `tailwind.config.ts`
  remaps that palette to the club's Cessna orange. Don't add literal oranges.
- **Overpass is self-hosted (`app/fonts/`) so its vertical metrics can be
  overridden, and that override is load-bearing.** As shipped, the face puts
  0.183em of air above a capital and 0.383em below the baseline, so glyphs ride
  0.100em ABOVE the middle of their own line box — and nothing in CSS moves
  them back, since half-leading is added equally top and bottom. `items-center`
  then centres the box with the text sitting high inside it, which is how ONE
  font swap knocked the nav tab labels, every Badge, the avatar initial and
  every icon-beside-a-label out of true at once (1.5px at `text-sm`).
  `app/layout.tsx` restates ascent/descent to 98.3%/28.3% — cap-to-baseline
  centring, with the SUM held at the original 1.266em so line boxes keep their
  exact height and nothing reflows. Don't "fix" a centring complaint with a
  per-component nudge (`-mt-px`, `translate-y`) — that's this, and it's global.
  Swapping the sans face means recomputing the pair: ascent =
  (asc + desc + capHeight) / 2, descent = the remainder.
- **A phone sheet drags by its GRIP only** (the handle + title row,
  `data-sheet-grip`; `useSheetDrag`, rules in `lib/sheetDrag.ts`): down closes,
  up grows it to 92dvh, down again restores it. The body is never a grip — it
  scrolls. A drag-close sets `data-dragged`, which stands the exit animation
  down so the sheet leaves from under the finger. The grip must stay
  UNSELECTABLE (`select-none` + `preventDefault` on its press): with a mouse,
  WebKit turns a press on selected text into a native drag-and-drop that
  steals the pointer, so the drag after one that selected the title never hears
  its release — the iPhone e2e leg is the only place that shows it. The header ✕ is named
  "Close dialog" because footers now say "Close" (never "Cancel", which reads as
  cancelling the booking itself) — specs match the footer one with
  `exact: true`.
- **An open overlay freezes the page: `useScrollLock(open)`**
  (`components/useScrollLock.ts`, counted lock in `lib/scrollLock.ts`).
  `Modal`, `Dropdown`, `ChipSelect`, `DateTimeField`'s calendar and the pill's
  group sheet all take it; a NEW popup must too. It sets `overflow: hidden` on
  `#app-scroll`, never on <body> — the document doesn't scroll, so the old
  body lock was a no-op and every modal let the page slide underneath.
  `PullToRefresh` and `SwipePager` stand down while `isScrollLocked()`, since
  they move the page by hand and overflow doesn't stop them. `.app-scroll`
  reserves its scrollbar gutter so freezing it doesn't shift the page.
- **A closing `Modal` stays mounted for 250ms** (`EXIT_MS`) so it can animate
  out, showing the content it had while open. For that window it is
  `aria-hidden` and `pointer-events-none`, so `getByRole("dialog")` and clicks
  already behave as though it's gone; only a locator by raw text or CSS can
  still find it. Motion curves are `@theme` tokens in globals.css (`ease-out`
  is the STRONG curve app-wide, plus `ease-drawer`); Tailwind 4 scales with the
  `scale` property, so a transition list that names `transform` won't animate
  `active:scale-*`.
- `Button` sets `inline-flex`; adding a `hidden sm:inline-flex` class to it is
  a stylesheet-order coin flip. Hide with a wrapper `<div className="hidden
  sm:block">`.
- Hints/errors live OUTSIDE the `<label>` in `Input`/`Textarea` — inside, they
  become part of the field's accessible name.
- The login page gates its submit buttons on a `ready` flag: pre-hydration
  clicks otherwise do a native GET submit and wipe the form. E2E waits on that
  same "enabled" signal as its hydration marker (`tests/e2e/helpers.ts`).
- Photos are uploaded AFTER their subject row exists (`PhotoUploader` holds
  `File[]`; the page calls `uploadPhotos()` with the new id).
- The Playwright image tag in `docker-compose.yml` must match the pinned
  `@playwright/test` version.
- **The three e2e projects are not all Chromium, and CI has to install the right
  engine for each.** `devices["Desktop Chrome"]` is chromium, but
  `devices["iPad Pro 11"]` and `devices["iPhone 16 Pro"]` are Safari device
  profiles whose `defaultBrowserType` is **webkit**. CI installed only chromium
  for a long time and every ipad/iphone test died with "Executable doesn't exist
  at …/webkit-NNNN/pw_run.sh" — invisible locally, because a dev machine has all
  the engines from its first `playwright install`. Webkit is also the RIGHT
  engine rather than a chore: an iPhone member is on Safari, and a phone-shaped
  Chromium would miss exactly the bugs those legs exist to catch. The e2e job is
  a matrix over the three projects (legs listed in `scripts/test-plan.mjs`; `fail-fast: false`, its own Postgres service
  per leg, artifact names suffixed per leg), so they run in parallel and one
  shape failing still reports the others.
- **The post-flight form's fields are behind an accordion now.** The flight,
  Servicing and Squawks are `CollapsibleSection`s sharing one open-at-a-time
  run with the turn-off card's sections, and a COLLAPSED section renders no
  children at all — so a field finds nothing until its section is opened.
  `openPostflightSection(page, /The flight/)` and `openMeters(page)` (which
  opens Shutdown; the tach box is `shutdownTach(page)`, the start
  `postflightTachStart(page)`) in `tests/e2e/helpers.ts` are the fix, and they
  are idempotent because toggling an already-open section SHUT is the failure
  they exist to prevent.
- Two e2e traps specific to `CheckoutList`. A SECTION header's accessible name
  starts with its number badge and ends with its count ("3 Consumables … 0/6"),
  so `{ name: /^Consumables/ }` matches nothing and a bare `"Consumables"`
  also matches the "Next: Consumables →" affordance — target headers with
  `/Consumables.*\d+\/\d+$/`. An ITEM row is the opposite: anchor it with `^`,
  or the `(i)` beside it ("Why: <label>") matches too.
- `await locator.isVisible()` is a ONE-SHOT check with no auto-wait, so using
  it to decide whether to click something that appears after a React re-render
  silently skips it. That's how a spec walking the preflight card quietly
  missed the 15-item cockpit section and failed 30 seconds later on a sign-off
  button that stayed disabled. Use `await expect(x).toBeVisible()` and then
  click. Better still, don't drive another page's whole UI to set up a
  precondition — `page.request.post` shares the browser's cookies, so a
  signed-off checkout is one API call (see `runway.spec.ts`).
- `getByLabel` matches substrings: "Landings" also hits "Night landings", and
  "Start" hits "Open calendar for Start". Specs use `{ exact: true }`.
- CI lives in `.github/workflows/ci.yml` and materialises `env/test.env`
  itself, since the e2e harness loads that file rather than process env.
- The seed stamps `filedAt` on every flight it creates. Without it the whole
  club's demo history comes back as flights in progress — the column defaults to
  null, and null means "the airplane is still out". The migration backfills the
  same way for a database that predates sessions.
- `prisma/seed.ts`'s `FLIGHT_LOG` is REAL data — N8318B's log transcribed from
  the club's Google Sheet on 8 Aug 2026. Two things in it look like typos and
  are not: the tach doesn't chain at 1489 → 1489.98 or 1499.42 → 1499.49, and
  one row has no date (it's placed by its tach, and says so in its notes).
  Don't "fix" them — a gap in the log is exactly what the app is for. Landings,
  Hobbs, routes and oil are absent from the sheet and are therefore absent
  here; `lastHobbs` is null for the same reason.
- **The seeded ROSTER, by contrast, is fiction, and has to stay that way.** The
  sheet's PIC column names real club members, and demo data has no business
  carrying their names, emails or phone numbers into every dev database and CI
  log — so `MEMBERS` is eight invented people (555-01xx numbers, the block
  reserved for fiction) and the real log rows are attributed to them. The seed
  also DELETES the old real-named accounts (`RETIRED_DEMO_EMAILS`), which
  cascades their demo history away so the guarded blocks rebuild it under the
  invented roster. Everything around `FLIGHT_LOG` — `EARLIER_FLIGHTS` (the year
  before the sheet, chaining exactly into its opening 1488.0),
  `RECENT_FLIGHTS`, the squawks, checkouts, servicing and bookings — is
  invented too, and exists so every tab has something to show.
- The seed deliberately leaves NO squawk at `REVIEWED_GROUNDED`: that value
  stops the whole club with an app-wide banner and a "do not fly" card, and a
  demo database that opens with the airplane down teaches the wrong first
  lesson. It also leaves the admin's `totalTimeHours` null, which is what puts
  them in the tighter "building time" column of the operating rules —
  `operating-rules.spec.ts` asserts exactly that.
- Every seeded member has `tourSeenAt: null`, so `GuidedTour` opens for all of
  them — and its scrim swallows clicks. `signIn` in `tests/e2e/helpers.ts`
  calls `dismissTour` for exactly that reason; without it a spec fails on
  "intercepts pointer events" somewhere unrelated to what it was testing.
- Killing a `docker compose --profile test run` leaves the container up and a
  stale Next dev lock inside the `test-next` volume, so every later run dies
  with "Another next dev server is already running". Clean up with
  `docker ps -aq --filter name=vff-app-vff-app-test | xargs -r docker rm -f`
  then `docker volume rm vff-app_test-next`.
- **Typing an END reading pins the START box beside it** (Quick Log and the
  post-flight form). A start box follows the best reading the page knows of
  until the member edits it — but accepting a prefilled start fires no change
  event, so a reading arriving late (today's preflight, on a slow ramp
  connection) used to swap it AFTER the member had typed the end, and the form
  filed a span nobody saw. The end box's `onChange` now marks its start as
  edited too. Found by the iPhone Quick Log spec, which filed 5.3 hours for a
  0.8-hour flight.
- **Quick Log files a real flight.** The row it writes is the same `Flight` the
  post-flight form writes, bills the same way, advances the meters the same way
  and is corrected from the same modal. What it does NOT write is a checkout —
  no ticks, so no walkaround, so no `turnoffAnswers` and no derived put-away
  flags (the API's body-boolean fallback applies). Worth remembering when
  reading a log full of entries with no cards behind them.
- **A flight can be FILED with a missing tach reading, and that is a third
  state.** `POST /api/flights` still requires `tachEnd` by default — on the
  post-flight form, filing without the number you just read off the panel is
  almost always a slip — but `acknowledgeIncomplete: true` gets past it, the
  same bargain the checkouts route strikes over a half-ticked card. Quick Log
  used to send it (it no longer does: its tach boxes are required), so its button is never disabled by a MISSING number (a
  wrong one — tach end below start — still refuses, because that files a false
  figure rather than an honest gap). The result is FILED with a hole in it,
  which is deliberately not the same as OPEN: `isOpenSession` keys on `filedAt`
  alone, so the airplane doesn't look like it never came back, while
  `isIncompleteEntry`/`missingMeters` are what the log badges ("Needs tach
  end"). The badge is load-bearing rather than cosmetic — an unmeasurable span
  bills NOTHING (`flightCharge` returns null), so an entry nobody can find is
  an entry nobody fixes and money the club never sees. Filling the reading in
  from the log re-bills it, because every write re-runs `syncFlightCharges`.
- **A fuel cost no longer implies a credit.** `fuelCredit` returns null when
  `fuelPaidPersonally` is false, so club-card fills are recorded and bill
  nothing. The field is ABSENT-MEANS-TRUE on `BillableFlight` and on the POST
  body, which keeps every caller predating the toggle billing exactly what it
  billed before — fixtures included. That default is also a TRAP, the same one
  `capabilitiesFor`/`clubMember` has: forget the field and the club credits a
  member for its own fuel, with nothing on screen to say so. It shipped that
  way in the first cut — both `syncFlightCharges` call sites omitted it — and
  an e2e test asserting on the statement is what caught it. `FlightForBilling`
  (the db half, two call sites) therefore REQUIRES the field, so the next
  omission is a compile error rather than a wrong statement.
- **Double-tap zoom is off app-wide, pinch-zoom is not.** `:where(*) {
  touch-action: manipulation }` in globals.css. On every element because the
  property isn't inherited — the browser intersects it only up to the nearest
  scroll container, so a rule on `html` never reached inside `.app-scroll`, a
  modal body or an `overflow-x-auto` table. `:where` keeps it at zero
  specificity so anything needing its own `touch-action` wins. Don't "finish
  the job" with `maximum-scale=1` in the viewport: that kills pinch-zoom too,
  and the e2e phone/tablet specs assert it isn't there.
- **Fields are 16px on a touch screen, 15px on desktop.** iOS Safari (iPad
  too) zooms the page in on focusing any field under 16px and leaves it
  zoomed, and `text-sm` is 15px here — so every field did it. An UNLAYERED
  `@media (pointer: coarse)` rule in globals.css lifts `input/select/textarea`
  carrying `.text-xs`/`.text-sm` to 1rem. Overriding `--text-sm` doesn't work:
  through `@config` the utilities compile to literal sizes. A field that
  inherits a small size from its parent slips past the rule;
  `expectFormsFitTouchScreen` (mobile + ipad specs) is what catches it, along
  with anything drawn wider than the screen, sheets included.
- **The knots on Tools › My plane are this app's arithmetic, not the manual's.**
  (MPH is the big figure, knots the small line under it — `displaySpeed`
  returns `{ primary: MPH, knots }`.)
  The 1958 book is MPH throughout; N8318B's ASI reads knots. Every speed is
  stored in the manual's MPH and converted, and the ROUNDING DIRECTION is a
  safety property — ceilings down, stalls and approach speeds up, ranges
  inward. Don't "tidy" that into `Math.round`, and don't hand-type a knots
  figure into the data: a converted table typed by hand is a table with one
  transposed digit in it. The page shows both units on every figure so the MPH
  can be checked against the book, and says in a banner that the arcs actually
  painted on the dial win over both.
- **The Va and best-glide figures on that page came off the internet and must
  keep saying so.** They are in `FROM_ELSEWHERE`, separately typed from the
  manual's own figures, rendered in their own amber card after everything the
  book does say, each with a "found online" chip, the airframe the number
  actually belongs to, and why it can't simply be adopted. Do not promote one
  into `REFERENCE_SECTIONS` — a borrowed number sitting among the sourced ones
  is a number the club will fly as though it were certified data for this
  airplane.
- EVERY NextAuth cookie is renamed (`lib/authCookies.ts`) — session, CSRF,
  callback URL, and the OAuth round trip's state/PKCE/nonce — because cookies
  are scoped to a host, not a port, and every local app would otherwise share
  NextAuth's default names. Only the session cookie was renamed at first; the
  first Google sign-in on localhost then failed with "State cookie was missing"
  beside another local NextAuth app. A unit test now holds all of them to the
  `vff.` prefix. (Same symptom, different cause: starting a Google sign-in from
  `0.0.0.0:3001` or `127.0.0.1` while `NEXTAUTH_URL` says `localhost:3001` —
  the cookie is on one host and Google returns to the other.) `proxy.ts` must be given the same config — it reads
  the token itself, and with the default name it bounces every signed-in
  member straight back to /login.
