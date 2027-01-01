# VFF Flying Club

Reserve the club's Cessna 172, walk its checkouts, and file the flight log —
on a phone at the tiedown or on a laptop at home.

The airplane's three laminated cards are in here as three **checkouts**, each
signed off on its own, in the order a flight actually happens:

| Tab               | What it's for |
| ----------------- | ------------- |
| **Status**        | Overview (meters, fuel/oil, hours flown) and Squawks — the club's squawk sheet, read-only unless you're the Safety Officer |
| **Preflight**     | The preflight card: I'M SAFE, homework, consumables, cockpit, and the walk around the airplane |
| **Startup & Runup** | The in-cockpit card: passengers, before start, pre-lube, start, runup, pre-takeoff, 5 Ps |
| **Post-flight**   | Tach/Hobbs in-out, landings, fuel, oil, and the turn-off checkout — one line of the club log |
| **Tools**         | Weight & balance for this airframe — its own empty weight already in it, checked at takeoff *and* on landing — plus the airplane's own numbers, and Add Fuel for a fill-up with no flight |
| **Flight Log**    | Club view: the airplane's hours, everyone's flights, squawks. Mine: your totals and currency |
| **Reservations**  | Month calendar on desktop; upcoming list + a "+" button on phones |
| **Members**       | The club roster and how to reach people; admins promote other admins here |

Takeoff, climb, cruise and descent are deliberately NOT checkouts: nothing gets
ticked in the air, so they're a read-only card at the foot of the Startup & Runup tab.

Light and dark themes follow the OS by default. On phones the nav collapses to
a floating bottom bar and you can swipe left/right between tabs.

The club's operating rules (**VFF-OR-A**) are built in rather than filed away.
The preflight tab answers the question they exist to answer — *can you fly this
today, solo or with an instructor?* — from your own flight log, then lists the
minimums that come with that answer. Every checkout item has an (i) explaining
what it catches and why. See "Operating rules" below.

## Stack

Next **16** (App Router) · React **19** · TypeScript **6** · Tailwind **4**
(`@tailwindcss/postcss`) · NextAuth 4 (credentials + optional Google) · Prisma
**7** (`prisma-client` generator → `lib/generated/prisma`, imported via
`lib/prisma.ts`) · PostgreSQL · Vitest (unit) · Playwright (e2e) · Docker.

## Getting started

You need Docker. Node on the host is optional — everything runs in containers.

```bash
cp env.example/dev.env  env/dev.env      # env/ is gitignored
cp env.example/test.env env/test.env
docker compose --profile dev up          # → http://localhost:3001
```

That boots Postgres, installs deps, pushes the schema, seeds demo data, and
starts the dev server. Sign in with the seeded admin
(`SEED_ADMIN_EMAIL` / `SEED_ADMIN_PASSWORD`, default
`admin@vffclub.test` / `flyvff123`). The demo members share that password.

Prefer running the app on your host? Start only the database and use npm:

```bash
docker compose --profile dev up -d db-dev
npm install && npm run dev
```

### Commands

- `npm run dev` — dev server (loads `env/dev.env`)
- `npm run typecheck`
- `npm run test:unit` (`vitest run`) · watch: `test:unit:watch`
- `npm run test:e2e` — needs the test db (`docker compose --profile test up -d db-test`)
- `docker compose --profile test up --abort-on-container-exit` — unit + e2e in one shot
- `npm run test:e2e:parallel` — the e2e suite as 3 parallel shards in Docker,
  each with its own database and server (`scripts/e2e-parallel.sh 4` for 4)
- `npm run db:push` · `db:seed` · `db:studio`

`docker compose --profile prod up -d --build` runs the built image against a
persistent database; fill `env/prod.env` first.

> The Playwright image tag in `docker-compose.yml` must match the
> `@playwright/test` version in `package.json` (pinned exactly for that
> reason) — the image only ships the browsers its own version expects.

## Operating rules

`lib/operatingRules.ts` encodes VFF-OR-A as data: both experience columns, the
instructor column, the airports needing a checkout (KAVX, KL35), and the
I'M SAFE / 5 Ps / GUMPS mnemonics. Nothing in the app relaxes a limit — where
the club defers to the FARs it says so, and the printed rule that a lower
personal or FAA minimum always wins is quoted on the page.

**The verdict.** `soloEligibility()` decides whether a member may fly solo or
as PIC today, and says why not when the answer is no:

1. **Which column applies** — over 200 h total *and* 50 h in the last 12 months
   gets the club's standard minimums; anything less gets the tighter set. Total
   time is self-declared on the profile (the club can't see a logbook); the
   recent hours come from this club's flight log.
2. **Are they current** — 3 landings inside that column's window (90 days on
   the standard column, 30 on the tighter one). Night is answered separately
   and counts only full-stop landings.

Failing the currency check doesn't ground anyone: the rules' third column is
"fly with an approved flight instructor", and that's what the app tells them —
along with the exact shortfall ("1 of 3 landings in the last 30 days").

Two honest limits, stated on the page itself: only flights logged in this app
count, so a member who flies elsewhere should talk to the Safety Officer; and
IFR currency is self-assessed, because the log doesn't record approaches.

When the Safety Officer revises the rules, edit that one file and bump
`RULES_REVISION`.

## Continuous integration

`.github/workflows/ci.yml` runs when something lands on `dev`, `staging` or
`main`, and on demand. Feature branches and PRs run nothing, so run the tests
locally before merging. Code that already passed on `dev` isn't tested again on
its way to `staging` and `main`:

- **Typecheck & unit tests** — `tsc --noEmit` then `vitest run`.
- **End-to-end** — a real Postgres service, `prisma db push`, then the full
  Playwright suite across the desktop and both phone projects. The report is
  uploaded as an artifact when something fails.

## Deployment

The app is served by **Vercel**; the Dockerfile is for self-hosting and for the
compose profiles. The two differ in one way that matters: the container runs
`prisma migrate deploy` from its `CMD`, and Vercel never runs a `CMD` at all.

So Vercel's build goes through `scripts/vercel-build.sh` (wired up as the
`vercel-build` npm script, which npm prefers over `build`). It applies
migrations only when `VERCEL_GIT_COMMIT_REF` is `main` or `staging` — the two
branches that own a database — and then runs the ordinary build. A PR preview
builds without touching anyone's schema.

Two things will quietly undo this:

- Setting an explicit **Build Command** in the Vercel project settings. That
  overrides `package.json`, `vercel-build.sh` never runs, and migrations stop
  being applied — with no error, because the build still succeeds.
- Pointing `main` and `staging` at the same database.

`DATABASE_URL` must be set per Vercel environment; `prisma generate` resolves it
eagerly at install time, so an unset one fails the build rather than the deploy.

To check or fix an environment by hand, see the migration gotchas in
`CLAUDE.md` — `migrate status` is the read-only version.

## Setting the club up

1. Sign up. **The first account created becomes the club admin** (a fresh
   install has nobody to grant it).
2. Change the airplane: the seed creates one from `SEED_TAIL_NUMBER`. As an
   admin, open the avatar menu → **Club settings** to edit the tail number,
   model, year, hourly rate, fuel capacity and home base. Renaming keeps the
   airplane's whole history, because everything hangs off its id.
3. Add the rest of the fleet from the same screen. Everything is keyed by
   aircraft, so a second airplane is a row, not a migration. With more than
   one, the navbar's tail-number chip becomes a picker. Sold one? "Retire" it
   — the history stays, the pickers drop it.
4. Hand out admin from the **Members** tab. The club can never be left with
   zero admins, so the last one can't be demoted until someone else is
   promoted.

Admins can also resolve squawks and edit or cancel anyone's booking; members
own only their own rows. Pilot paperwork (medical, flight review, total time)
stays private to each member — the roster shows contact details only.

## Data model (`prisma/schema.prisma`)

- **Aircraft** — tail number, model, rate, fuel capacity, plus `lastTach` /
  `lastHobbs`, which each filed flight advances so the next pilot's post-flight
  form pre-fills.
- **Reservation** — one airplane, one time block. Overlap is rejected by the
  API (`lib/reservations.ts`) rather than a db constraint so the message can
  name who has the airplane. Once an airplane is linked to a Google Calendar
  (below), its reservations are a mirror of that calendar's events.
- **Flight** — the post-flight entry and one line of the log: tach/Hobbs in-out,
  landings, route, fuel, oil, put-away flags. Optionally closes out a
  Reservation (one flight per booking).
- **Squawk** — anything wrong with the airplane, carrying the club's own status
  vocabulary: `New`, `Reviewed — okay to fly`, `Reviewed — in work`,
  `Reviewed — aircraft grounded`, `Closed`. Any member can file one from a
  checkout (it lands as `New`); only the Safety Officer or an admin sets the
  status. `Reviewed — aircraft grounded` puts a red banner across the whole app
  and a "do not fly" card on Plane Status.
- **Checkout** — one run of one of the airplane's cards, `kind` saying which
  (`PREFLIGHT` or `RUNWAY`; the third, `TURNOFF`, is stored on the Flight it
  belongs to). Answers are a `{ itemId: boolean }` JSON map against
  `lib/checkouts.ts`, so editing a card is a code change (bump that checkout's
  `version`), not a migration.
- **Photo** — index row for one image. Bytes live in object storage; served
  through `/api/photos/[id]` behind the session check.

## Photo storage

`STORAGE_DRIVER` picks the backend (`lib/storage/`):

- **`local`** (default) — writes to `STORAGE_LOCAL_DIR` (`storage/photos`).
  Zero config, used by dev and the e2e suite. In production it only survives if
  that path is a persistent volume (the prod compose service mounts one).
- **`s3`** — any S3-compatible bucket: **Cloudflare R2** (recommended),
  AWS S3, Backblaze B2, MinIO. Requests are SigV4-signed with `node:crypto`
  and plain `fetch`, so there's no AWS SDK in the bundle.

**Recommendation: Cloudflare R2.** S3-compatible, no egress fees (this app
streams every image through the server, so egress is the cost that would
actually bite), ~$0.015/GB-month, and a free tier that a flying club will
never exceed. Set up:

1. Cloudflare dashboard → R2 → create a bucket (keep it **private**).
2. Create an R2 API token with Object Read & Write for that bucket.
3. Fill in `env/prod.env`:

   ```
   STORAGE_DRIVER=s3
   S3_BUCKET=vff-photos
   S3_REGION=auto
   S3_ENDPOINT=https://<accountid>.r2.cloudflarestorage.com
   S3_ACCESS_KEY_ID=...
   S3_SECRET_ACCESS_KEY=...
   ```

Nothing else changes: photos are always read back through `/api/photos/[id]`,
which checks the session first, so the bucket never needs to be public and no
signed URLs leak into the client.

## Email

Two things send email:

- The Finance Officer's **Send invoices** (Finances › Club view, on the
  summary card) emails each member their statement for a month, or everything
  they still owe, as a PDF attachment. The email itself has no figures: it
  says what's attached and asks them to Zelle the club account or bring a
  check to the finance officer(s). The PDF totals read Charges − Owed
  (credits) + Paid out (credits the club paid back) − Paid club (charges
  already paid) = Amount due.
- **Filing a squawk** emails every member holding the Safety Officer position
  (or, while nobody does, every admin), with a link straight to it on Plane
  Status › Squawks. The member who filed it isn't mailed, and replies go to
  them. The squawk files whether or not the mail goes; a failure is logged.

Sending goes through [Resend](https://resend.com)'s HTTP API
(`lib/email.ts`, no SDK); without it the invoice window still previews who
would get what and says email isn't set up, and squawks file with no alert.

| Variable | What it is |
| --- | --- |
| `RESEND_API_KEY` | An API key from Resend (Sending access is enough). |
| `EMAIL_FROM` | The sender, e.g. `VFF Flying Club <billing@vardafreeflyers.com>`. Its domain must be verified in Resend. |
| `EMAIL_DRIVER` | Optional. `log` prints each email to the server log instead of sending it, which is what dev and the e2e suite use. |

Replies go to the officer who sent the invoice (`reply_to` is their account
email). Set the two variables on Vercel for `main` and `staging`, then send
yourself a test by choosing only your own name in the window.

## Google Calendar

The club already keeps each airplane's schedule on a Google Calendar (the
"N8318B" calendar). Linking it makes **that calendar the source of truth** for
the Reservations tab:

- Opening the schedule pulls whatever changed in Google first (at most once a
  minute per airplane), so bookings typed straight into Google show up here.
- Booking, editing and cancelling in the app write to Google first. If Google
  refuses, nothing changes in the app either.
- **Cancelling renames the event** to `CANCELLED - <title>` rather than deleting
  it, so the calendar keeps the record. Any event whose title starts with
  "Cancelled" (the club's existing habit) no longer holds the airplane.
  Deleting an event in Google removes the booking.
- Bookings that came from Google are matched to members by the email of the
  Google account that created them. One whose creator has no account here is
  still shown, labelled with its own title. They also skip the app's booking
  limits (12 hours, how far ahead), which only apply to times picked in the app.
- Bookings already in the app from before an airplane is linked stay in the app
  only; they are not copied to Google.

### Environment variables

`GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET` — the same pair the login page's
"Continue with Google" reads, so there is nothing new to add, but **both are
empty out of the box** and calendar sync stays off until they're set (step 1
below creates them). Setting them also turns on "Continue with Google", which
only signs in members who ALREADY have an account with that email — joining
still takes a sign-up code.

Two existing variables matter as well: the redirect is built from
`NEXTAUTH_URL`, and the stored Google token is encrypted with
`NEXTAUTH_SECRET`, so changing that secret means an admin has to reconnect the
calendar.

### Setting it up

1. **Google Cloud console** (console.cloud.google.com), in a project for the
   club:
   - **APIs & Services → Library → Google Calendar API → Enable.**
   - **Credentials → Create credentials → OAuth client ID**, type **Web
     application**. Under **Authorized redirect URIs** add
     `https://<your-domain>/api/calendar/callback` (and
     `http://localhost:3001/api/calendar/callback` for dev). Add
     `…/api/auth/callback/google` too if you want "Continue with Google".
   - Copy the client ID and secret into `GOOGLE_CLIENT_ID` /
     `GOOGLE_CLIENT_SECRET` — in `env/*.env`, and in the Vercel project's
     environment variables for `main` and `staging` — then redeploy.
   - **OAuth consent screen**: add the scopes `calendar.events` and
     `calendar.calendarlist.readonly`, and set the publishing status to
     **In production**. While it's in *Testing*, Google expires refresh tokens
     after **7 days** and the sync silently stops a week later. Google will
     show the admin an "unverified app" warning on the consent screen, which
     is fine for a single club account. (On Google Workspace, set the app to
     *Internal* instead and there's no warning.)
2. **In the app**, as an admin: avatar menu → **Club settings → Google
   Calendar → Connect Google**, and sign in with a Google account that can
   **edit** the airplane's calendar. Only the admin sees this consent screen;
   members sign in exactly as before (the only Google screen a member ever
   sees is the optional one under *Calendar invites* below).
3. Pick each airplane's calendar from the list. The first sync copies the
   whole calendar in; after that, only changes are fetched.

Sync errors are shown under the airplane in Club settings, with a **Sync now**
button. If the connecting account loses access to the calendar, or someone
revokes the app in their Google account, Club settings shows the error and
an admin reconnects.

### Calendar invites (each member's own setting)

Every booking the app writes to Google invites the member who booked it and,
for a lesson, their CFI. On **Profile → Calendar invites** each member can:

- **Switch invites off.** They're taken off the guest list only; the booking
  still shows on the airplane's calendar and in the app. On by default.
- **Choose which calendar they land on.** Google puts an invite on the default
  calendar of the address it was sent to, and a guest can't move an invited
  event, so the choice is an address. "Choose from my calendars" lists the
  member's own Google calendars (a secondary calendar's id is its address);
  the address box underneath covers anything the list can't offer. Blank =
  the account email.

A change applies to each booking **the next time that booking is written**
(made, moved, or edited), which is also when the member is taken off the old
address. Bookings already on a calendar stay where they are until then.

The list is read with the MEMBER's own permission, asked once on Google's
consent screen. It requests `calendar.calendarlist.readonly` only (calendar
names, never events), which Google does not class as sensitive, so members
see no "unverified app" warning and it needs no verification. It comes back
through the same `/api/calendar/callback` redirect, so there's nothing new to
add in Google Cloud.

A member who signs in with **Continue with Google** is asked for the same
calendar-list permission on that sign-in's consent screen, so the picker is
ready the moment they open their profile, with no second trip. (Google shows
that screen once; later sign-ins skip it and the kept permission stays. If
they untick the calendar box, sign-in still works and the picker offers the
button instead.) For tidiness, add `calendar.calendarlist.readonly` to the
OAuth consent screen's declared scopes in Google Cloud; it is non-sensitive,
so declaring it triggers no review.

The profile page has **no Save button**: every field saves itself a moment
after it changes, and the line under the title says Saving… / Saved.

## Personal access keys (Jarvis, or any assistant)

A member can let an assistant of their own read the club through a **personal
access key**, made on **Profile → Personal access keys**. A key sees what its
member sees: the airplanes' status, squawks and maintenance, the next 30 days
of bookings, their own flight log and currency, and their own balance. A key
is **read-only** unless the member ticks **"Also let this key book, change and
cancel my bookings, and file and correct my flights"** when making it; that choice is fixed for the
key's life (make a new key to change it). A key that may write acts as a
plain member, never as an admin or officer, even on an admin's account, and
nothing through a key can pay or change anything else.

- **Club data (admins only):** an admin can also tick **"Also let this key read
  club data"**. That key reads `GET https://<your site>/api/agent/club`: who
  flew each airplane last (pilot and day), every pilot's certificate and
  ratings, and their landings, Hobbs hours and tach hours over the last 90
  days (worked out from the club's filed flights, not the profile), and the
  schedule. Nothing flight-by-flight. Over MCP it also gets `get_last_flown`
  and `get_pilots`. It stops working if its member stops
  being an admin. It's meant for a club officer's own tools.
- **Docs:** `https://<your site>/api-docs.html` is a Swagger page over the
  OpenAPI spec at `/api/openapi` (both public; they describe the shape, never
  the data).
- **As an MCP server:** `POST https://<your site>/api/mcp` with the header
  `Authorization: Bearer vff_…`. Stateless Streamable HTTP, tools only:
  `get_club_snapshot`, `get_aircraft_status`, `get_bookings`,
  `get_my_flying`, `get_my_balance`, plus `book_airplane`, `update_booking`,
  `cancel_booking`, `file_flight` and `update_flight` for a key that may
  write. The writers call the app's own booking, filing and editing routes, so
  the club's booking rules, the conflict check, the Google Calendar write and
  the bill are exactly what the app does. The two update tools change only
  what they name (a booking's times, type, CFI or notes; a log entry's meters,
  landings, route, fuel, notes or write-up), and only the member's own.
  Times are club time (`"2026-11-14T09:00"`). For the Claude Agent SDK, for
  example:

  ```ts
  mcpServers: {
    vff: {
      type: "http",
      url: "https://www.vardafreeflyers.com/api/mcp",
      headers: { Authorization: `Bearer ${process.env.VFF_ACCESS_KEY}` },
    },
  }
  ```

- **As one HTTP call:** `GET /api/agent` with the same header returns the
  whole snapshot as JSON.

The key is shown once when it's made; the server keeps only its SHA-256, and
no part of it is shown again. Revoking it on the profile stops it on the next
request. A browser session is not accepted on `/api/agent` or `/api/mcp`; a
write key is also accepted by `POST /api/reservations`,
`DELETE /api/reservations/[id]` and `POST /api/flights`. Nothing to configure:
no environment variables.

## Gotchas

- Reservation times are stored as UTC instants and rendered in the server's
  zone — set `APP_TZ` (Vercel reserves `TZ`; `instrumentation.ts` copies it
  across at startup). Keep the app and db containers on the same zone.
- The Prisma client is **generated into the repo** (`lib/generated/prisma`).
  After schema changes, regenerate; import from `@/lib/prisma`, never
  `@prisma/client`. `prisma generate` runs on `postinstall` and needs
  `DATABASE_URL` in the environment.
- `tests/e2e/global-setup.ts` force-resets and reseeds the test database on
  every e2e run.
- Two display utilities on one element (`inline-flex` from `Button` plus a
  `hidden` class) are decided by stylesheet order, not by you — hide with a
  wrapper element instead.
