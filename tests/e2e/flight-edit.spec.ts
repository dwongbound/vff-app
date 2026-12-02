// Correcting a flight-log entry from the detail modal.
//
// The point of the feature is that a correction is made while LOOKING at the
// thing that's wrong, so the test drives it the same way: open an entry, press
// Edit, change a number, press Save, and check the club's record moved — both
// on screen and in the books, because a corrected tach re-bills the flight.
import { expect, test } from "@playwright/test";
import { clearOpenSessions, gotoTab, signIn } from "./helpers";

/** File a flight of our own to correct, and hand back its id. */
async function seedFlight(page: import("@playwright/test").Page) {
  const fleet = await page.request.get("/api/aircraft");
  const [aircraft] = (await fleet.json()) as { id: string; lastTach: number }[];
  const tachStart = aircraft.lastTach;
  const res = await page.request.post("/api/flights", {
    data: {
      aircraftId: aircraft.id,
      flownOn: new Date().toISOString(),
      tachStart,
      tachEnd: Number((tachStart + 1).toFixed(2)),
      landings: 1,
      departure: "KTOA",
      arrival: "KTOA",
    },
  });
  expect(res.ok()).toBe(true);
  return (await res.json()) as { id: string; tachStart: number; tachEnd: number };
}

test.beforeEach(async ({ page }) => {
  await signIn(page);
  // An earlier spec's preflight walk leaves an open session, and POSTing a
  // flight would FINISH that one rather than file a new row. See the helper.
  await clearOpenSessions(page);
});

test("a member can correct their own entry, and the log says it was edited", async ({
  page,
}) => {
  const flight = await seedFlight(page);

  await gotoTab(page, "/log", "Flight log");
  // The newest entry is ours — the log opens on Mine and sorts newest first.
  await page.getByRole("main").getByRole("button").filter({ hasText: "KTOA" }).first().click();

  const modal = page.getByRole("dialog");
  await expect(modal.getByText("never edited")).toBeVisible();

  await modal.getByRole("button", { name: "Edit" }).click();

  // Every field is live now, and Edit has become Save.
  const landings = modal.getByLabel("Landings", { exact: true });
  await expect(landings).toBeVisible();
  await landings.fill("3");
  await expect(modal.getByRole("button", { name: "Edit" })).toHaveCount(0);
  await modal.getByRole("button", { name: "Save" }).click();

  // Save is the end of the correction: the modal closes rather than dropping
  // the member back onto the record they just changed.
  await expect(modal).toHaveCount(0, { timeout: 60_000 });

  // Reopened, it shows the correction stamped as edited. The stamp is what an
  // instructor's signature gets compared against, so it matters that saving
  // sets it.
  await page.getByRole("main").getByRole("button").filter({ hasText: "KTOA" }).first().click();
  await expect(modal.getByText("last edited")).toBeVisible({ timeout: 60_000 });
  await expect(modal.getByText("Landings")).toBeVisible();

  const after = await page.request.get(`/api/flights/${flight.id}`);
  expect(((await after.json()) as { landings: number }).landings).toBe(3);

  await page.request.delete(`/api/flights/${flight.id}`);
});

test("cancelling an edit changes nothing", async ({ page }) => {
  const flight = await seedFlight(page);

  await gotoTab(page, "/log", "Flight log");
  await page.getByRole("main").getByRole("button").filter({ hasText: "KTOA" }).first().click();

  const modal = page.getByRole("dialog");
  await modal.getByRole("button", { name: "Edit" }).click();
  await modal.getByLabel("Landings", { exact: true }).fill("9");
  await modal.getByRole("button", { name: "Close", exact: true }).click();

  // Straight back to the record, and the entry was never touched.
  await expect(modal.getByRole("button", { name: "Edit" })).toBeVisible();
  await expect(modal.getByText("never edited")).toBeVisible();

  const after = await page.request.get(`/api/flights/${flight.id}`);
  expect(((await after.json()) as { landings: number }).landings).toBe(1);

  await page.request.delete(`/api/flights/${flight.id}`);
});

test("the estimated cost explains its own arithmetic", async ({ page }) => {
  const flight = await seedFlight(page);

  await gotoTab(page, "/log", "Flight log");
  await page.getByRole("main").getByRole("button").filter({ hasText: "KTOA" }).first().click();

  const modal = page.getByRole("dialog");
  // The (i) beside Est. cost. It exists because the heading rounds to a tenth
  // while the bill is computed on the hundredth, so a member checking the
  // multiplication finds a figure that looks wrong until they read this.
  await modal.getByRole("button", { name: /How Est\. cost is worked out/i }).click();
  await expect(page.getByText(/tach hr ×/)).toBeVisible();
  await expect(page.getByText("Total", { exact: true })).toBeVisible();

  await page.request.delete(`/api/flights/${flight.id}`);
});

test("a flight's type shows as a chip on the log, and can be corrected", async ({ page }) => {
  const fleet = await page.request.get("/api/aircraft");
  const [aircraft] = (await fleet.json()) as { id: string; lastTach: number }[];
  const tachStart = aircraft.lastTach;

  // An unknown type is refused, not quietly dropped.
  const refused = await page.request.post("/api/flights", {
    data: {
      aircraftId: aircraft.id,
      tachStart,
      tachEnd: Number((tachStart + 0.5).toFixed(2)),
      purpose: "JOYRIDE",
    },
  });
  expect(refused.status()).toBe(400);

  const res = await page.request.post("/api/flights", {
    data: {
      aircraftId: aircraft.id,
      flownOn: new Date().toISOString(),
      tachStart,
      tachEnd: Number((tachStart + 0.5).toFixed(2)),
      landings: 4,
      departure: "KTOA",
      arrival: "KCMA",
      purpose: "TRAINING_SOLO",
    },
  });
  expect(res.ok()).toBe(true);
  const flight = (await res.json()) as { id: string; purpose: string };
  expect(flight.purpose).toBe("TRAINING_SOLO");

  await gotoTab(page, "/log", "Flight log");
  const row = page.getByRole("main").getByRole("button").filter({ hasText: "KCMA" }).first();
  // Short on the row ("Solo"), in full in the entry itself.
  await expect(row.getByText("Solo", { exact: true })).toBeVisible();

  await row.click();
  const modal = page.getByRole("dialog");
  await expect(modal.getByText("Training (Solo)", { exact: true })).toBeVisible();
  await modal.getByRole("button", { name: "Edit" }).click();
  const type = modal.getByLabel("Flight type");
  await expect(type).toHaveValue("TRAINING_SOLO");
  await type.selectOption("LOCAL");
  await modal.getByRole("button", { name: "Save" }).click();
  await expect(modal).toHaveCount(0, { timeout: 60_000 });
  await row.click();
  await expect(modal.getByText("Local flight", { exact: true })).toBeVisible({ timeout: 60_000 });

  const after = await page.request.get(`/api/flights/${flight.id}`);
  expect(((await after.json()) as { purpose: string }).purpose).toBe("LOCAL");

  await page.request.delete(`/api/flights/${flight.id}`);
});

test("the flight list leads with the newest flight, not the first one filed", async ({
  page,
}) => {
  // Filed last AND flown last. The list used to be ordered by when entries were
  // FILED, oldest first, so `limit=1` handed back the club's first-ever flight
  // and a long log lost its newest entries off the end of `take`.
  const flight = await seedFlight(page);
  const fleet = await page.request.get("/api/aircraft");
  const [aircraft] = (await fleet.json()) as { id: string }[];

  const res = await page.request.get(`/api/flights?aircraftId=${aircraft.id}&limit=1`);
  const [first] = (await res.json()) as { id: string }[];
  expect(first.id).toBe(flight.id);

  // And the whole list runs newest to oldest by the day it was flown.
  const all = await page.request.get(`/api/flights?aircraftId=${aircraft.id}&limit=500`);
  const days = ((await all.json()) as { flownOn: string }[]).map((f) => +new Date(f.flownOn));
  expect(days).toEqual([...days].sort((a, b) => b - a));

  await page.request.delete(`/api/flights/${flight.id}`);
});
