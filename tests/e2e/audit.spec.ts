// The admins' Audit tab, against a gap the seeded log really has: the tach
// reads 1499.42 at one shutdown and 1499.49 at the next start (prisma/seed.ts).
// What counts as a finding is lib/audit.ts's unit tests; this is the page.
import { expect, test } from "@playwright/test";
import { signIn } from "./helpers";

const GAP = /1499\.42 to 1499\.49/;

test("an admin finds a gap, marks it OK, and takes that back", async ({ page }) => {
  await signIn(page);
  await page.getByRole("link", { name: "Audit", exact: true }).click();
  const tach = page.getByRole("region", { name: "Tach" });
  const before = await tach.locator("p").first().textContent();

  await tach.getByRole("button", { name: GAP }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByRole("heading", { name: "0.07 hours not logged" })).toBeVisible();
  await expect(dialog.getByText("1499.42")).toBeVisible();
  await dialog.getByRole("button", { name: "Mark OK" }).click();
  await expect(dialog).toHaveCount(0);
  await expect(tach.getByRole("button", { name: GAP })).toHaveCount(0);
  await expect(tach.locator("p").first()).not.toHaveText(before!);

  await tach.getByRole("button", { name: "1 marked OK" }).click();
  await tach.getByRole("button", { name: /OK, Club/ }).click();
  await dialog.getByRole("button", { name: "Undo OK" }).click();
  await expect(tach.getByRole("button", { name: GAP })).toBeVisible();
});

test("a gap is filled with the flight nobody logged, under its pilot's name", async ({ page }) => {
  await signIn(page);
  await page.goto("/audit");
  const tach = page.getByRole("region", { name: "Tach" });
  await tach.getByRole("button", { name: GAP }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("button", { name: "Add flight" }).click();

  await expect(dialog.getByRole("heading", { name: "Add a flight" })).toBeVisible();
  await expect(dialog.getByLabel("Tach start")).toHaveValue("1499.42");
  await expect(dialog.getByLabel("Tach end")).toHaveValue("1499.49");
  await dialog.getByLabel("Landed at").fill("KTOA");
  await dialog.getByRole("button", { name: "Add", exact: true }).click();
  await expect(dialog.getByText("Pick who flew.")).toBeVisible();

  await dialog.getByLabel("Pilot").selectOption({ label: "Jamie Chen" });
  const filed = page.waitForResponse(
    (r) => r.url().endsWith("/api/flights") && r.request().method() === "POST"
  );
  await dialog.getByRole("button", { name: "Add", exact: true }).click();
  const flight = await (await filed).json();
  expect(flight.pilot.name).toBe("Jamie Chen");
  await expect(tach.getByRole("button", { name: GAP })).toHaveCount(0);

  // The other specs read the log as it was seeded.
  expect((await page.request.delete(`/api/flights/${flight.id}`)).ok()).toBe(true);
});

test("a member has no Audit tab, and the server won't answer one", async ({ page }) => {
  await signIn(page, "sam@vffclub.test");
  await expect(page.getByRole("link", { name: "Finances", exact: true })).toBeVisible();
  await expect(page.getByRole("link", { name: "Audit", exact: true })).toHaveCount(0);

  const [aircraft] = await (await page.request.get("/api/aircraft")).json();
  expect((await page.request.get(`/api/audit?aircraftId=${aircraft.id}`)).status()).toBe(403);
  const mark = await page.request.post("/api/audit", {
    data: { aircraftId: aircraft.id, keys: ["tach-gap:x"] },
  });
  expect(mark.status()).toBe(403);
  const members = await (await page.request.get("/api/members")).json();
  const someoneElse = members.find((m: { name: string }) => m.name === "Jamie Chen");
  const forged = await page.request.post("/api/flights", {
    data: { aircraftId: aircraft.id, standalone: true, pilotId: someoneElse.id, tachEnd: 1 },
  });
  expect(forged.status()).toBe(403);

  await page.goto("/audit");
  await expect(page.getByRole("main").getByText("The audit is for club admins.")).toBeVisible();
});
