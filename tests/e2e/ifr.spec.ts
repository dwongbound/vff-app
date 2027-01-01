import { expect, test } from "@playwright/test";
import { signIn } from "./helpers";

// The IFR card on Plane Status and the VOR log behind it. Seeded with a check
// 11 days old (19 days left) and the current database cycle.
//
// Cast (prisma/seed.ts): alex@ is a plain member, sam@ another who isn't an admin.
const ALEX = "alex@vffclub.test";
const SAM = "sam@vffclub.test";

test("a member signs a VOR check, and one over the limit doesn't count", async ({ page }) => {
  await signIn(page, ALEX);
  await page.goto("/status");
  const card = page.getByTestId("ifr-card");
  await expect(card.getByText("Current", { exact: true })).toBeVisible();
  // By its meter: some days the database has 19 days left too.
  const vor = card.getByRole("meter", { name: "VOR check: 19 days left" });
  await expect(vor).toBeVisible();

  // Pressing Sign on an empty form says what's missing, at the box.
  await card.getByRole("button", { name: "Log check" }).click();
  const form = page.getByRole("dialog");
  await form.getByRole("button", { name: "Sign" }).click();
  await expect(form.getByText("How many degrees?")).toBeVisible();
  await expect(form.getByText("Where was it checked?")).toBeVisible();

  // 5 degrees on the ground is over: kept on the log, but the clock stands.
  await form.getByLabel("Error", { exact: true }).fill("5");
  await expect(form.getByText("Over the 4° limit")).toBeVisible();
  await form.getByLabel("Place", { exact: true }).fill("E2E run-up");
  await form.getByRole("button", { name: "Sign" }).click();
  await expect(form).toHaveCount(0);
  await expect(vor).toBeVisible();

  // The same error in the air is inside its limit of 6.
  // The log is a drawer over the Overview, not a page of its own.
  const openLog = () => card.getByRole("button", { name: "VOR log" }).click();
  await openLog();
  await expect(page).toHaveURL(/\/status$/);
  const drawer = page.getByRole("dialog", { name: "VOR log" });
  const log = drawer.getByRole("list", { name: "VOR checks" });
  await expect(log.getByRole("listitem").filter({ hasText: "E2E run-up" })).toContainText("Over 4°");
  await drawer.getByRole("button", { name: "Log check" }).click();
  const check = page.getByRole("dialog", { name: "Log VOR check" });
  // Escape closes the form on top and leaves the drawer.
  await page.keyboard.press("Escape");
  await expect(check).toHaveCount(0);
  await expect(drawer).toBeVisible();
  await drawer.getByRole("button", { name: "Log check" }).click();
  await check.getByRole("radio", { name: "Airborne" }).check();
  await check.getByLabel("Error", { exact: true }).fill("5");
  await check.getByLabel("Place", { exact: true }).fill("E2E airborne");
  await check.getByRole("button", { name: "Sign" }).click();
  const airborne = log.getByRole("listitem").filter({ hasText: "E2E airborne" });
  await expect(airborne).toContainText("Pass");
  await expect(drawer.getByText("30 days left")).toBeVisible();

  // Nobody else can take it off; whoever signed it can.
  const rows = await page.request
    .get("/api/aircraft")
    .then((r) => r.json())
    .then(([a]) => page.request.get(`/api/vor-checks?aircraftId=${a.id}`))
    .then((r) => r.json());
  const mine = rows.filter((c: { place: string }) => c.place.startsWith("E2E"));
  expect(mine).toHaveLength(2);
  await signIn(page, SAM);
  expect((await page.request.delete(`/api/vor-checks/${mine[0].id}`)).status()).toBe(403);

  await signIn(page, ALEX);
  await page.goto("/status");
  await openLog();
  for (const place of ["E2E airborne", "E2E run-up"]) {
    await log.getByRole("button").filter({ hasText: place }).click();
    await page
      .getByRole("dialog", { name: "Delete VOR check" })
      .getByRole("button", { name: "Delete", exact: true })
      .click();
    await expect(log.getByText(place)).toHaveCount(0);
  }
  await expect(drawer.getByText("19 days left")).toBeVisible();
});

test("recording an old database makes the airplane not current, on the card and the preflight", async ({
  page,
}) => {
  await signIn(page, ALEX);
  await page.goto("/status");
  const card = page.getByTestId("ifr-card");
  const pick = async (which: RegExp) => {
    await card.getByRole("button", { name: "Update" }).click();
    const dialog = page.getByRole("dialog");
    await dialog.getByRole("radio", { name: which }).check();
    await dialog.getByRole("button", { name: "Save" }).click();
    // Gone from the page, not just hidden: while it animates out, its "Current"
    // option is a second match for the card's badge.
    await expect(card.locator("fieldset")).toHaveCount(0);
  };

  await pick(/Expired/);
  await expect(card.getByText("Not current")).toBeVisible();
  // Never a grounding: it still flies VFR.
  await expect(page.getByRole("main").getByText("Airworthy")).toBeVisible();

  await page.goto("/preflight");
  await page.getByRole("button", { name: /Consumables.*\d+\/\d+$/ }).click();
  // The app answers the line: blank while either has run out, ticked once both
  // are current, and never the pilot's to tap.
  const line = page.getByRole("button", { name: /^IFR only/ });
  await expect(page.getByText(/VOR: good through .* · Database: ran out/)).toBeVisible();
  await expect(line).toBeDisabled();
  await expect(line).toHaveAttribute("aria-pressed", "false");

  await page.goto("/status");
  await pick(/Current/);
  await expect(card.getByText("Current", { exact: true })).toBeVisible();

  await page.goto("/preflight");
  await page.getByRole("button", { name: /Consumables.*\d+\/\d+$/ }).click();
  await expect(line).toHaveAttribute("aria-pressed", "true");
  await expect(line).toBeDisabled();
});
