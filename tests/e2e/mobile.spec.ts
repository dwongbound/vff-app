// Phone-width pass over the app's responsive branches: the bottom tab bar
// replaces the top strip, the reservation list replaces the month grid, and
// the "+" FAB is how you book. Runs on real device presets (see
// playwright.config.ts projects) rather than a narrow desktop window.
import { expect, test, type Locator } from "@playwright/test";
import {
  clearCheckoutDrafts,
  clearOpenSessions,
  expectFormsFitTouchScreen,
  expectStatusPagesReadable,
  openPostflightSection,
  pullDown,
  signIn,
  swipeLeft,
} from "./helpers";

test.beforeEach(async ({ page }) => {
  await signIn(page);
});

test("phones get the bottom tab bar, not the desktop strip", async ({ page }) => {
  // Short labels in the floating pill.
  await expect(page.getByRole("link", { name: "Reserve" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Log" })).toBeVisible();
  // Booking is the floating "+", here as everywhere.
  await expect(page.getByRole("button", { name: "New reservation" })).toBeVisible();
});

test("the pill sits 24px off the bottom, and the page scrolls clear of it", async ({
  page,
}) => {
  // The pill is the visible <nav> holding the Reserve tab (the rail's copy is
  // hidden at this width).
  const pill = page.locator("nav:visible", { has: page.getByRole("link", { name: "Reserve" }) });
  const viewport = page.viewportSize()!;
  const box = (await pill.boundingBox())!;
  // Members know it at this height. It once picked up the home bar's inset on
  // top and rose ~34px on a real iPhone; the emulator reports no inset, so
  // what this pins is the 24px itself.
  expect(Math.round(viewport.height - (box.y + box.height))).toBe(24);

  // Scrolled to the very end, the last thing on the page still ends above the
  // pill rather than under it.
  const main = page.getByRole("main");
  await page.locator("#app-scroll").evaluate((el) => el.scrollTo(0, el.scrollHeight));
  const last = main.locator(":scope > *").last();
  const lastBox = (await last.boundingBox())!;
  expect(lastBox.y + lastBox.height).toBeLessThanOrEqual(box.y);
});

test("the schedule is a list, and the + button opens the booking sheet", async ({
  page,
}) => {
  // The month grid's weekday header never renders on a phone.
  await expect(page.getByText("Sun", { exact: true })).toBeHidden();

  await page.getByRole("button", { name: "New reservation" }).click();
  await expect(page.getByRole("dialog")).toBeVisible();
  await expect(page.getByLabel("Start", { exact: true })).toBeVisible();
});

test("phones keep the native date picker instead of the custom popover", async ({
  page,
}) => {
  await page.getByRole("button", { name: "New reservation" }).click();
  await expect(page.getByRole("dialog")).toBeVisible();

  // No custom calendar button: on a touch device the OS picker is the better
  // control, so DateTimeField leaves the native one alone.
  await expect(
    page.getByRole("button", { name: "Open calendar for Start" })
  ).toBeHidden();
  // …and the field itself is still a real datetime input.
  await expect(page.getByLabel("Start", { exact: true })).toHaveAttribute("type", "datetime-local");
});

test("tabs are reachable from the bottom bar", async ({ page }) => {
  // The three checkouts share one tab in the pill — there isn't room for
  // seven — so Preflight is a tap INTO that group, not a tab of its own.
  // Tapping the group opens a sheet above the bar.
  await page.getByRole("button", { name: "Checks" }).click();
  await page.getByRole("link", { name: "Preflight" }).click();
  await expect(
    page.getByRole("heading", { name: "Preflight", exact: true })
  ).toBeVisible({
    timeout: 60_000,
  });

  await page.getByRole("link", { name: "Log" }).click();
  await expect(page.getByRole("heading", { name: "Flight log" })).toBeVisible({
    timeout: 60_000,
  });

  // Tools is a group too, and its sheet is the only way to its pages down here.
  await page.getByRole("button", { name: "Tools" }).click();
  await page.getByRole("link", { name: "Weight & Balance" }).click();
  await expect(
    page.getByRole("heading", { name: "Weight & Balance", exact: true })
  ).toBeVisible({ timeout: 60_000 });
});

test("weight & balance stacks into one column on a phone", async ({ page }) => {
  await page.goto("/tools/weight-balance");
  await expect(
    page.getByRole("heading", { name: "Weight & Balance", exact: true })
  ).toBeVisible({ timeout: 60_000 });

  // The two-column layout collapses below `lg`, so the form and the verdict
  // are both in the same column — and nothing may push the page sideways. The
  // envelope chart is the risk: it's a fixed-viewBox SVG.
  const overflows = await page.evaluate(
    () => document.documentElement.scrollWidth > document.documentElement.clientWidth
  );
  expect(overflows).toBe(false);

  await page.getByLabel("Pilot", { exact: true }).fill("170");
  await expect(page.getByText("Within limits", { exact: true })).toBeVisible();
});

// The landing fee on a phone. Worth its own leg rather than trusting the
// desktop run: this is webkit, the box is prefilled by a React effect watching
// another field, and the post-flight form is the one members really do fill in
// one-handed standing at the tail.
test("the landing fee prefills on a phone, and can be typed over", async ({
  page,
}) => {
  await clearCheckoutDrafts(page);
  await page.goto("/postflight");
  await openPostflightSection(page, /The flight/);
  const main = page.getByRole("main");

  const fee = main.getByLabel("Landing fee");
  await expect(fee).toHaveValue("", { timeout: 60_000 });

  await main.getByLabel("Landed at", { exact: true }).fill("KTOA");
  await expect(fee).toHaveValue("6.00");

  await fee.fill("9.00");
  await main.getByLabel("Landed at", { exact: true }).fill("KTOA");
  await expect(fee).toHaveValue("9.00");
});

// The turn-off card renders through CheckoutList now, like the other two, so on
// a phone it must COLLAPSE the same way — this is the regression that would
// show up as a wall of 21 rows between the meters and the file button.
test("the turn-off card collapses into sections on a phone", async ({ page }) => {
  await clearCheckoutDrafts(page);
  await page.goto("/postflight");
  const main = page.getByRole("main");

  const shutdown = main.getByRole("button", { name: /Shutdown.*\d+\/\d+$/ });
  await expect(shutdown).toBeVisible({ timeout: 60_000 });

  // Collapsed sections render no items at all, so the shutdown rows are absent
  // until the header is tapped.
  await expect(main.getByRole("button", { name: /^Master switch/ })).toHaveCount(0);
  await shutdown.click();
  await expect(main.getByRole("button", { name: /^Master switch/ })).toBeVisible();
});

// ── Quick Log on a phone ────────────────────────────────────────────────────
//
// This one earns phone coverage more than anything else in the app: it is
// FOR the phone. The moment it's wanted is a member standing at the tail with
// four numbers in their head, and the desktop suite can't tell us the pill
// reaches it or that the form is usable at 402px.
test("Quick Log is reachable from the pill and files from a phone", async ({
  page,
}) => {
  // A tab of its own rather than buried in a group sheet: there is no rail
  // down here to pin it under, so it stays the last pill tab.
  const tab = page.getByRole("link", { name: "Quick" });
  await expect(tab).toBeVisible();
  await tab.click();
  await expect(
    page.getByRole("heading", { name: "Quick Log", exact: true })
  ).toBeVisible({ timeout: 60_000 });

  const main = page.getByRole("main");
  // The start box FOLLOWS the best reading the app knows — the last filed
  // flight, then the open flight, then today's preflight — until it's typed
  // in, and those answers arrive at different moments. Read it only once the
  // page has stopped asking, or the box can change under the test after it
  // has read it (and the flight files with a different span than it typed).
  const tachStart = main.getByLabel("Tach start", { exact: true });
  await expect(tachStart).not.toHaveValue("");
  await page.waitForLoadState("networkidle");
  const start = Number(await tachStart.inputValue());

  // The meter boxes stack rather than sitting two-up, so all four are
  // reachable without a horizontal scroll.
  await expect(main).toBeVisible();
  await main.getByLabel("Tach end", { exact: true }).fill((start + 0.8).toFixed(1));
  await main.getByLabel("Landed at", { exact: true }).fill("KTOA");

  const [posted] = await Promise.all([
    page.waitForResponse(
      (r) => r.url().endsWith("/api/flights") && r.request().method() === "POST"
    ),
    main.getByRole("button", { name: /^File/ }).click(),
  ]);
  const flight = (await posted.json()) as { landings: number; arrival: string | null };
  expect(flight.landings).toBe(1);
  expect(flight.arrival).toBe("KTOA");
  await expect(main.getByText(/Filed 0\.8 hours/)).toBeVisible();
});

// The control that decides whether somebody is reimbursed has to be tappable
// on the device they'll actually use, not just present in the DOM.
test("the fuel card toggle works with a finger", async ({ page }) => {
  await page.goto("/quick-log");
  const main = page.getByRole("main");

  const toggle = main.getByRole("radio", { name: "Club card" });
  await expect(toggle).toBeVisible();
  await expect(toggle).not.toBeChecked();

  await toggle.tap();
  await expect(toggle).toBeChecked();
});

// A vertical scroll that drifts sideways used to drag the whole page off to one
// side. The content column can't scroll horizontally at all now; tab changes
// are SwipePager's job, and it never moves the page (see lib/swipe.ts).
test("the page can't be pushed sideways", async ({ page }) => {
  await page.goto("/postflight");
  // The shell renders once sign-in is confirmed, not with the first byte.
  const column = page.locator("#app-scroll");
  await expect(column).toBeVisible();
  expect(await column.evaluate((el) => getComputedStyle(el).overflowX)).toBe("hidden");
});

// The offline strip has to stay out of the way on the screen it matters most
// on: one line, whatever it's saying. See lib/offline.ts.
test("a flight filed offline shows one short line, then sends itself", async ({
  page,
  context,
}) => {
  await clearOpenSessions(page);
  await page.goto("/quick-log");
  const main = page.getByRole("main");
  // The start box FOLLOWS the best reading the app knows — the last filed
  // flight, then the open flight, then today's preflight — until it's typed
  // in, and those answers arrive at different moments. Read it only once the
  // page has stopped asking, or the box can change under the test after it
  // has read it (and the flight files with a different span than it typed).
  const tachStart = main.getByLabel("Tach start", { exact: true });
  await expect(tachStart).not.toHaveValue("");
  await page.waitForLoadState("networkidle");
  const start = Number(await tachStart.inputValue());
  await main.getByLabel("Tach end", { exact: true }).fill((start + 0.4).toFixed(1));
  await main.getByLabel("Landed at", { exact: true }).fill("KTOA");

  await context.setOffline(true);
  try {
    await main.getByRole("button", { name: /^File/ }).tap();
    const strip = main.getByText("1 flight waiting for signal");
    await expect(strip).toBeVisible();
    // One line of text-xs plus its padding — a wrapped strip would be ~40px.
    const box = await strip.boundingBox();
    expect(box!.height).toBeLessThan(24);

    const sent = page.waitForResponse(
      (r) => r.url().endsWith("/api/flights") && r.request().method() === "POST" && r.status() < 300,
      { timeout: 45_000 }
    );
    await context.setOffline(false);
    await sent;
    await expect(strip).toHaveCount(0);
  } finally {
    await context.setOffline(false);
  }
});

test("Finances on a phone is a list, not a table, and nothing scrolls sideways", async ({
  page,
}) => {
  await page.goto("/finances");
  const main = page.getByRole("main");
  await expect(main.getByRole("heading", { name: "Your balance" })).toBeVisible({
    timeout: 60_000,
  });

  // The five-column table only exists from `sm` up; a phone gets stacked lines.
  await expect(main.getByRole("table")).toHaveCount(0);
  const dues = main.getByRole("listitem").filter({ hasText: "Monthly membership" }).first();
  await expect(dues).toBeVisible();
  await expect(dues.getByText("$250.00")).toBeVisible();

  // The two views fit across the width as equal segments.
  for (const view of ["Me", "Club"]) {
    await expect(main.getByRole("button", { name: view, exact: true })).toBeVisible();
  }
  await main.getByRole("button", { name: "Club", exact: true }).click();
  await expect(main.getByRole("heading", { name: "Club balance" })).toBeVisible();

  // Nothing on the page is wider than the phone — and if something is, name it.
  const { overflow, culprits } = await page.evaluate(() => {
    const scroller = document.getElementById("app-scroll")!;
    const edge = scroller.getBoundingClientRect().right;
    const culprits = [...scroller.querySelectorAll("*")]
      .filter((el) => el.getBoundingClientRect().right > edge + 0.5)
      // Innermost offenders only: a parent widened by its child adds nothing.
      .filter((el, _, all) => !all.some((other) => other !== el && el.contains(other)))
      .slice(0, 5)
      .map((el) => `<${el.tagName.toLowerCase()} class="${el.className}">${(el.textContent ?? "").slice(0, 40)}`);
    return { overflow: scroller.scrollWidth - scroller.clientWidth, culprits };
  });
  expect(overflow, culprits.join("\n")).toBeLessThanOrEqual(0);

  // Adding is the floating "+" (outside <main>), which opens the add sheet.
  await expect(main.getByRole("button", { name: "Add transaction", exact: true })).toHaveCount(0);
  await page.getByRole("button", { name: "Add transaction", exact: true }).click();
  const sheet = page.getByRole("dialog");
  await expect(sheet.getByText("What happened?")).toBeVisible();
  await sheet.getByRole("button", { name: "Close dialog" }).click();
  await expect(sheet).toBeHidden();
});

test("double-tap zoom is off, but pinch-zoom is left alone", async ({ page }) => {
  // `manipulation` = pan + pinch-zoom, no double-tap zoom, on every element
  // (touch-action isn't inherited, so the root alone wouldn't reach inside
  // the app's scroller).
  for (const selector of ["html", "#app-scroll", "main button", "main"]) {
    const value = await page
      .locator(selector)
      .first()
      .evaluate((el) => getComputedStyle(el).touchAction);
    expect(value, selector).toBe("manipulation");
  }
  // And it's done without locking the viewport's scale, which would also
  // kill pinch-zoom for anyone who needs it to read the page.
  const viewport = await page.locator('meta[name="viewport"]').getAttribute("content");
  expect(viewport ?? "").not.toMatch(/maximum-scale|user-scalable\s*=\s*(no|0)/);
});

test("no field zooms the page on focus, and no form is wider than the screen", async ({
  page,
}) => {
  test.setTimeout(240_000);
  await expectFormsFitTouchScreen(page);
});

test("a full sideways pull changes tab on a phone", async ({ page }) => {
  // The positive half of the tablet test in ipad.spec.ts: the same gesture
  // that must do nothing on an iPad does change tab here — so that test can't
  // pass just because the simulated swipe never worked.
  await expect(page.getByRole("main")).toBeVisible();
  const before = new URL(page.url()).pathname;
  await swipeLeft(page);
  await expect.poll(() => new URL(page.url()).pathname, { timeout: 15_000 }).not.toBe(before);
});

test("every group menu on the pill stays on the screen, even over the first tab", async ({
  page,
}) => {
  // Centred over its tab, the Status sheet (the pill's FIRST tab) used to
  // hang half off the left edge. useKeepInViewport nudges it back in.
  const width = page.viewportSize()!.width;
  for (const group of ["Status", "Checks", "Tools"]) {
    await page.getByRole("button", { name: group, exact: true }).click();
    const sheet = page.getByRole("menu");
    await expect(sheet).toBeVisible();
    const box = (await sheet.boundingBox())!;
    expect(box.x, `${group} sheet's left edge`).toBeGreaterThanOrEqual(0);
    expect(box.x + box.width, `${group} sheet's right edge`).toBeLessThanOrEqual(width);
    // Close it again before the next one.
    await page.getByRole("button", { name: group, exact: true }).click();
    await expect(sheet).toBeHidden();
  }
});

test("an open group menu freezes the page, and a tap outside only closes it", async ({
  page,
}) => {
  await page.goto("/reservations");
  const main = page.getByRole("main");
  await expect(main.getByRole("heading", { name: "Reservations", exact: true })).toBeVisible({
    timeout: 60_000,
  });

  await page.getByRole("button", { name: "Checks", exact: true }).click();
  const sheet = page.getByRole("menu");
  await expect(sheet).toBeVisible();

  // The page underneath can't scroll while it's open.
  const overflow = () =>
    page.evaluate(() => getComputedStyle(document.getElementById("app-scroll")!).overflowY);
  expect(await overflow()).toBe("hidden");

  // A tap on the page — right where a booking control sits — closes the sheet
  // and does nothing else: same page, no dialog.
  const viewport = page.viewportSize()!;
  await page.mouse.click(viewport.width / 2, viewport.height / 3);
  await expect(sheet).toBeHidden();
  await expect(page).toHaveURL(/\/reservations/);
  await expect(page.getByRole("dialog")).toHaveCount(0);
  expect(await overflow()).not.toBe("hidden");
});

test("Finances fits a phone: title and Export share a row, the balance reads on one line", async ({
  page,
}) => {
  await page.goto("/finances");
  const main = page.getByRole("main");
  const heading = main.getByRole("heading", { name: "Finances", exact: true });
  await expect(heading).toBeVisible({ timeout: 60_000 });
  // No subtitle under the title any more.
  await expect(main.getByText(/every month/)).toHaveCount(0);

  // Export sits on the title's row, at the right.
  const exportButton = main.getByRole("button", { name: "Export", exact: true });
  const title = (await heading.boundingBox())!;
  const exp = (await exportButton.boundingBox())!;
  expect(Math.abs(exp.y + exp.height / 2 - (title.y + title.height / 2))).toBeLessThan(12);
  expect(exp.x).toBeGreaterThan(title.x + title.width);

  // No paid/unpaid filter any more: balances are running sums.
  await expect(main.getByText("Unpaid", { exact: true })).toHaveCount(0);

  // The verdict and the amount share one line.
  const verdict = main.locator("[data-tone]");
  const [words, amount] = await Promise.all([
    verdict.locator("p").first().boundingBox(),
    verdict.locator("p").last().boundingBox(),
  ]);
  expect(Math.abs(words!.y + words!.height - (amount!.y + amount!.height))).toBeLessThan(10);

  // And nothing on the page is wider than the phone.
  const overflow = await page.evaluate(() => {
    const scroller = document.getElementById("app-scroll")!;
    return scroller.scrollWidth - scroller.clientWidth;
  });
  expect(overflow).toBeLessThanOrEqual(0);
});

test("the flight log fits a phone: three stats in a row, a floating + bottom left", async ({
  page,
}) => {
  await page.goto("/log");
  const main = page.getByRole("main");
  await expect(main.getByRole("heading", { name: "Flight log" })).toBeVisible({
    timeout: 60_000,
  });

  // Three stat tiles on ONE row, not two and one. The log opens on Mine,
  // whose tiles are all-time totals.
  const tiles = main.getByText(/^Total (hours|flights|landings)$/);
  await expect(tiles).toHaveCount(3);
  const tops = await tiles.evaluateAll((els) =>
    els.map((el) => Math.round(el.getBoundingClientRect().top))
  );
  expect(new Set(tops).size).toBe(1);

  // Adding a flight is the floating "+" in the bottom-right corner, above the
  // pill (Dylan, 2026-12-07) — no header button any more.
  await expect(main.getByRole("button", { name: "Add flight" })).toHaveCount(0);
  const add = page.getByRole("button", { name: "Add flight" });
  await expect(add).toHaveClass(/bg-indigo-600/);
  const addBox = (await add.boundingBox())!;
  const view = page.viewportSize()!;
  expect(view.width - (addBox.x + addBox.width)).toBeLessThan(40);
  expect(addBox.y + addBox.height).toBeGreaterThan(view.height - 160);

  // Currency is one line — a verdict — with the rest behind the (i).
  await expect(main.getByRole("heading", { name: "Landing currency" })).toBeVisible();
  await expect(main.getByText(/^(Current|Not current)$/)).toBeVisible();
  await expect(main.getByText(/Day: \d+\/3 landings/)).toHaveCount(0);

  const overflow = await page.evaluate(() => {
    const scroller = document.getElementById("app-scroll")!;
    return scroller.scrollWidth - scroller.clientWidth;
  });
  expect(overflow).toBeLessThanOrEqual(0);
});


// Both meters on every log row, and on a phone that has to fit: the tach and
// Hobbs figures stack at the right and the row stays inside the screen.
test("the flight log shows tach and Hobbs hours on a phone, without overflow", async ({
  page,
}) => {
  await page.goto("/log");
  const main = page.getByRole("main");
  await expect(main.getByRole("heading", { name: "Flight log" })).toBeVisible({
    timeout: 60_000,
  });

  const firstRow = main.locator("li button").first();
  await expect(firstRow).toContainText(/tach/);
  await expect(firstRow).toContainText(/Hobbs/);
  await expect(main.getByText("Total hours", { exact: true }).locator("..")).toContainText(
    /Hobbs/
  );

  // 44px touch target, and nothing wider than the phone.
  const box = (await firstRow.boundingBox())!;
  expect(box.height).toBeGreaterThanOrEqual(44);
  const overflow = await page.evaluate(() => {
    const scroller = document.getElementById("app-scroll")!;
    return scroller.scrollWidth - scroller.clientWidth;
  });
  expect(overflow).toBeLessThanOrEqual(0);
});

test("My plane fits a phone: no value runs over its label, no table scrolls sideways", async ({
  page,
}) => {
  await page.goto("/tools/my-plane");
  const main = page.getByRole("main");
  await expect(main.getByRole("heading", { name: "My plane", exact: true })).toBeVisible({
    timeout: 60_000,
  });

  // Nothing wider than the phone — the page, or any of the three tables.
  const overflow = await page.evaluate(() => {
    const scroller = document.getElementById("app-scroll")!;
    const tables = [...document.querySelectorAll("main .overflow-x-auto")].map(
      (box) => box.scrollWidth - box.clientWidth
    );
    return Math.max(scroller.scrollWidth - scroller.clientWidth, ...tables);
  });
  expect(overflow).toBeLessThanOrEqual(0);

  // In every figure row the value stays INSIDE the row, the name keeps a
  // usable width, and the two don't overlap. (The bug this guards: a long
  // value refused to shrink, crushed the name to a 0px column and ran past
  // the card's edge — which a plain overlap test misses, because a 0px-wide
  // name overlaps nothing.)
  const collisions = await page.evaluate(() => {
    const bad: string[] = [];
    for (const row of document.querySelectorAll("main ul > li")) {
      if (row.children.length < 2) continue;
      const r = row.getBoundingClientRect();
      const a = row.children[0].getBoundingClientRect();
      const b = row.children[row.children.length - 1].getBoundingClientRect();
      const name = (row.textContent ?? "").slice(0, 40);
      if (b.right > r.right + 1 || b.left < r.left - 1) bad.push(`value outside row: ${name}`);
      if (a.width < 80) bad.push(`name crushed to ${Math.round(a.width)}px: ${name}`);
      const overlap =
        a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;
      if (overlap) bad.push(`overlap: ${name}`);
    }
    return bad;
  });
  expect(collisions).toEqual([]);

  // And a figure's (i) sits on the line where its name ENDS, not on a line of
  // its own: the marker's vertical centre lies within the name's last line.
  const strays = await page.evaluate(() => {
    const bad: string[] = [];
    for (const marker of document.querySelectorAll('main li p button[aria-label^="Why:"]')) {
      const p = marker.closest("p")!;
      const lines = p.getClientRects();
      const last = [...lines].pop() ?? p.getBoundingClientRect();
      const m = marker.getBoundingClientRect();
      const centre = m.top + m.height / 2;
      const range = document.createRange();
      range.selectNodeContents(p);
      const rects = [...range.getClientRects()].filter((r) => r.width > 0);
      const lastLine = rects.length ? rects[rects.length - 1] : last;
      if (centre < lastLine.top - 4 || centre > lastLine.bottom + 4) {
        bad.push(marker.getAttribute("aria-label") ?? "?");
      }
    }
    return bad;
  });
  expect(strays).toEqual([]);
});

/** The content column's left and right edges (main, inside its padding). */
async function contentEdges(page: import("@playwright/test").Page) {
  return page.getByRole("main").evaluate((el) => {
    const box = el.getBoundingClientRect();
    const css = getComputedStyle(el);
    return {
      left: box.left + parseFloat(css.paddingLeft),
      right: box.right - parseFloat(css.paddingRight),
    };
  });
}

test("Quick Log's File button runs the full width on a phone", async ({ page }) => {
  await page.goto("/quick-log");
  const file = page.getByRole("main").getByRole("button", { name: "File", exact: true });
  await expect(file).toBeVisible({ timeout: 60_000 });
  const edges = await contentEdges(page);
  const box = (await file.boundingBox())!;
  expect(Math.abs(box.x - edges.left)).toBeLessThan(2);
  expect(Math.abs(box.x + box.width - edges.right)).toBeLessThan(2);
});

test("Plane Status is readable at this width", async ({ page }) => {
  test.setTimeout(180_000);
  await expectStatusPagesReadable(page, "iphone");
});

// Centre of a box, for the "is this icon actually centred" checks below.
function centre(box: { x: number; y: number; width: number; height: number }) {
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
}

test("every tab on the pill is the same width", async ({ page }) => {
  // A group tab (Checkouts, Tools) is a wrapper around its button while a
  // plain tab is the link itself; laid out as flex-1 they came out 8px apart.
  const pill = page.locator("nav:visible", { has: page.getByRole("link", { name: "Reserve" }) });
  const tabs = pill.locator(":scope > div > *");
  const widths = await tabs.evaluateAll((els) =>
    els.map((el) => Math.round(el.getBoundingClientRect().width))
  );
  expect(widths.length).toBeGreaterThan(3);
  expect(new Set(widths).size).toBe(1);
});

test("the + button's plus sits on the centre of its disc", async ({ page }) => {
  const fab = page.getByRole("button", { name: "New reservation" });
  await expect(fab).toBeVisible();
  const disc = centre((await fab.boundingBox())!);
  const plus = centre((await fab.locator("svg").boundingBox())!);
  expect(Math.abs(disc.x - plus.x)).toBeLessThanOrEqual(0.5);
  expect(Math.abs(disc.y - plus.y)).toBeLessThanOrEqual(0.5);
});

test("a modal's ✕ is easy to see, and its Delete is as tall as Edit but narrower", async ({
  page,
}) => {
  await page.goto("/log");
  const main = page.getByRole("main");
  await expect(main.getByRole("heading", { name: "Flight log" })).toBeVisible({
    timeout: 60_000,
  });
  await main.getByRole("button").filter({ hasText: "KTOA" }).first().click();
  const modal = page.getByRole("dialog");
  const del = modal.getByRole("button", { name: "Delete" });
  const edit = modal.getByRole("button", { name: "Edit" });
  await expect(del).toBeVisible();
  await expect(edit).toBeVisible();

  // The ✕: a 32px disc with an 18px cross dead on its centre, inside a 44px
  // tap area.
  // Measured in one go: the sheet is still rising for a moment after it
  // opens, and two separate reads would see it at two heights.
  const close = modal.getByRole("button", { name: "Close dialog" });
  const { tap, disc, cross } = await close.evaluate((el) => {
    const r = (e: Element) => {
      const b = e.getBoundingClientRect();
      return { x: b.x, y: b.y, width: b.width, height: b.height };
    };
    return {
      tap: r(el),
      disc: r(el.querySelector("[data-close-disc]")!),
      cross: r(el.querySelector("svg")!),
    };
  });
  // Rounded: on a sheet still moving, 44px can measure as 43.99998.
  expect(Math.round(tap.width)).toBeGreaterThanOrEqual(44);
  expect(Math.round(tap.height)).toBeGreaterThanOrEqual(44);
  expect(disc.width).toBeGreaterThanOrEqual(32);
  expect(cross.width).toBeGreaterThanOrEqual(18);
  expect(Math.abs(centre(disc).x - centre(cross).x)).toBeLessThanOrEqual(0.5);
  expect(Math.abs(centre(disc).y - centre(cross).y)).toBeLessThanOrEqual(0.5);

  // Delete is a full-height tap target with the same size label as Edit, but
  // it hugs its label: the widest target in the footer is never the one that
  // destroys a record.
  const delBox = (await del.boundingBox())!;
  const editBox = (await edit.boundingBox())!;
  expect(Math.round(delBox.height)).toBe(Math.round(editBox.height));
  expect(Math.round(delBox.height)).toBeGreaterThanOrEqual(44);
  expect(delBox.width).toBeLessThan(editBox.width);
  const fontSize = (el: Element) => parseFloat(getComputedStyle(el).fontSize);
  expect(await del.evaluate(fontSize)).toBe(await edit.evaluate(fontSize));
});

test("a sheet drags by its handle: up to grow, down to shrink back, further to close", async ({
  page,
}) => {
  const viewport = page.viewportSize()!;
  await page.getByRole("button", { name: "New reservation" }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog).toBeVisible();
  // Let the sheet finish rising before measuring it.
  await page.waitForTimeout(500);
  const opened = (await dialog.boundingBox())!;

  const grip = dialog.locator("[data-sheet-grip]");
  const drag = async (dy: number, from = grip, atX?: (b: { x: number; width: number }) => number) => {
    const box = (await from.boundingBox())!;
    const x = atX ? atX(box) : box.x + box.width / 2;
    const y = box.y + 8;
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x, y + dy, { steps: 12 });
    await page.mouse.up();
    await page.waitForTimeout(450); // the settle
  };

  // Up: nearly the whole screen, still docked to the bottom edge.
  await drag(-160);
  const grown = (await dialog.boundingBox())!;
  // A drag on the grip selects nothing: with a mouse, WebKit turns the next
  // press on selected text into a native drag that steals the pointer.
  expect(await page.evaluate(() => window.getSelection()?.toString() ?? "")).toBe("");
  expect(Math.abs(grown.height - viewport.height * 0.92)).toBeLessThanOrEqual(3);
  expect(Math.round(grown.y + grown.height)).toBe(viewport.height);

  // Down a little: back to the height it opened at, still open.
  await drag(90);
  const back = (await dialog.boundingBox())!;
  expect(Math.abs(back.height - opened.height)).toBeLessThanOrEqual(3);

  // Down far enough: gone.
  await drag(260);
  await expect(page.getByRole("dialog")).toHaveCount(0);

  // Dragging the BODY is a scroll, never a close. On a fresh sheet, and last:
  // a mouse drag over the body selects its text in WebKit, which a finger
  // never would, and that selection mustn't bleed into the grip drags above.
  // From the padding rather than a field: pressing a date field opens
  // WebKit's own picker.
  await page.getByRole("button", { name: "New reservation" }).click();
  await expect(dialog).toBeVisible();
  await page.waitForTimeout(500);
  const body = grip.locator("xpath=following-sibling::div[1]");
  await drag(260, body, (b) => b.x + 6);
  await expect(dialog).toBeVisible();
});

test("pulling down from the top of a page fetches it again", async ({ page }) => {
  await page.goto("/reservations");
  await expect(page.getByRole("button", { name: "New reservation" })).toBeVisible();
  await page.waitForLoadState("networkidle");
  const refetches: string[] = [];
  page.on("request", (r) => {
    if (r.url().includes("/api/reservations")) refetches.push(r.url());
  });

  // A short pull does nothing.
  await pullDown(page, 50);
  await page.waitForTimeout(400);
  expect(refetches).toHaveLength(0);

  // A full one fetches the bookings again, with the arrow turned into a
  // spinner while it does, and the arrow gone again after.
  const refetched = page.waitForRequest(/\/api\/reservations/);
  await pullDown(page, 160);
  await refetched;
  const indicator = page.locator("[data-pull-refresh]");
  await expect(indicator).toHaveCSS("opacity", "0");

  // The page itself comes down with the finger, uncovering the arrow above
  // it — the native shape — and goes back to rest with no transform left on
  // it (a transformed <main> would trap every `fixed` popover inside it).
  // The "+" is pinned to the window and must NOT ride along with the page
  // (it used to, because a fixed child of a transformed <main> is fixed to
  // <main>).
  const main = page.getByRole("main");
  const fab = page.getByRole("button", { name: "New reservation" });
  const restY = (await main.boundingBox())!.y;
  const fabAt = (await fab.boundingBox())!;
  const lift = await pullDown(page, 160, { release: false });
  await expect.poll(async () => (await main.boundingBox())!.y).toBeGreaterThan(restY + 40);
  await expect(indicator).not.toHaveCSS("opacity", "0");
  expect(await fab.boundingBox()).toEqual(fabAt);
  // While it fetches, the page (and the "+") can't be tapped…
  await lift();
  await expect(main).toHaveAttribute("aria-busy", "true");
  expect(await main.evaluate((el) => (el as HTMLElement).inert)).toBe(true);
  expect(await fab.evaluate((el) => el.closest("[inert]") !== null)).toBe(true);
  // …and both come back once it's done.
  await expect(main).not.toHaveAttribute("aria-busy", { timeout: 5_000 });
  expect(await fab.evaluate((el) => el.closest("[inert]") !== null)).toBe(false);
  await expect(main).toHaveCSS("transform", "none", { timeout: 5_000 });
  await expect.poll(async () => (await main.boundingBox())!.y).toBeCloseTo(restY, 0);

  // Scrolled down the page, the same pull is just a scroll.
  refetches.length = 0;
  await page.locator("#app-scroll").evaluate((el) => el.scrollTo(0, 200));
  const scrolled = await page.locator("#app-scroll").evaluate((el) => el.scrollTop);
  if (scrolled > 0) {
    await pullDown(page, 160);
    await page.waitForTimeout(400);
    expect(refetches).toHaveLength(0);
  }
});

for (const [path, api] of [
  ["/status", /\/api\/aircraft/],
  ["/status/squawks", /\/api\/squawks/],
  ["/log", /\/api\/flights/],
] as const) {
  test(`${path} refreshes on a pull too`, async ({ page }) => {
    await page.goto(path);
    await expect(page.getByRole("main")).toBeVisible();
    await page.waitForLoadState("networkidle");
    const refetched = page.waitForRequest(api);
    await pullDown(page, 160);
    await refetched;
  });
}

test("every Finances view refreshes on a pull, keeping its own scope", async ({ page }) => {
  await page.goto("/finances");
  const main = page.getByRole("main");
  await expect(main.getByRole("heading", { name: "Your balance" })).toBeVisible({
    timeout: 60_000,
  });
  for (const [view, clubWide] of [
    ["Me", false],
    ["Club", true],
  ] as const) {
    await main.getByRole("button", { name: view, exact: true }).click();
    await page.waitForLoadState("networkidle");
    // A pull only counts from the very top of the page.
    await page.locator("#app-scroll").evaluate((el) => el.scrollTo(0, 0));
    // The pull re-reads THIS view: the club's books on a club view, your own
    // statement on Me — never the newest-month default of some other view.
    const refetched = page.waitForRequest(
      (r) =>
        r.url().includes("/api/finances/ledger") &&
        !r.url().includes("before=") &&
        r.url().includes("all=1") === clubWide
    );
    await pullDown(page, 160);
    await refetched;
    await expect(main).not.toHaveAttribute("aria-busy", { timeout: 5_000 });
    await expect(main.getByRole("button", { name: view, exact: true })).toHaveAttribute(
      "aria-pressed",
      "true"
    );
  }
});

// The squawk card on a phone: the header is what opens the details, and the
// officer's two tools (status and note) are one row of 44px targets rather
// than two small text links run together on one line.
test("a squawk card unfolds from its header, with the note beside the status", async ({
  page,
}) => {
  const aircraft = await (await page.request.get("/api/aircraft")).json();
  const title = `E2E phone card ${Date.now()}`;
  const description = Array.from({ length: 8 }, (_, i) => `Line ${i + 1} of what was seen.`).join(" ");
  const made = await page.request.post("/api/squawks", {
    data: { aircraftId: aircraft[0].id, title, description },
  });
  expect(made.ok()).toBe(true);
  const { id } = await made.json();

  try {
    await page.goto("/status/squawks");
    const row = page.getByRole("main").locator(`#squawk-${id}`);
    await expect(row).toBeVisible({ timeout: 60_000 });

    // Folded to two lines, then the whole thing from a tap on the header.
    const header = row.getByRole("button", { name: new RegExp(`^${title} — show details$`) });
    const text = row.getByTestId("squawk-description");
    const folded = (await text.boundingBox())!.height;
    await header.click();
    await expect(row.getByRole("button", { name: /hide details$/ })).toHaveAttribute(
      "aria-expanded",
      "true"
    );
    expect((await text.boundingBox())!.height).toBeGreaterThan(folded);

    // Status and note side by side, both full touch height.
    const status = row.getByRole("button", { name: /^Status/ });
    const pencil = row.getByRole("button", { name: "Add a Safety Officer's note" });
    const s = (await status.boundingBox())!;
    const p = (await pencil.boundingBox())!;
    expect(s.height).toBeGreaterThanOrEqual(44);
    expect(p.height).toBeGreaterThanOrEqual(44);
    expect(p.width).toBeGreaterThanOrEqual(44);
    expect(Math.abs(s.y - p.y)).toBeLessThan(2);
    expect(p.x).toBeGreaterThan(s.x + s.width);

    // The pencil opens the editor; its row is full width, confirm on the right.
    await pencil.click();
    await expect(row.getByRole("textbox", { name: "Safety Officer's note" })).toBeFocused();
    const close = (await row.getByRole("button", { name: "Close", exact: true }).boundingBox())!;
    const save = (await row.getByRole("button", { name: "Save note" }).boundingBox())!;
    expect(close.height).toBeGreaterThanOrEqual(44);
    expect(save.height).toBeGreaterThanOrEqual(44);
    expect(save.x).toBeGreaterThan(close.x);
    await row.getByRole("textbox", { name: "Safety Officer's note" }).fill("Looked at it, fine for local.");
    await row.getByRole("button", { name: "Save note" }).click();
    // Saved once the editor closes; its own text would otherwise satisfy
    // the getByText below before the request has landed.
    await expect(row.getByRole("textbox", { name: "Safety Officer's note" })).toHaveCount(0);
    await expect(row.getByText("Looked at it, fine for local.")).toBeVisible();
    await expect(row.getByRole("button", { name: "Edit the Safety Officer's note" })).toBeVisible();
  } finally {
    await page.request.patch(`/api/squawks/${id}`, { data: { status: "CLOSED" } });
  }
});

// While a page is still loading, it can't be tapped: the splash covers it to
// the eye, and `inert` covers it to a finger, a keyboard and a screen reader.
test("a page is disabled until it has loaded", async ({ page }) => {
  let release!: () => void;
  const held = new Promise<void>((resolve) => (release = resolve));
  await page.route(/\/api\/reservations/, async (route) => {
    await held;
    await route.continue();
  });
  await page.goto("/reservations");
  const main = page.getByRole("main");
  await expect(main).toHaveAttribute("aria-busy", "true");
  expect(await main.evaluate((el) => (el as HTMLElement).inert)).toBe(true);

  release();
  await expect(page.getByRole("button", { name: "New reservation" })).toBeVisible();
  await expect(main).not.toHaveAttribute("aria-busy", { timeout: 30_000 });
  expect(await main.evaluate((el) => (el as HTMLElement).inert)).toBe(false);
  await page.unroute(/\/api\/reservations/);
});

// An open group sheet, menu or modal freezes the page under it — on a phone
// that means no touch scroll (the scroller goes `overflow: hidden`, which iOS
// honours on an element) AND none of the gestures that move the page by hand:
// a pull-down mustn't refresh it and drag it down behind the sheet.
test("the page under an open pill sheet or modal can't be scrolled or pulled", async ({
  page,
}) => {
  await page.goto("/reservations");
  const fab = page.getByRole("button", { name: "New reservation" });
  await expect(fab).toBeVisible();
  await page.waitForLoadState("networkidle");
  const scroller = page.locator("#app-scroll");
  const main = page.getByRole("main");
  const restY = (await main.boundingBox())!.y;
  const refetches: string[] = [];
  page.on("request", (r) => {
    if (r.url().includes("/api/reservations")) refetches.push(r.url());
  });

  // The Checkouts group sheet ("Checks" on the pill).
  const group = page.getByRole("navigation").getByRole("button", { name: "Checks", exact: true });
  await group.click();
  await expect(group).toHaveAttribute("aria-expanded", "true");
  await expect(scroller).toHaveCSS("overflow-y", "hidden");
  const lift = await pullDown(page, 160, { release: false });
  await page.waitForTimeout(300);
  expect((await main.boundingBox())!.y).toBeCloseTo(restY, 0);
  await lift();
  await page.waitForTimeout(400);
  expect(refetches).toHaveLength(0);
  await group.click();
  await expect(group).toHaveAttribute("aria-expanded", "false");
  await expect(scroller).toHaveCSS("overflow-y", "auto");

  // A modal sheet: the same.
  await fab.click();
  const dialog = page.getByRole("dialog");
  await expect(dialog).toBeVisible();
  await expect(scroller).toHaveCSS("overflow-y", "hidden");
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
  await expect(scroller).toHaveCSS("overflow-y", "auto");
});

// Cold / Hot is about the reading, so it's a tiny switch inside that box, with
// "Oil added" to the right (Dylan, 2026-12-26), down to the narrowest iPhone.
test("the oil reading carries its own Cold / Hot, with oil added beside it", async ({ page }) => {
  await clearCheckoutDrafts(page);
  await page.setViewportSize({ width: 375, height: 812 });
  const main = page.getByRole("main");
  const expectHotInside = async (box: Locator) => {
    // Both measured in ONE call: opening a preflight section smooth-scrolls the
    // column, so two separate reads catch the page at two scroll positions.
    const hotLabel = await main.getByText("Hot", { exact: true }).elementHandle();
    const { reading, hot } = await box.evaluate((el, label) => {
      const rect = (e: Element) => {
        const { x, y, width, height } = e.getBoundingClientRect();
        return { x, y, width, height };
      };
      return { reading: rect(el), hot: rect(label as Element) };
    }, hotLabel);
    expect(hot.x + hot.width).toBeLessThanOrEqual(reading.x + reading.width);
    expect(hot.y).toBeGreaterThanOrEqual(reading.y);
    expect(hot.y + hot.height).toBeLessThanOrEqual(reading.y + reading.height);
  };

  await page.goto("/quick-log");
  // The note under Tach start lands late and pushes the oil row down a line.
  await page.waitForLoadState("networkidle");
  const reading = main.getByLabel("Oil reading", { exact: true });
  const added = main.getByLabel("Oil added", { exact: true });
  await reading.fill("5.25");
  await added.fill("1.25");
  await main.getByRole("radio", { name: "Hot" }).tap();
  await expect(main.getByRole("radio", { name: "Hot" })).toBeChecked();
  await expectHotInside(reading);
  const left = (await reading.boundingBox())!;
  const right = (await added.boundingBox())!;
  expect(right.x).toBeGreaterThan(left.x + left.width);
  expect(right.y).toBeCloseTo(left.y, 0);
  // Neither number is cut off by what shares its box.
  for (const box of [reading, added]) {
    expect(
      await box.evaluate((el: HTMLInputElement) => {
        const style = getComputedStyle(el);
        const pen = document.createElement("canvas").getContext("2d")!;
        pen.font = `${style.fontSize} ${style.fontFamily}`;
        const room = el.offsetWidth - 2 - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight);
        return room - pen.measureText(el.value).width;
      })
    ).toBeGreaterThan(0);
  }

  await page.goto("/preflight");
  await main.getByRole("button", { name: /Consumables.*\d+\/\d+$/ }).click();
  await page.waitForLoadState("networkidle");
  await expectHotInside(main.getByRole("spinbutton", { name: /^Oil/ }));
});
