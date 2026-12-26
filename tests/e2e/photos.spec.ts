// The photo round trip: pick an image in the post-flight form, and it should
// come back out of storage on the flight-log entry. This is the only test that
// exercises lib/storage end to end (upload → row → authed read), so it's worth
// having even though it's the slowest spec here.
import { expect, test } from "@playwright/test";
import {
  gotoTab,
  openMeters,
  openPostflightSection,
  signIn,
  fillLandedAt,
  postflightTachStart,
  shutdownTach,
  BASE_URL,
} from "./helpers";

// A real 2×2 PNG, hand-assembled so the suite doesn't need a fixture file on
// disk (and so the bytes are small enough to be free).
const PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAIAAAD91JpzAAAAFklEQVR4nGP8z4AAT" +
    "AxIYFQwuoQBAB6uAQ/2Ci4dAAAAAElFTkSuQmCC",
  "base64"
);

test.beforeEach(async ({ page }) => {
  await signIn(page);
});

test("a photo attached to a flight comes back on the log entry", async ({ page }) => {
  await gotoTab(page, "/postflight", "Post-flight");

  await openMeters(page);
  const tachStart = await postflightTachStart(page);
  await shutdownTach(page).fill((Number(tachStart) + 1.2).toFixed(2));

  // The uploader lives in Servicing, which is its own collapsed section now.
  await openPostflightSection(page, /Servicing/);
  // The uploader holds the file locally and only sends it once the flight row
  // exists — see components/PhotoUploader.tsx.
  await page.getByLabel("Photo", { exact: true }).setInputFiles({
    name: "hobbs.png",
    mimeType: "image/png",
    buffer: PNG,
  });
  await expect(page.getByRole("img", { name: "hobbs.png" })).toBeVisible();

  await fillLandedAt(page);
  await page.getByRole("button", { name: "File" }).click();
  await expect(page.getByText(/Filed 1.2 hours/)).toBeVisible({ timeout: 60_000 });

  // Open the newest entry in the log and confirm the image actually loads
  // through /api/photos/[id] rather than 404ing.
  await gotoTab(page, "/log", "Flight log");
  await page.getByRole("button", { name: /1\.2/ }).first().click();

  const photo = page.getByRole("img", { name: "Flight photo" }).first();
  await expect(photo).toBeVisible();
  // Decoded pixels, not just an <img> tag: naturalWidth stays 0 if the route
  // 404s or hands back something that isn't an image. It's polled because the
  // element renders before the bytes arrive.
  await expect
    .poll(() => photo.evaluate((img) => (img as HTMLImageElement).naturalWidth), {
      timeout: 30_000,
    })
    .toBeGreaterThan(0);
});

// Dylan, 2026-12-26: anywhere you add fuel, you can add a picture of the
// receipt. It shows on the entry and on the credit it earned in Finances.
test("a fuel receipt shows on the fill-up and on its credit in Finances", async ({ page }) => {
  await gotoTab(page, "/servicing", "Add Fuel");
  await page.getByLabel("Gallons", { exact: true }).fill("10.3");
  await page.getByLabel("Fuel total").fill("77.77");
  await page
    .getByLabel("Receipt", { exact: true })
    .setInputFiles({ name: "pump.png", mimeType: "image/png", buffer: PNG });
  await expect(page.getByRole("img", { name: "pump.png" })).toBeVisible();
  await page.getByRole("button", { name: "Add", exact: true }).click();
  await expect(page.getByText(/credited back to you/)).toBeVisible();

  const row = page.getByRole("listitem").filter({ hasText: "$77.77" });
  await row.getByRole("button", { name: "Receipt 1" }).click();
  const shown = page.getByTestId("photo-viewer").getByRole("img", { name: "Fuel receipt" });
  await expect
    .poll(() => shown.evaluate((img: HTMLImageElement) => img.naturalWidth))
    .toBeGreaterThan(0);

  await gotoTab(page, "/finances", "Finances");
  const credit = page.getByRole("row").filter({ hasText: "77.77" });
  await expect(credit.getByRole("button", { name: "Attachment 1" })).toBeVisible();
});

test("Quick Log and a correction each put a receipt on the flight", async ({ page }) => {
  await gotoTab(page, "/quick-log", "Quick Log");
  const start = page.getByLabel("Tach start");
  await expect(start).not.toHaveValue("");
  // The start follows the last reading to arrive, so let them all land first.
  await page.waitForLoadState("networkidle");
  await page.getByLabel("Tach end").fill((Number(await start.inputValue()) + 0.7).toFixed(2));
  await page.getByLabel("Landed at", { exact: true }).fill("KTOA");
  await page.getByLabel("Gallons", { exact: true }).fill("5");
  await page
    .getByLabel("Receipt", { exact: true })
    .setInputFiles({ name: "pump.png", mimeType: "image/png", buffer: PNG });
  await expect(page.getByRole("img", { name: "pump.png" })).toBeVisible();
  const posted = page.waitForResponse(
    (r) => r.url().endsWith("/api/flights") && r.request().method() === "POST"
  );
  await page.getByRole("button", { name: "File", exact: true }).click();
  const { id } = await (await posted).json();
  await expect(page.getByText(/^Filed 0.7 hours/)).toBeVisible();

  await page.goto(`/log?open=${id}`);
  await expect(page.getByRole("img", { name: "Fuel receipt" })).toHaveCount(1);
  await page.getByRole("button", { name: "Edit", exact: true }).click();
  await page
    .getByLabel("Receipt", { exact: true })
    .setInputFiles({ name: "second.png", mimeType: "image/png", buffer: PNG });
  await expect(page.getByRole("img", { name: "second.png" })).toBeVisible();
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);

  await page.goto(`/log?open=${id}`);
  await expect(page.getByRole("img", { name: "Fuel receipt" })).toHaveCount(2);
});

// The picker and the upload route share one rule (lib/photoTypes.ts). Before,
// the picker let any image/* through and the SERVER refused the GIF — after
// the outbox had sent it, long after the member left the airplane.
test("a file the club can't take is refused when it's picked, not when it's sent", async ({
  page,
}) => {
  await gotoTab(page, "/postflight", "Post-flight");
  await openPostflightSection(page, /Servicing/);
  const input = page.getByLabel("Photo", { exact: true });

  await input.setInputFiles({ name: "anim.gif", mimeType: "image/gif", buffer: PNG });
  await expect(page.getByText(/anim\.gif isn't a photo the club can take/)).toBeVisible();
  await expect(page.getByRole("img", { name: "anim.gif" })).toHaveCount(0);

  // An iPhone HEIC often arrives with no type at all; its extension says
  // what it is, and it's kept.
  await input.setInputFiles({ name: "IMG_0412.HEIC", mimeType: "", buffer: PNG });
  await expect(page.getByRole("img", { name: "IMG_0412.HEIC" })).toBeVisible();
  await expect(page.getByText(/isn't a photo the club can take/)).toHaveCount(0);
});

test("photo bytes are only served to signed-in members", async ({ page, browser }) => {
  // Grab a photo id the signed-in session can see. The test above files a
  // flight with one, so SOME entry carries a photo — found by its count rather
  // than by position: several specs file flights on the same day, so "the
  // newest" isn't reliably the one with the photo, and this test used to
  // quietly SKIP when it guessed wrong (which is how it went missing from a
  // sharded run). List rows only count photos, so the photo itself comes off
  // that entry's full record.
  const rows = (await page.request
    .get("/api/flights?limit=50")
    .then((r) => r.json())) as { id: string; photoCount: number }[];
  const withPhoto = rows.find((row) => row.photoCount > 0);
  expect(withPhoto, "an entry with the photo the test above attached").toBeTruthy();
  const flight = (await page.request
    .get(`/api/flights/${withPhoto!.id}`)
    .then((r) => r.json())) as { photos: { id: string }[] };
  expect(flight.photos.length).toBeGreaterThan(0);

  const url = `/api/photos/${flight.photos[0].id}`;
  expect((await page.request.get(url)).status()).toBe(200);

  // …and confirm the same URL without the session cookie is turned away.
  const anonymous = await browser.newContext();
  const res = await anonymous.request.get(`${BASE_URL}${url}`);
  expect(res.status()).toBe(401);
  await anonymous.close();
});

// Dylan, 2026-12-16: any squawk, filed or not, takes a picture from the
// gallery or the camera. The card's own camera button uploads straight away.
test("a photo can be added to a squawk that is already filed", async ({ page }) => {
  const aircraft = await (await page.request.get("/api/aircraft")).json();
  const title = `E2E photo later ${Date.now()}`;
  const made = await page.request.post("/api/squawks", {
    data: { aircraftId: aircraft[0].id, title },
  });
  expect(made.ok()).toBe(true);
  const { id } = await made.json();

  try {
    await page.goto(`/status/squawks#${id}`);
    const card = page.locator(`#squawk-${id}`);
    await expect(card).toBeVisible({ timeout: 60_000 });
    // No `capture` on the input, so a phone offers its photo library too.
    const input = card.getByLabel("Add a photo to this squawk");
    await expect(input).not.toHaveAttribute("capture");
    await input.setInputFiles({ name: "cowling.png", mimeType: "image/png", buffer: PNG });

    const photo = card.getByRole("img", { name: "Squawk photo" });
    await expect(photo).toBeVisible({ timeout: 30_000 });
    await expect
      .poll(() => photo.evaluate((img: HTMLImageElement) => img.naturalWidth))
      .toBeGreaterThan(0);
    // Once loaded, its spinner is gone.
    await expect(card.getByTestId("photo-spinner")).toHaveCount(0);

    // Tapping it opens the photo full screen; the x closes it.
    await card.getByRole("button", { name: "Open photo 1" }).click();
    const viewer = page.getByTestId("photo-viewer");
    await expect(viewer).toBeVisible();
    await expect(viewer.getByRole("img", { name: "Squawk photo" })).toBeVisible();
    await viewer.getByRole("button", { name: "Close photo" }).click();
    await expect(viewer).toHaveCount(0);
  } finally {
    // Close it again so later specs don't count an extra open squawk.
    await page.request.patch(`/api/squawks/${id}`, { data: { status: "CLOSED" } });
  }
});
