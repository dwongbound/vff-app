import { expect, test } from "@playwright/test";
import { signInWithForm } from "./helpers";

test("signed-out visitors are sent to the login page", async ({ page }) => {
  await page.goto("/reservations");
  await expect(page).toHaveURL(/\/login/);
});

test("a member can sign in and reach the schedule", async ({ page }) => {
  await signInWithForm(page);
  await expect(page).toHaveURL(/\/reservations/);
  // The rail's top level, in flight order. The two GROUPS (Plane Status,
  // Checkouts) are collapsed here on purpose — a rail sub-list only expands
  // for the group you're actually in, and this lands on Reservations.
  for (const tab of ["Flight Log", "Reservations", "Finances"]) {
    await expect(page.getByRole("link", { name: tab })).toBeVisible();
  }
  for (const group of ["Plane Status", "Checkouts"]) {
    await expect(page.getByRole("button", { name: group })).toBeVisible();
  }
  await expect(page.getByRole("link", { name: "Preflight" })).toBeHidden();

  // Expanding one reveals its children.
  await page.getByRole("button", { name: "Checkouts" }).click();
  await expect(page.getByRole("link", { name: "Preflight" })).toBeVisible();
});

test("a bad password is rejected", async ({ page }) => {
  await page.goto("/login");
  await page.getByLabel("Email").fill("admin@vffclub.test");
  await page.getByLabel("Password", { exact: true }).fill("not-the-password");
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page.getByText("Wrong email or password.")).toBeVisible();
});

// The sign-up codes themselves are covered in instructors.spec.ts.
//
// Google sign-in only lets EXISTING members in (lib/auth.ts); anyone else is
// sent back here with ?error=GoogleNoAccount. Two things broke on that page
// once: the message, and — because NextAuth's default callbackUrl is the
// current address, ?error= and all — signing up from it reported a
// successful sign-in as a failure and left the new member on the form.
test("a refused Google sign-in explains itself, and signing up from there still lands in the app", async ({
  page,
}) => {
  await page.goto("/login?error=GoogleNoAccount");
  await expect(page.getByText(/isn't a member here yet/)).toBeVisible();
  // Read once, then dropped, so a reload doesn't repeat it.
  await expect(page).not.toHaveURL(/error=/);

  await page.getByRole("button", { name: "Sign up" }).click();
  await page.getByLabel("Sign-up code").fill("VFF-MEMBER");
  await page.getByLabel("Name").fill("Google Latecomer");
  await page.getByLabel("Email").fill(`latecomer-${Date.now()}@vffclub.test`);
  await page.getByLabel("Password", { exact: true }).fill("skyhawk172");
  await page.getByLabel("Confirm password").fill("skyhawk172");
  await page.getByRole("button", { name: "Sign up" }).click();
  await expect(page.getByRole("heading", { name: "Reservations" })).toBeVisible({
    timeout: 60_000,
  });
});
