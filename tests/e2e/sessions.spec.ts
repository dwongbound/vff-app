// One flight, one log entry — from the preflight card to the post-flight form.
//
// NAMED TO SORT AFTER `runway.spec.ts`, and that is load-bearing rather than
// cosmetic. Playwright runs the suite serially against ONE database, in
// filename order. This file signs off a preflight card, and a sign-off is
// permanent by design — `DELETE /api/checkouts/[id]` refuses a completed run,
// because it is the airplane's record of what was walked and by whom — so
// there is no cleanup that can undo it. Meanwhile `runway.spec.ts` has a test
// whose whole subject is what the runway card says when the airplane has NOT
// been walked today, and the page asks that question of the AIRPLANE
// (`?kind=PREFLIGHT`, no `mine=1`): any member's walk counts, so running this
// file as a different pilot doesn't help either. The two are simply
// incompatible on a shared database unless this one goes second.
// Anything else that completes a preflight belongs after `runway.spec.ts` too.
//
// The behaviour under test is that a checkout WRITES TO THE FLIGHT LOG. Signing
// off the preflight opens the log entry with the meters that walk read; the
// runway card joins the same entry; the post-flight form finishes it. What
// must never happen is three records of one flight, or two.
//
// Driven through the API for the walking of the cards and through the UI for
// the parts a member actually reads, which is the split runway.spec.ts already
// uses: `page.request` shares the browser's cookies, so a signed-off checkout
// is one call rather than forty clicks, and the clicks are spent on the screens
// this feature changed.
import { expect, test, type Page } from "@playwright/test";
import {
  clearCheckoutDrafts,
  clearOpenSessions,
  gotoTab,
  openMeters,
  signIn,
  fillLandedAt,
  postflightTachStart,
  shutdownTach,
} from "./helpers";

/**
 * Flown by Sam, an ordinary flying member, rather than by the admin every other
 * spec signs in as.
 *
 * Not for isolation — the file-order note above is what keeps this spec out of
 * `runway.spec.ts`'s way, and no choice of member would have. It's for
 * COVERAGE: admins hold every capability implicitly (lib/positions.ts), so a
 * feature exercised only as the admin has never been shown to work for the
 * people who actually use it. Sam has no office that matters here.
 */
const PILOT = "sam@vffclub.test";

interface Aircraft {
  id: string;
  tailNumber: string;
  lastTach: number | null;
}

async function fleet(page: Page): Promise<Aircraft> {
  const res = await page.request.get("/api/aircraft");
  const [first] = (await res.json()) as Aircraft[];
  return first;
}

/** My open session, or null. The same query the post-flight form makes. */
async function openSession(page: Page) {
  const res = await page.request.get("/api/flights?mine=1&open=1&limit=1");
  const rows = (await res.json()) as {
    id: string;
    tachStart: number | null;
    startedAt: string | null;
  }[];
  return rows[0] ?? null;
}

/** An ISO instant as the club's wall clock, "HH:mm" — how the cards write times. */
function clubClock(iso: string | null): string | null {
  if (iso == null) return null;
  return new Date(iso).toLocaleTimeString("en-GB", {
    timeZone: "America/Los_Angeles",
    hour: "2-digit",
    minute: "2-digit",
  });
}

/**
 * Sign off a card with every item ticked, and the readings given.
 *
 * `acknowledgeIncomplete` is passed because a card posted straight to the API
 * has no modal to confirm in — the values here are what the walk recorded, not
 * a claim that every box was ticked.
 */
async function completeCard(
  page: Page,
  aircraftId: string,
  kind: "PREFLIGHT" | "RUNWAY",
  values: Record<string, number | string>
) {
  const res = await page.request.post("/api/checkouts", {
    data: {
      aircraftId,
      kind,
      answers: {},
      values,
      complete: true,
      acknowledgeIncomplete: true,
    },
  });
  expect(res.ok()).toBeTruthy();
  return (await res.json()) as { id: string; flightId: string | null };
}

test.beforeEach(async ({ page }) => {
  await signIn(page, PILOT);
  await clearCheckoutDrafts(page);
});

test("the preflight opens the log entry and the post-flight form finishes it", async ({
  page,
}) => {
  const aircraft = await fleet(page);
  const tachStart = Number(((aircraft.lastTach ?? 1000) + 0.1).toFixed(2));

  // Nothing of mine is out.
  expect(await openSession(page)).toBeNull();

  // The walk. Its meter line is what opens the entry.
  const preflight = await completeCard(page, aircraft.id, "PREFLIGHT", {
    "cockpit.meters.tach": tachStart,
    "cockpit.time.at": "09:15",
  });
  expect(preflight.flightId).not.toBeNull();

  const session = await openSession(page);
  expect(session).not.toBeNull();
  expect(session!.id).toBe(preflight.flightId);
  expect(session!.tachStart).toBe(tachStart);

  // The runway card joins THAT entry rather than opening another.
  const runway = await completeCard(page, aircraft.id, "RUNWAY", {
    "starting.timer.at": "09:41",
  });
  expect(runway.flightId).toBe(preflight.flightId);

  // The out time stays the walk's 09:15: the runway card's 09:41 only fills a
  // blank (Dylan, 2026-12-02 — signed after landing, it used to replace it).
  const joined = await openSession(page);
  expect(clubClock(joined!.startedAt)).toBe("09:15");

  // The log shows it as unfinished, with no hours claimed for it.
  await gotoTab(page, "/log", "Flight log");
  const main = page.getByRole("main");
  await page.getByRole("button", { name: "Mine", exact: true }).click();
  await expect(main.getByText("In progress").first()).toBeVisible({
    timeout: 60_000,
  });

  // And the post-flight form knows it's here to finish something.
  await gotoTab(page, "/postflight", "Post-flight");
  await expect(main.getByText(/Closing out the flight you opened/)).toBeVisible();

  // The start opens where the last FILED flight left the airplane, not at the
  // walk's reading (Dylan, 2026-12-02), and says so.
  // (Shown under the Shutdown section's Tach box — there's no start box.)
  await openMeters(page);
  const filedStart = await postflightTachStart(page);
  expect(Number(filedStart)).toBeGreaterThanOrEqual(aircraft.lastTach ?? 0);
  await expect(page.getByText(/from the last filed flight/)).toBeVisible();

  // 1.4 rather than a rounder figure on purpose: `photos.spec.ts` finds its own
  // freshly filed entry by looking for a row reading 1.2, and a second 1.2-hour
  // flight sitting above it in the log breaks that spec rather than this one.
  // The suite shares one database, so an hours figure is effectively a name.
  const tachEnd = Number((Number(filedStart) + 1.4).toFixed(2));
  await shutdownTach(page).fill(String(tachEnd));
  await fillLandedAt(page);
  await page.getByRole("button", { name: "File" }).click();
  await expect(page.getByText(/Filed 1.4 hours/)).toBeVisible({ timeout: 60_000 });

  // One row, not two: the session is closed and nothing of mine is open.
  expect(await openSession(page)).toBeNull();
  const filed = await page.request.get(`/api/flights/${preflight.flightId}`);
  const entry = (await filed.json()) as {
    filedAt: string | null;
    tachStart: number;
    tachEnd: number;
  };
  expect(entry.filedAt).not.toBeNull();
  expect(entry.tachStart).toBe(Number(filedStart));
  expect(entry.tachEnd).toBe(tachEnd);
});

test("the runway card opens an entry on its own when the preflight was skipped", async ({
  page,
}) => {
  const aircraft = await fleet(page);

  const runway = await completeCard(page, aircraft.id, "RUNWAY", {
    "starting.timer.at": "14:02",
  });
  expect(runway.flightId).not.toBeNull();

  const session = await openSession(page);
  expect(session!.id).toBe(runway.flightId);
  // No preflight walked, so no start meters — which is exactly what the log
  // should say rather than borrowing the airplane's last reading.
  expect(session!.tachStart).toBeNull();
});

test("a flight can be closed out with no start reading at all", async ({ page }) => {
  await clearOpenSessions(page);
  const aircraft = await fleet(page);
  const end = Number(((aircraft.lastTach ?? 1000) + 2).toFixed(2));

  // On Quick Log: the post-flight form has no start box any more (its start
  // is always the prefilled one), so this is where a member says they don't
  // know where the flight began — by clearing the prefilled start.
  await page.goto("/quick-log");
  const main = page.getByRole("main");
  const start = main.getByLabel("Tach start", { exact: true });
  await expect(start).not.toHaveValue("", { timeout: 60_000 });
  await start.fill("");
  await main.getByLabel("Tach end", { exact: true }).fill(String(end));
  await main.getByLabel("Landed at", { exact: true }).fill("KTOA");
  await main.getByRole("button", { name: "File", exact: true }).click();
  await Promise.all([
    page.waitForResponse(
      (r) => r.url().endsWith("/api/flights") && r.request().method() === "POST"
    ),
    page.getByRole("dialog").getByRole("button", { name: "File anyway" }).click(),
  ]);

  // It's in the log, as a row with a gap rather than as no row.
  //
  // Found by its END reading rather than by position: other specs file flights
  // dated today too, and `flownOn` for this one is local MIDDAY (the date
  // input's convention) while an API-filed flight carries the actual clock —
  // so "the newest row" is whichever spec ran last, not this one.
  const res = await page.request.get("/api/flights?mine=1&limit=50");
  const rows = (await res.json()) as {
    tachStart: number | null;
    tachEnd: number | null;
    filedAt: string | null;
  }[];
  const filed = rows.find((f) => f.tachEnd === end);
  expect(filed).toBeDefined();
  expect(filed!.tachStart).toBeNull();
  expect(filed!.filedAt).not.toBeNull();
});

test("a pilot writes up their own flight, and it survives a reload", async ({
  page,
}) => {
  await clearOpenSessions(page);
  const aircraft = await fleet(page);
  const tachStart = Number(((aircraft.lastTach ?? 1000) + 0.1).toFixed(2));

  // A field nothing else in the suite flies to, so the row can be picked out of
  // the log by name. Position won't do it — several specs file flights dated
  // today, and which one sorts first depends on which ran last.
  const MARKER = "KWJF";
  const filed = await page.request.post("/api/flights", {
    data: {
      aircraftId: aircraft.id,
      flownOn: new Date().toISOString(),
      tachStart,
      tachEnd: Number((tachStart + 1).toFixed(2)),
      landings: 1,
      departure: "KTOA",
      arrival: MARKER,
      notes: "Write-up spec.",
    },
  });
  expect(filed.ok()).toBeTruthy();
  const flightId = (await filed.json()).id as string;

  // Clicking the row is how a member gets here, and the row opening the entry
  // is part of what's being relied on.
  await gotoTab(page, "/log", "Flight log");
  const main = page.getByRole("main");
  await main.getByRole("button").filter({ hasText: MARKER }).first().click();
  const dialog = page.getByRole("dialog");
  await expect(dialog).toBeVisible({ timeout: 60_000 });

  await dialog.getByRole("button", { name: "Edit" }).click();
  const log = dialog.getByLabel("Log", { exact: true });
  await log.fill("Steep turns and stalls.\n\n- Left turn was better\n- Watch the ball");
  await dialog.getByRole("button", { name: "Save" }).click();

  // A successful Save closes the modal, so open the entry again to read it.
  await expect(dialog).toBeHidden({ timeout: 60_000 });
  await main.getByRole("button").filter({ hasText: MARKER }).first().click();
  await expect(dialog).toBeVisible({ timeout: 60_000 });

  // Rendered, not shown as markup: the bullets are a real list.
  await expect(dialog.getByRole("listitem").first()).toBeVisible({ timeout: 60_000 });
  await expect(dialog.getByText("Left turn was better")).toBeVisible();

  // And it's on the entry, not just on the screen.
  const reread = await page.request.get(`/api/flights/${flightId}`);
  expect((await reread.json()).logEntry).toContain("Left turn was better");
});

test("an unfinished flight is one tap from wherever the member is", async ({ page }) => {
  await clearOpenSessions(page);
  const aircraft = await fleet(page);
  await completeCard(page, aircraft.id, "PREFLIGHT", {
    "cockpit.meters.tach": Number(((aircraft.lastTach ?? 1000) + 0.1).toFixed(2)),
    "cockpit.time.at": "10:05",
  });

  // Anywhere else in the app, the banner points at the next card. It lives in
  // the top bar, not in <main>, so it's found on the page.
  await gotoTab(page, "/reservations", "Reservations");
  const banner = page.getByRole("link", { name: /is out with you/ });
  await expect(banner).toContainText(aircraft.tailNumber, { timeout: 60_000 });
  await expect(banner).toContainText("continue: runway card");
  await banner.click();
  await expect(page).toHaveURL(/\/runway$/);
  // Not drawn on the page it links to.
  await expect(banner).toHaveCount(0);

  // Runway card done: what's left is filing it, on the form that says it's
  // closing out this flight rather than starting another.
  await completeCard(page, aircraft.id, "RUNWAY", { "starting.timer.at": "10:31" });
  await gotoTab(page, "/log", "Flight log");
  await expect(banner).toContainText("continue: finish and file it", { timeout: 60_000 });
  await banner.click();
  await expect(page).toHaveURL(/\/postflight$/);
  await expect(page.getByRole("main").getByText(/Closing out the flight you opened/)).toBeVisible({
    timeout: 60_000,
  });

  // Once the entry is no longer open, the banner goes with it — and left open,
  // it would sit over every later spec's pages.
  await clearOpenSessions(page);
  await gotoTab(page, "/log", "Flight log");
  await expect(banner).toHaveCount(0);
});

test("an OLD flight that was never closed still gets a banner, which opens it in the log", async ({
  page,
}) => {
  await clearOpenSessions(page);
  const aircraft = await fleet(page);
  // A real walk's readings: the W&B tool reads fuel and oil off the last few
  // preflights, and tools.spec expects a part-full dip and an oil reading.
  const card = await completeCard(page, aircraft.id, "PREFLIGHT", {
    "cockpit.meters.tach": Number(((aircraft.lastTach ?? 1000) + 0.1).toFixed(2)),
    "cockpit.time.at": "09:00",
    "consumables.dip.left": 10,
    "consumables.dip.right": 9.5,
    "consumables.oil.qts": 6,
  });
  expect(card.flightId).toBeTruthy();

  // A session opened three days ago, without waiting three days: the real
  // answer, with its opening moved back past the 24-hour window.
  const threeDaysAgo = new Date(Date.now() - 3 * 24 * 3_600_000).toISOString();
  await page.route("**/api/flights/active", async (route) => {
    const res = await route.fetch();
    const body = (await res.json()) as { flight: { openedAt: string } | null };
    if (body.flight) body.flight.openedAt = threeDaysAgo;
    await route.fulfill({ response: res, json: body });
  });

  try {
    // On any page — the cards' own pages included, since they can't finish it.
    await gotoTab(page, "/reservations", "Reservations");
    const banner = page.getByRole("link", { name: /isn't closed out/ });
    await expect(banner).toContainText(aircraft.tailNumber, { timeout: 60_000 });
    await expect(banner).toContainText("close it out");
    await expect(page.getByRole("link", { name: /is out with you/ })).toHaveCount(0);

    // It opens that entry in the log, where "File this flight" closes it.
    await banner.click();
    await expect(page).toHaveURL(/\/log$/, { timeout: 60_000 });
    const dialog = page.getByRole("dialog");
    await expect(dialog).toBeVisible({ timeout: 60_000 });
    await expect(dialog).toContainText(/In progress/);
  } finally {
    await page.unroute("**/api/flights/active");
    await clearOpenSessions(page);
  }
});

test("Mine totals are all time; the club's are this month", async ({ page }) => {
  await gotoTab(page, "/log", "Flight log");
  const main = page.getByRole("main");
  // Opens on Mine.
  await expect(main.getByText("Total hours", { exact: true })).toBeVisible({ timeout: 60_000 });
  await expect(main.getByText("Total flights", { exact: true })).toBeVisible();
  await expect(main.getByText("Total landings", { exact: true })).toBeVisible();
  await main.getByRole("button", { name: "Club", exact: true }).click();
  await expect(main.getByText("Hours / month", { exact: true })).toBeVisible();
  await expect(main.getByText("Total hours", { exact: true })).toHaveCount(0);
});
