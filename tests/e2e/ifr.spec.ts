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
  await expect(card.getByText("19 days left")).toBeVisible();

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
  await expect(card.getByText("19 days left")).toBeVisible();

  // The same error in the air is inside its limit of 6.
  await card.getByRole("link", { name: "VOR log" }).click();
  await expect(page).toHaveURL(/\/status\/vor$/);
  const log = page.getByRole("list", { name: "VOR checks" });
  await expect(log.getByRole("listitem").filter({ hasText: "E2E run-up" })).toContainText("Over 4°");
  await page.getByRole("button", { name: "Log VOR check" }).click();
  await form.getByRole("radio", { name: "Airborne" }).check();
  await form.getByLabel("Error", { exact: true }).fill("5");
  await form.getByLabel("Place", { exact: true }).fill("E2E airborne");
  await form.getByRole("button", { name: "Sign" }).click();
  const airborne = log.getByRole("listitem").filter({ hasText: "E2E airborne" });
  await expect(airborne).toContainText("Pass");
  await expect(page.getByRole("main").getByText("30 days left")).toBeVisible();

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
  await page.goto("/status/vor");
  for (const place of ["E2E airborne", "E2E run-up"]) {
    await log.getByRole("button").filter({ hasText: place }).click();
    await page.getByRole("dialog").getByRole("button", { name: "Delete", exact: true }).click();
    await expect(log.getByText(place)).toHaveCount(0);
  }
  await expect(page.getByRole("main").getByText("19 days left")).toBeVisible();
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
  await expect(page.getByText(/VOR: good through .* · Database: ran out/)).toBeVisible();

  await page.goto("/status");
  await pick(/Current/);
  await expect(card.getByText("Current", { exact: true })).toBeVisible();
});
