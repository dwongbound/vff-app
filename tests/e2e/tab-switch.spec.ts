// Going back to a tab shows what it last showed, at once, and then re-reads
// (lib/pageCache.ts). Held here by never letting the second read answer: if the
// page still waited for it, there would be nothing on screen.
import { expect, test } from "@playwright/test";
import { signIn } from "./helpers";

test("coming back to a tab doesn't wait on the network", async ({ page }) => {
  await signIn(page);
  const rail = (name: string) => page.getByRole("link", { name, exact: true });
  const main = page.getByRole("main");
  const logRow = main.getByText(/tach/i).first();

  await rail("Flight Log").click();
  await expect(logRow).toBeVisible();
  await rail("Reservations").click();
  await expect(main.getByRole("heading", { name: "Reservations", exact: true })).toBeVisible();

  // The next read of the log is asked for, and hangs.
  let release = () => {};
  const held = new Promise<void>((resolve) => (release = resolve));
  let asked = 0;
  await page.route("**/api/flights?*", async (route) => {
    asked += 1;
    await held;
    await route.continue();
  });

  await rail("Flight Log").click();
  await expect(logRow).toBeVisible({ timeout: 3_000 });
  // On screen AND usable: no splash over it, and not marked busy.
  await expect(main).not.toHaveAttribute("aria-busy", "true", { timeout: 3_000 });
  // It did ask again: remembered isn't the same as never refreshed.
  expect(asked).toBeGreaterThan(0);
  release();
});
