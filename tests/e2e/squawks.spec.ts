// The squawk lifecycle, which is the app's one piece of genuinely safety-
// relevant behaviour.
//
// The shape to protect: a member REPORTS, the Safety Officer RULES. Filing a
// squawk can't ground the airplane by itself (that used to be a severity the
// reporter picked); grounding is a status only `squawk:manage` can set, and it
// has to stop the whole club until it's cleared.
//
// Two things every test here has to respect, both learned the hard way:
//
//   • Titles are prefixed "E2E " so they can't collide with the seeded squawk
//     ("Right brake feels soft"), which `.first()` would otherwise match — and
//     which the seed leaves at REVIEWED_IN_WORK, not New.
//   • The seed is reset once per RUN, not per test, so anything that changes a
//     squawk's status must put it back — otherwise a retry re-runs against an
//     airplane the previous attempt left grounded, and so does every test after
//     it. Each test also files its own uniquely-titled squawk rather than
//     reusing a seeded one.
//   • "Do not fly" appears TWICE on a grounded page — once in the Status
//     layout's card and once in the navbar banner ("…Do not fly until it's
//     signed off"). Assertions here name the role, not the bare text.
import { expect, test, type Page } from "@playwright/test";
import {
  clearCheckoutDrafts,
  gotoTab,
  signIn,
  waitForCheckoutSaved,
} from "./helpers";

/** A seeded member with no admin flag and no office. */
const PLAIN_MEMBER = "alex@vffclub.test";

/**
 * The Status layout's dispatch line, as opposed to the navbar banner. Read on
 * Overview: the Squawks tab doesn't draw it (it would only link to itself).
 */
const doNotFlyCard = (page: Page) =>
  page.getByRole("heading", { name: /Do not fly/ });
const inMaintenanceCard = (page: Page) =>
  page.getByRole("heading", { name: /In maintenance/ });
/** The app-wide banner, which only the navbar renders. */
const groundedBanner = (page: Page) => page.getByText(/is grounded:/);

/** File a squawk from the preflight checkout, the way a member actually does. */
async function fileSquawk(page: Page, title: string) {
  // Start from a clean card. These specs share one database and the checkouts
  // autosave, so an earlier call's ticks are still on the airplane — and a
  // section that is ALREADY complete offers "Clear", not "Check all", so the
  // click below waits 90 seconds for a button that will never appear. Must run
  // before navigating: once the page has loaded it has already seeded React
  // from the stored draft, and clearing storage then changes nothing on screen.
  await clearCheckoutDrafts(page);
  await gotoTab(page, "/preflight", "Preflight");
  await page.getByRole("button", { name: "Report" }).click();
  await page.getByLabel("What's wrong?").fill(title);
  await page.getByRole("button", { name: "Add" }).click();
  await page.getByRole("button", { name: "Check all" }).first().click();
  // Autosave files it: the ticks reach the device instantly and the club's
  // server a couple of seconds later, and the squawk goes up with that first
  // sync. There is no Save button to press any more — so wait for the SERVER
  // to have it, or the caller's next navigation kills the request mid-flight.
  await waitForCheckoutSaved(page);
  await expect
    .poll(
      async () => {
        const res = await page.request.get("/api/squawks?status=open&limit=50");
        const rows = res.ok() ? ((await res.json()) as { title: string }[]) : [];
        return rows.some((s) => s.title === title);
      },
      { timeout: 60_000 }
    )
    .toBe(true);
}

/** The same squawk without the walk, for tests about what happens to it NEXT. */
async function postSquawk(page: Page, title: string) {
  const [aircraft] = await (await page.request.get("/api/aircraft")).json();
  const res = await page.request.post("/api/squawks", { data: { aircraftId: aircraft.id, title } });
  expect(res.ok()).toBe(true);
}

/**
 * The Squawks-tab row for one squawk.
 *
 * Scoped to the named list on purpose: when the airplane is grounded, the
 * Status LAYOUT also renders an <li> per grounded squawk in its "do not fly"
 * card, and a bare `locator("li").first()` matches that one — which has no
 * status picker, so every triage step silently times out.
 */
function rowFor(page: Page, title: string) {
  return page
    .getByRole("list", { name: "Squawks" })
    .getByRole("listitem")
    .filter({ hasText: title })
    .first();
}

/**
 * The status control on one row.
 *
 * It is a chip picker rather than a native <select> (the five statuses are a
 * dispatch decision, and rendering "okay to fly" and "grounded" in identical
 * grey buries that) — so it's a BUTTON that opens a listbox, not a combobox.
 * Named "Status" followed by the current value, which is why this matches on
 * the prefix: the whole point of the control is that the rest of the name
 * changes.
 */
const statusPicker = (row: ReturnType<typeof rowFor>) =>
  row.getByRole("button", { name: /^Status/ });

/** `label` matches the option's visible chip text, e.g. /aircraft grounded/. */
async function setStatus(page: Page, title: string, label: RegExp) {
  await page.goto("/status/squawks");
  const row = rowFor(page, title);
  await expect(row).toBeVisible({ timeout: 60_000 });
  await statusPicker(row).click();
  // Scoped to this row: every open picker on the page renders its own listbox.
  // Waits for the server's answer, not just the click: callers navigate away
  // next, and a `page.goto` aborts a PATCH still in flight.
  const saved = page.waitForResponse(
    (r) => r.url().includes("/api/squawks/") && r.request().method() === "PATCH"
  );
  await row.getByRole("option", { name: label }).click();
  expect((await saved).ok()).toBe(true);
}

test("a member files a squawk as New and cannot triage it", async ({ page }) => {
  await signIn(page, PLAIN_MEMBER);
  await fileSquawk(page, "E2E left tyre wearing unevenly");

  await page.goto("/status/squawks");
  const row = rowFor(page, "E2E left tyre wearing unevenly");
  await expect(row).toBeVisible({ timeout: 60_000 });
  // Filed as New, and this member gets no way to change that. A plain member's
  // row has no status picker, so the badge is the only "New" in it.
  await expect(row.getByText("New")).toBeVisible();
  await expect(page.getByText(/Read-only/)).toBeVisible();
  await expect(statusPicker(row)).toHaveCount(0);

  // The status sits on the RIGHT of the card, where an officer's picker is —
  // its right edge in line with the card's content edge, past the title.
  const status = row.getByTestId("squawk-status");
  const card = await row.boundingBox();
  const box = await status.boundingBox();
  const title = await row.getByText("E2E left tyre wearing unevenly").boundingBox();
  expect(card && box && title).toBeTruthy();
  const cardRight = card!.x + card!.width;
  expect(cardRight - (box!.x + box!.width)).toBeLessThan(24); // the card's padding
  expect(box!.x).toBeGreaterThan(title!.x + title!.width);
});

test("the member's squawk form has no severity picker", async ({ page }) => {
  await signIn(page, PLAIN_MEMBER);
  await gotoTab(page, "/preflight", "Preflight");
  await page.getByRole("button", { name: "Report" }).click();

  await expect(page.getByLabel("Severity")).toHaveCount(0);
  await expect(page.getByText(/The Safety Officer reviews it/)).toBeVisible();
});

test("Overview and Squawks are rail children of Plane Status", async ({ page }) => {
  await signIn(page);
  await gotoTab(page, "/status", "N8318B");

  // Both live in the nav rail under Plane Status, like the checkouts — NOT as
  // tabs drawn inside the page.
  const rail = page.locator("aside");
  await expect(rail.getByRole("link", { name: "Overview" })).toBeVisible();
  await expect(rail.getByRole("link", { name: "Squawks" })).toBeVisible();

  // Overview is the default child. Named by role — "Hours flown" also appears
  // in the chart's screen-reader table caption.
  await expect(page.getByRole("heading", { name: "Hours flown" })).toBeVisible();

  await rail.getByRole("link", { name: "Squawks" }).click();
  await expect(page).toHaveURL(/\/status\/squawks/);
  // The airplane header comes from the shared layout, so it survives the hop.
  await expect(page.getByRole("heading", { name: "N8318B" })).toBeVisible();

  await rail.getByRole("link", { name: "Overview" }).click();
  await expect(page).toHaveURL(/\/status$/);
  await expect(page.getByRole("heading", { name: "Hours flown" })).toBeVisible();
});

test("grounding a squawk stops the club until it is closed", async ({ page }) => {
  // The seeded admin holds every capability, squawk:manage included.
  await signIn(page);
  const title = "E2E vacuum pump failed";
  await postSquawk(page, title);

  // Filing alone must NOT ground the airplane — scoped to this squawk's own
  // row rather than the global banner, so the assertion says what it means
  // even if something else on the airplane is open. Read off the picker's
  // accessible name ("Status New"), which is the current value: the chip in
  // the row's header says the same thing, so matching bare text is ambiguous.
  await page.goto("/status/squawks");
  await expect(statusPicker(rowFor(page, title))).toHaveAccessibleName(
    /^Status\s+New/,
    { timeout: 60_000 }
  );

  try {
    await setStatus(page, title, /aircraft grounded/);
    await gotoTab(page, "/status", "N8318B");
    await expect(doNotFlyCard(page)).toBeVisible({ timeout: 60_000 });

    // The banner is app-wide, not page-local.
    await gotoTab(page, "/reservations", "Reservations");
    await expect(groundedBanner(page)).toBeVisible({ timeout: 60_000 });
  } finally {
    // Always put the airplane back, or every later test inherits a grounding.
    await setStatus(page, title, /^Closed/);
  }

  await gotoTab(page, "/status", "N8318B");
  await expect(doNotFlyCard(page)).toBeHidden({ timeout: 60_000 });
  await expect(groundedBanner(page)).toBeHidden();
});

test("in work reads as maintenance, not as a grounding", async ({ page }) => {
  await signIn(page);
  const title = "E2E nose strut over extended";
  await postSquawk(page, title);

  try {
    await setStatus(page, title, /in work/);

    await gotoTab(page, "/status", "N8318B");
    await expect(inMaintenanceCard(page)).toBeVisible({ timeout: 60_000 });
    // The distinction that matters: the shop has it, but it isn't grounded.
    await expect(doNotFlyCard(page)).toBeHidden();
    await expect(groundedBanner(page)).toBeHidden();

    // Not on the Squawks tab itself, where it would only link to itself.
    await page.goto("/status/squawks");
    await expect(rowFor(page, title)).toBeVisible({ timeout: 60_000 });
    await expect(inMaintenanceCard(page)).toBeHidden();
  } finally {
    await setStatus(page, title, /^Closed/);
  }
});

// Filing one by hand, from the sheet itself.
//
// Every squawk used to arrive attached to a checkout or a flight, which covers
// the fault you find while walking the airplane — but not the one somebody
// notices in the clubhouse, remembers two days later, or is told about over the
// phone. Those had nowhere to go, and a fault with nowhere to go doesn't get
// written down.
test("a squawk can be filed straight from the sheet, and lands as New", async ({
  page,
}) => {
  await signIn(page);
  await page.goto("/status/squawks");

  const title = `E2E clubhouse report ${Date.now()}`;
  // The floating "+" like every other page (Dylan, 2026-12-11): it lives
  // outside <main>, and the page itself carries no add button.
  await expect(
    page.getByRole("main").getByRole("button", { name: "Add a squawk" })
  ).toHaveCount(0);
  await page.getByRole("button", { name: "Add a squawk" }).click();
  await page.getByLabel("What's wrong?").fill(title);
  // `exact` matters: a loose "Add" also matches "Add a squawk" behind the modal.
  await page.getByRole("button", { name: "Add", exact: true }).click();

  const row = rowFor(page, title);
  await expect(row).toBeVisible({ timeout: 60_000 });
  // Reporting is not triaging: it starts at New however it was filed, and the
  // API refuses to read a status off the body at all.
  //
  // Read off the PICKER's accessible name rather than the row's text: an
  // officer's row says "New" twice — once on the badge, once as the chip
  // picker's current value — and a bare text match is a strict-mode violation.
  await expect(statusPicker(row)).toHaveAccessibleName(/New/);
});

// Reporting is open to every member, not just the Safety Officer — the
// capability gates TRIAGE, and a member who can't report a fault is a member
// who flies with it.
test("an ordinary member can file one too, but still cannot triage it", async ({
  page,
}) => {
  await signIn(page, PLAIN_MEMBER);
  await page.goto("/status/squawks");

  const title = `E2E member report ${Date.now()}`;
  await page.getByRole("button", { name: "Add a squawk" }).click();
  await page.getByLabel("What's wrong?").fill(title);
  // `exact` matters: a loose "Add" also matches "Add a squawk" behind the modal.
  await page.getByRole("button", { name: "Add", exact: true }).click();

  const row = rowFor(page, title);
  await expect(row).toBeVisible({ timeout: 60_000 });
  await expect(statusPicker(row)).toHaveCount(0);
});

test("a squawk's details are always shown on a wide screen", async ({ page }) => {
  await signIn(page, PLAIN_MEMBER);
  await page.goto("/status/squawks");
  const main = page.getByRole("main");
  await expect(main.locator("li[id^=squawk-]").first()).toBeVisible({ timeout: 60_000 });
  // Nothing to unfold at desktop width: the description is part of the card.
  await expect(main.getByRole("button", { name: /(show|hide) details$/ })).toHaveCount(0);
});

// The Safety Officer's note: everyone reads it, only the office writes it.
test("the Safety Officer's note is read by everyone and written only by the office", async ({
  page,
}) => {
  // An admin holds squawk:manage, the Safety Officer's power.
  await signIn(page);
  const aircraft = await (await page.request.get("/api/aircraft")).json();
  const title = `E2E note on a squawk ${Date.now()}`;
  const made = await page.request.post("/api/squawks", {
    data: { aircraftId: aircraft[0].id, title },
  });
  expect(made.ok()).toBe(true);
  const { id } = await made.json();

  try {
    await page.goto("/status/squawks");
    const row = rowFor(page, title);
    await expect(row).toBeVisible({ timeout: 60_000 });
    await row.getByRole("button", { name: "Add a Safety Officer's note" }).click();
    await row.getByRole("textbox", { name: "Safety Officer's note" }).fill("Parts on order — fine for local flights.");
    await row.getByRole("button", { name: "Save note" }).click();
    // Saved once the editor closes; its own text would otherwise satisfy
    // the getByText below before the request has landed.
    await expect(row.getByRole("textbox", { name: "Safety Officer's note" })).toHaveCount(0);
    await expect(row.getByText("Parts on order — fine for local flights.")).toBeVisible();

    // A plain member reads it, and gets no way to change it…
    await page.context().clearCookies();
    await signIn(page, PLAIN_MEMBER);
    await page.goto("/status/squawks");
    const theirRow = rowFor(page, title);
    await expect(theirRow.getByText("Parts on order — fine for local flights.")).toBeVisible({
      timeout: 60_000,
    });
    await expect(theirRow.getByRole("button", { name: /note/i })).toHaveCount(0);
    // …and the route refuses them even if they try.
    const refused = await page.request.patch(`/api/squawks/${id}`, { data: { note: "mine now" } });
    expect(refused.status()).toBe(403);

    // The office edits it, then removes it.
    await page.context().clearCookies();
    await signIn(page);
    await page.goto("/status/squawks");
    const officerRow = rowFor(page, title);
    await officerRow.getByRole("button", { name: "Edit the Safety Officer's note" }).click({ timeout: 60_000 });
    await officerRow.getByRole("textbox", { name: "Safety Officer's note" }).fill("Fixed at the annual.");
    await officerRow.getByRole("button", { name: "Save note" }).click();
    // Saved once the editor closes; its own text would otherwise satisfy
    // the getByText below before the request has landed.
    await expect(officerRow.getByRole("textbox", { name: "Safety Officer's note" })).toHaveCount(0);
    await expect(officerRow.getByText("Fixed at the annual.")).toBeVisible();
    await officerRow.getByRole("button", { name: "Edit the Safety Officer's note" }).click();
    await officerRow.getByRole("button", { name: "Remove note" }).click();
    await expect(officerRow.getByRole("button", { name: "Add a Safety Officer's note" })).toBeVisible();
    await expect(officerRow.getByText("Fixed at the annual.")).toHaveCount(0);
  } finally {
    // Close it, so later specs see the airplane as they expect.
    await page.request.patch(`/api/squawks/${id}`, { data: { status: "CLOSED" } });
  }
});

test("an unreviewed squawk puts an amber line on Overview, linking to the squawks", async ({
  page,
}) => {
  await signIn(page);
  const aircraft = await (await page.request.get("/api/aircraft")).json();
  const made = await page.request.post("/api/squawks", {
    data: { aircraftId: aircraft[0].id, title: `E2E unreviewed ${Date.now()}` },
  });
  const { id } = await made.json();
  try {
    await gotoTab(page, "/status", "N8318B");
    // Filed squawks land at NEW — unreviewed — which is amber, not a grounding.
    const line = page.getByRole("heading", { name: /\d+ unreviewed squawks?/ });
    await expect(line).toBeVisible({ timeout: 60_000 });
    await expect(doNotFlyCard(page)).toBeHidden();
    await page.getByRole("main").getByRole("link", { name: "See squawks" }).click();
    await expect(page).toHaveURL(/\/status\/squawks/);
    // …and the Squawks tab doesn't repeat it.
    await expect(line).toBeHidden();
  } finally {
    await page.request.patch(`/api/squawks/${id}`, { data: { status: "CLOSED" } });
  }
});
