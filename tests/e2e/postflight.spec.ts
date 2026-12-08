// The post-flight form: the entry a member fills in standing at the tail.
//
// Two things get covered here that nothing else does. First, the form SURVIVES
// being left — it autosaves to the device, which it did not used to, and the
// bug that prompted it was a member walking away to push the airplane back and
// returning to a blank form. Second, the meter card FILLS ITSELF from the
// turn-off checkout above it, so the readings are typed once rather than twice.
//
// Filing a flight lives in preflight.spec.ts, with the rest of the "does it
// reach the log" story.
import { expect, test } from "@playwright/test";
import {
  clearCheckoutDrafts,
  gotoTab,
  openMeters,
  openPostflightSection,
  signIn,
  postflightTachStart,
  shutdownTach,
} from "./helpers";


test.beforeEach(async ({ page }) => {
  await signIn(page);
  // The form autosaves to the device now, so without this each spec inherits
  // the last one's half-filled entry. See the helper.
  await clearCheckoutDrafts(page);
});

test("the entry survives leaving the page and coming back", async ({ page }) => {
  await gotoTab(page, "/postflight", "Post-flight");
  const main = page.getByRole("main");

  // An untouched form says what WILL happen and offers nothing to reset —
  // there is nothing yet to throw away.
  await expect(main.getByText(/saves itself on this device/i)).toBeVisible();
  await expect(main.getByRole("button", { name: "Reset" })).toHaveCount(0);

  // The form's groups are collapsible sections in the same accordion as the
  // turn-off card now, so each has to be opened before its fields exist.
  await openMeters(page);
  const tachStart = await postflightTachStart(page);
  // Compared as a number's spelling: the card stores 1594.0 as 1594.
  const end = String(Number((Number(tachStart) + 1.3).toFixed(1)));
  await shutdownTach(page).fill(end);
  await openPostflightSection(page, /The flight/);
  // Landed at is the route now (there's no separate box); it sets the count.
  await page.getByLabel("Landed at").fill("KTOA, KCMA, KCMA, KTOA");
  await expect(page.getByLabel("Landings", { exact: true })).toHaveValue("4");

  // Saved on the device, and it says so rather than implying a sync it can't
  // do — this form has no server row to sync to until it's filed.
  await expect(main.getByRole("status")).toHaveText(/on this device/, {
    timeout: 30_000,
  });

  // Walk away — a real navigation, not a reload — and come back.
  await gotoTab(page, "/log", "Flight log");
  await gotoTab(page, "/postflight", "Post-flight");

  await openMeters(page);
  await expect(shutdownTach(page)).toHaveValue(end);
  await openPostflightSection(page, /The flight/);
  await expect(page.getByLabel("Landings", { exact: true })).toHaveValue("4");
  await expect(page.getByLabel("Landed at")).toHaveValue("KTOA, KCMA, KCMA, KTOA");
  // …and the form SAYS why it's already filled in, rather than leaving the
  // member wondering whose numbers these are.
  await expect(main.getByRole("status")).toHaveText(/Picking up where you left off/);
});

test("resetting the entry clears it, and it stays cleared", async ({ page }) => {
  await gotoTab(page, "/postflight", "Post-flight");
  const main = page.getByRole("main");

  await openPostflightSection(page, /The flight/);
  await page.getByLabel("Landed at").fill("KSMO");
  await expect(main.getByRole("status")).toBeVisible({ timeout: 30_000 });

  await main.getByRole("button", { name: "Reset" }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByText(/can't be undone/i)).toBeVisible();
  await dialog.getByRole("button", { name: "Reset entry" }).click();
  await expect(dialog).toBeHidden();

  await openPostflightSection(page, /The flight/);
  await expect(page.getByLabel("Landed at")).toHaveValue("");

  // And it stays gone: a reset that only cleared the screen would come back
  // from the device on the next visit.
  await gotoTab(page, "/log", "Flight log");
  await gotoTab(page, "/postflight", "Post-flight");
  await openPostflightSection(page, /The flight/);
  await expect(page.getByLabel("Landed at")).toHaveValue("");
  await expect(main.getByText(/saves itself on this device/i)).toBeVisible();
});

// The readings are on the panel in front of you once, so they get typed once:
// on the turn-off card's Shutdown item (Dylan, 2026-12-07 — no separate meter
// group). The start the entry will file sits under the box, with the hours.
test("the shutdown tach is the end reading, with the start and hours under it", async ({
  page,
}) => {
  await gotoTab(page, "/postflight", "Post-flight");
  const main = page.getByRole("main");
  await expect(main.locator("button[aria-expanded]").filter({ hasText: /Meter readings/ })).toHaveCount(0);

  await openMeters(page);
  const tachStart = await postflightTachStart(page);
  await shutdownTach(page).fill((Number(tachStart) + 2.1).toFixed(1));
  await expect(main.getByText(/^Start [\d.]+ · .* · 2\.1 hr$/)).toBeVisible();

  // A reading below the start is refused before it can be filed.
  await shutdownTach(page).fill((Number(tachStart) - 5).toFixed(1));
  await expect(main.getByText(/lower than tach start/)).toBeVisible();
  await expect(main.getByRole("button", { name: "File" })).toBeDisabled();
});
