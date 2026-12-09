// Quarts of oil added, month by month — the flight log's Club view shows this
// month's figure on the Oil tile, and the tile opens a month picker with each
// time oil went in (post-flight forms and Add Fuel fill-ups).
import { expect, test } from "@playwright/test";
import { gotoTab, signIn } from "./helpers";

test.beforeEach(async ({ page }) => {
  await signIn(page);
});

test("a fill-up's oil lands on this month's Oil tile and in its pop-up", async ({ page }) => {
  const fleet = await page.request.get("/api/aircraft");
  const [aircraft] = (await fleet.json()) as { id: string }[];
  const report = async () =>
    (await (await page.request.get(`/api/reports/oil?aircraftId=${aircraft.id}`)).json()) as {
      months: { period: string; quarts: number }[];
    };
  const before = (await report()).months[0].quarts;

  const fill = await page.request.post("/api/servicing", {
    data: { aircraftId: aircraft.id, oilAddedQts: 1.5, paidPersonally: false },
  });
  expect(fill.ok()).toBe(true);
  const after = (await report()).months[0].quarts;
  expect(after).toBeCloseTo(before + 1.5, 5);

  await gotoTab(page, "/log", "Flight log");
  const main = page.getByRole("main");
  await main.getByRole("button", { name: "Club", exact: true }).click();
  const tile = main.getByRole("button", { name: /^Oil \/ month/ });
  await expect(tile).toContainText(`${Math.round(after * 10) / 10} qt`);
  await tile.click();

  const dialog = page.getByRole("dialog");
  await expect(dialog.getByRole("heading", { name: "Oil by month" })).toBeVisible();
  await expect(dialog.getByLabel(/^Oil added in /)).toHaveText(`${Math.round(after * 10) / 10} qt`);
  await expect(dialog.getByText("Add Fuel").first()).toBeVisible();
  // Any month can be picked; last month is in the list.
  await expect(dialog.getByRole("combobox")).toBeVisible();
  expect(await dialog.getByRole("option").count()).toBeGreaterThan(1);

  await dialog.getByRole("button", { name: "Close", exact: true }).click();
  await expect(dialog).toHaveCount(0);
});

test("the oil report needs an airplane", async ({ page }) => {
  expect((await page.request.get("/api/reports/oil")).status()).toBe(400);
});
