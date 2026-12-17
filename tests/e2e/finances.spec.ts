import { expect, test, type Page } from "@playwright/test";
import { clearOpenSessions, gotoTab, signIn } from "./helpers";

/** A 2×2 PNG — the smallest real image, for an attachment. */
const PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAIAAAD91JpzAAAAFklEQVR4nGP8z4AAT" +
    "AxIYFQwuoQBAB6uAQ/2Ci4dAAAAAElFTkSuQmCC",
  "base64"
);

// The club's books, end to end.
//
// This is the one tab where a bug costs somebody money, and it was the only
// feature-sized page with no e2e coverage at all — the unit tests prove the
// arithmetic in lib/finance.ts, but nothing proved that reading the books
// materialises dues, that an officer's one-off line reaches the member it
// names, or that voiding leaves the trail behind instead of deleting it.
//
// The page is every month at once now — newest first, sticky month headers,
// older months loaded as you scroll — with two views: Me and Club. Balances RUN: a payment is its own line
// (Dylan, 2026-12-09), so nothing is marked paid. Every change to a line (Void, the trash
// can) happens ON THE SPOT except Delete, the one
// action with no undo and the only one that asks first.
// Money is added through ONE dashed "+" panel: a member can only claim a
// reimbursement for themselves; the Finance Officer can reimburse anyone,
// charge members (split or each), and move the club's own funds.
//
// Cast (from prisma/seed.ts):
//   admin@vffclub.test  — club admin, holds every capability implicitly
//   robin@vffclub.test  — Finance Officer, the office that owns this tab
//   alex@vffclub.test   — plain member, sees only their own statement
//
// Assertions are scoped to <main>: the rail and the bottom pill both render
// their own "Finances" control, so an unscoped match is a strict-mode
// violation on a good day and a false pass on a bad one.

/** "October 2026" — how a month header reads, `monthsAgo` before this one. */
function monthName(monthsAgo = 0): string {
  const now = new Date();
  return new Date(now.getFullYear(), now.getMonth() - monthsAgo, 1).toLocaleDateString(
    "en-US",
    { month: "long", year: "numeric" }
  );
}

/** This month as the API spells it, "2026-10", on the local calendar. */
function thisPeriod(): string {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}`;
}

/** Local noon on the 10th, `monthsAgo` back — inside that month in any TZ. */
function dayIn(monthsAgo: number): string {
  const now = new Date();
  const d = new Date(now.getFullYear(), now.getMonth() - monthsAgo, 10);
  const m = String(d.getMonth() + 1).padStart(2, "0");
  return `${d.getFullYear()}-${m}-10T12:00:00`;
}

/** A label nobody else's line will carry, so retries never collide. */
function unique(label: string): string {
  return `${label} ${Date.now().toString(36)}`;
}

async function memberId(page: Page, name: string): Promise<string> {
  const roster = await page.request.get("/api/members").then((r) => r.json());
  const found = roster.find((m: { name: string }) => m.name === name);
  if (!found) throw new Error(`No member named ${name}`);
  return found.id;
}

/** Add a one-off through the API (the signed-in caller must hold finance:manage). */
async function addCharge(
  page: Page,
  body: Record<string, unknown>
): Promise<{ id: string; member: { name: string } | null; period: string }> {
  const res = await page.request.post("/api/finances/charges", { data: body });
  expect(res.status()).toBe(201);
  return res.json();
}

function figureLine(page: Page, label: string) {
  return page
    .getByRole("main")
    .getByRole("heading", { name: label, exact: true })
    // The heading shares a row with the figure's own control (the club
    // balance's Change), so the figure is that row's next sibling.
    .locator("xpath=ancestor::div[1]/following-sibling::p[1]");
}

/** The figure in the club summary card under the given label, in cents. */
async function figure(page: Page, label: string): Promise<number> {
  const text = await figureLine(page, label).locator("span").first().innerText();
  return Math.round(Number(text.replace(/[^0-9.-]/g, "")) * 100);
}

/**
 * The bracket beside the club balance, signed from the club's side: "(missing
 * $40.00)" = +4000, "(owes $40.00)" = -4000, none = 0.
 */
async function unsettled(page: Page): Promise<number> {
  const text = await figureLine(page, "Club balance").innerText();
  const match = text.match(/\((missing|owes) \$([\d,.]+)\)/);
  if (!match) return 0;
  const cents = Math.round(Number(match[2].replace(/,/g, "")) * 100);
  return match[1] === "owes" ? -cents : cents;
}

/** Open the floating "+"'s modal (officer label; a member's differs). */
async function openAdd(page: Page, label = "Add transaction") {
  await page.getByRole("button", { name: label, exact: true }).click();
  const modal = page.getByRole("dialog");
  await expect(modal).toBeVisible();
  return modal;
}

/** Pick one of the officer modal's four modes. */
async function mode(modal: ReturnType<Page["getByRole"]>, name: string) {
  await modal
    .getByRole("group", { name: "What kind of money" })
    .getByRole("button", { name, exact: true })
    .click();
}

/** This caller's ledger lines, every month, straight from the API. */
async function ledgerLines(page: Page, all = false) {
  const lines: {
    id: string;
    description: string;
    amountCents: number;
    kind: string;
    voided: boolean;
    period: string;
    member: { name: string } | null;
  }[] = [];
  let before: string | null = null;
  for (let i = 0; i < 100; i++) {
    const q: string = `${all ? "all=1&" : ""}months=24${before ? `&before=${before}` : ""}`;
    const res: { months: { charges: typeof lines }[]; nextBefore: string | null } =
      await page.request.get(`/api/finances/ledger?${q}`).then((r) => r.json());
    for (const m of res.months) lines.push(...m.charges);
    before = res.nextBefore;
    if (!before) break;
  }
  return lines;
}

async function openView(page: Page, view: "Me" | "Club") {
  const main = page.getByRole("main");
  await main.getByRole("button", { name: view, exact: true }).click();
  await expect(main.getByRole("button", { name: view, exact: true })).toHaveAttribute(
    "aria-pressed",
    "true"
  );
}

test("a member's statement materialises this month's dues on first read", async ({
  page,
}) => {
  await signIn(page, "alex@vffclub.test");
  await gotoTab(page, "/finances", "Finances");

  const main = page.getByRole("main");
  // A plain member gets their own books and no club view.
  await expect(main.getByRole("heading", { name: "Your balance" })).toBeVisible();
  await expect(main.getByRole("button", { name: "Club", exact: true })).toBeHidden();

  // Nothing schedules dues — reading the books is what writes them, which is
  // why the club needs no cron. The seed backdates the $250 rule to the 1st of
  // the current month, so it must be on this statement.
  await expect(main.getByRole("heading", { name: monthName() })).toBeVisible();
  const row = main.getByRole("row").filter({ hasText: "Monthly membership" });
  await expect(row).toBeVisible();
  await expect(row.getByText("Dues")).toBeVisible();
  await expect(row.getByText("$250.00").first()).toBeVisible();
  // There is no running-balance column any more.
  await expect(main.getByRole("columnheader", { name: "Balance" })).toHaveCount(0);
});

test("reading the books twice does not bill them twice", async ({ page }) => {
  await signIn(page, "alex@vffclub.test");
  await gotoTab(page, "/finances", "Finances");

  const main = page.getByRole("main");
  await expect(
    main.getByRole("row").filter({ hasText: "Monthly membership" })
  ).toHaveCount(1);

  // The unique index on (memberId, recurringChargeId, period) is what makes
  // this idempotent; a second read must find the line, not add one.
  await page.reload();
  await expect(main.getByRole("heading", { name: "Your balance" })).toBeVisible({
    timeout: 60_000,
  });
  await expect(
    main.getByRole("row").filter({ hasText: "Monthly membership" })
  ).toHaveCount(1);
});

test("the headline is red when you owe the club and green when it owes you", async ({
  page,
}) => {
  await signIn(page, "alex@vffclub.test");
  await gotoTab(page, "/finances", "Finances");
  const main = page.getByRole("main");
  await expect(main.getByRole("heading", { name: "Your balance" })).toBeVisible();

  const ledger = await page.request.get("/api/finances/ledger").then((r) => r.json());
  const owed = ledger.summary.members.reduce(
    (sum: number, m: { outstandingCents: number }) => sum + m.outstandingCents,
    0
  );
  const verdict = main.locator("[data-tone]");
  const tone = owed > 0 ? "owe" : owed < 0 ? "owed" : "settled";
  await expect(verdict).toHaveAttribute("data-tone", tone);
  await expect(verdict).toContainText(
    { owe: "You owe", owed: "Owed to you", settled: "Settled" }[tone]
  );

  // The colour, not just the words: red for owing, green for being owed.
  // (Checked on the class — Tailwind 4's palette is oklch, which doesn't
  // compare as RGB.)
  const words = verdict.getByText(/^(You owe|Owed to you|Settled)$/);
  const expected = { owe: /text-red-/, owed: /text-green-/, settled: /text-gray-/ }[tone];
  await expect(words).toHaveClass(expected);
  await expect(main.getByText(/^\$[\d,]+\.\d\d$/).first()).toHaveClass(expected);
});

test("a member can only claim a reimbursement for themselves", async ({ page }) => {
  const label = unique("Oil — 2 quarts");
  await signIn(page, "alex@vffclub.test");
  await gotoTab(page, "/finances", "Finances");

  const main = page.getByRole("main");
  await expect(main.getByRole("heading", { name: "Your balance" })).toBeVisible();
  // No officer tools on the lines.
  await expect(main.getByRole("button", { name: "Void" })).toHaveCount(0);

  const before = (await page.request.get("/api/finances/ledger").then((r) => r.json()))
    .summary.members[0]?.outstandingCents ?? 0;

  // A member's "+" opens on the claim, with Charge beside it and nothing else.
  const modal = await openAdd(page);
  await expect(modal.getByRole("heading", { name: "Claim reimbursement" })).toBeVisible();
  const modes = modal.getByRole("group", { name: "What kind of money" }).getByRole("button");
  await expect(modes).toHaveText(["Reimburse", "Charge"]);
  // The claim is always their own: no member picker.
  await expect(modal.getByLabel("Member")).toHaveCount(0);
  await modal.getByLabel("What for").fill(label);
  await modal.getByLabel("Amount", { exact: true }).fill("18.40");
  await expect(modal.getByText("The club will owe you $18.40.")).toBeVisible();
  await modal.getByRole("button", { name: "Claim reimbursement" }).click();
  await expect(modal).toBeHidden({ timeout: 30_000 });

  // On their own statement, as money owed back, under its own kind.
  const row = main.getByRole("row").filter({ hasText: label });
  await expect(row.getByText("-$18.40")).toBeVisible({ timeout: 30_000 });
  await expect(row.getByText("Reimbursement")).toBeVisible();
  const after = (await page.request.get("/api/finances/ledger").then((r) => r.json()))
    .summary.members[0]?.outstandingCents ?? 0;
  expect(after).toBe(before - 1840);

  // The API holds the line, not the form.
  const robin = await memberId(page, "Robin Patel");
  const forSomeoneElse = await page.request.post("/api/finances/charges", {
    data: { reimbursement: true, memberId: robin, description: "Not mine", amountDollars: 5 },
  });
  expect(forSomeoneElse.status()).toBe(403);
  // Club funds stay the officer's.
  const club = await page.request.post("/api/finances/charges", {
    data: { club: true, description: "Nice try", amountDollars: 10 },
  });
  expect(club.status()).toBe(403);
  // A member may charge someone, but never credit them: that's a reimbursement.
  const credit = await page.request.post("/api/finances/charges", {
    data: { memberId: robin, description: "Nice try", amountDollars: -10 },
  });
  expect(credit.status()).toBe(400);
  // Recording a payment is the officer's.
  const payment = await page.request.post("/api/finances/charges", {
    data: { payment: true, memberId: robin, amountDollars: 10 },
  });
  expect(payment.status()).toBe(403);
  const rules = await page.request.post("/api/finances/recurring", {
    data: { description: "Nice try", amountDollars: 10 },
  });
  expect(rules.status()).toBe(403);
});

test("a member can split a bill with another member, and it lands on their statement", async ({
  page,
}) => {
  const label = unique("Fuel at KSBA");
  await signIn(page, "alex@vffclub.test");
  await gotoTab(page, "/finances", "Finances");

  const modal = await openAdd(page);
  await mode(modal, "Charge");
  await expect(modal.getByRole("heading", { name: "Charge members" })).toBeVisible();
  await modal.getByRole("button", { name: /^Split a total/ }).click();
  await modal.getByRole("button", { name: "Choose people" }).click();
  await modal.getByRole("checkbox", { name: "Alex Rivera" }).check();
  await modal.getByRole("checkbox", { name: "Robin Patel" }).check();
  await modal.getByLabel("What for").fill(label);
  await modal.getByLabel("Total", { exact: true }).fill("80");
  await expect(modal.getByText("2 people × $40.00 = $80.00 — split evenly.")).toBeVisible();
  await modal.getByRole("button", { name: "Charge 2 people" }).click();
  await expect(modal).toBeHidden({ timeout: 30_000 });

  // Their own half is on their statement straight away.
  const main = page.getByRole("main");
  await expect(main.getByRole("row").filter({ hasText: label })).toBeVisible({
    timeout: 30_000,
  });

  // And Robin's half is on Robin's, with no approval step.
  await signIn(page, "robin@vffclub.test");
  const lines = (await ledgerLines(page)).filter((c) => c.description.startsWith(label));
  expect(lines).toHaveLength(1);
  expect(lines[0].amountCents).toBe(4000);

  // Tidy up as the officer.
  for (const line of (await ledgerLines(page, true)).filter((c) =>
    c.description.startsWith(label)
  )) {
    await page.request.delete(`/api/finances/charges/${line.id}`);
  }
});

test("asking for the club's ledger without the office returns your own", async ({
  page,
}) => {
  await signIn(page, "alex@vffclub.test");
  const page1 = await page.request
    .get("/api/finances/ledger?all=1")
    .then((r) => r.json());
  // Same privacy rule as the monthly statement: not a 403, not everyone's.
  expect(page1.clubWide).toBe(false);
  const owners = new Set(
    page1.months.flatMap((m: { charges: { member: { name: string } | null }[] }) =>
      m.charges.map((c) => c.member?.name ?? "CLUB")
    )
  );
  expect([...owners].every((n) => n === "Alex Rivera")).toBe(true);
  // And the summary is theirs alone: one member, and it's them.
  expect(
    page1.summary.members.every((m: { member: { name: string } }) => m.member.name === "Alex Rivera")
  ).toBe(true);
});

test("the Finance Officer charges one member, and it lands on their statement", async ({
  page,
}) => {
  const label = unique("Headset replacement");
  await signIn(page, "robin@vffclub.test");
  await gotoTab(page, "/finances", "Finances");

  const modal = await openAdd(page);
  await mode(modal, "Charge");
  await modal.getByRole("button", { name: "Choose people" }).click();
  await modal.getByRole("checkbox", { name: "Alex Rivera" }).check();
  await modal.getByLabel("What for").fill(label);
  await modal.getByLabel("Total", { exact: true }).fill("42.50");
  await expect(modal.getByText("1 person × $42.50 = $42.50.")).toBeVisible();
  await modal.getByRole("button", { name: "Charge 1 person" }).click();
  await expect(modal).toBeHidden({ timeout: 30_000 });

  // The Club view lists the month across members, naming Alex on the line.
  await openView(page, "Club");
  const main = page.getByRole("main");
  const clubRow = main
    .getByRole("region", { name: monthName(0) })
    .getByRole("row")
    .filter({ hasText: label });
  await expect(clubRow).toBeVisible({ timeout: 30_000 });
  await expect(clubRow).toContainText("Alex Rivera");

  // And the member sees it on their own statement, positive = they owe it.
  await signIn(page, "alex@vffclub.test");
  await gotoTab(page, "/finances", "Finances");
  const row = page.getByRole("main").getByRole("row").filter({ hasText: label });
  await expect(row).toBeVisible({ timeout: 30_000 });
  await expect(row.getByText("$42.50")).toBeVisible();
});

test("a total split between chosen members lands to the cent", async ({ page }) => {
  const label = unique("Hangar door repair");
  await signIn(page, "robin@vffclub.test");
  await gotoTab(page, "/finances", "Finances");

  const roster: { name: string; clubMember: boolean }[] = await page.request
    .get("/api/members")
    .then((r) => r.json());
  const three = roster
    .filter((m) => m.clubMember)
    .map((m) => m.name)
    .sort((a, b) => a.localeCompare(b))
    .slice(0, 3);

  const modal = await openAdd(page);
  await mode(modal, "Charge");
  await modal.getByRole("button", { name: /^Split a total/ }).click();
  await modal.getByRole("button", { name: "Choose people" }).click();
  for (const name of three) await modal.getByRole("checkbox", { name }).check();
  await modal.getByLabel("What for").fill(label);
  await modal.getByLabel("Total", { exact: true }).fill("100");
  // The preview says where the odd cent goes before anything is written.
  await expect(
    modal.getByText("$100.00 split 3 ways: 1 × $33.34 and 2 × $33.33.")
  ).toBeVisible();
  await modal.getByRole("button", { name: "Charge 3 people" }).click();
  await expect(modal).toBeHidden({ timeout: 30_000 });

  const lines = (await ledgerLines(page, true)).filter((c) =>
    c.description.startsWith(label)
  );
  expect(lines).toHaveLength(3);
  // Each line says it's a share, and the shares add back up to the bill.
  for (const line of lines) expect(line.description).toContain("share of $100.00");
  expect(lines.reduce((sum, c) => sum + c.amountCents, 0)).toBe(10_000);
  const byName = Object.fromEntries(lines.map((c) => [c.member!.name, c.amountCents]));
  // Odd cents go to the first by name, so they're the same people every time.
  expect(byName[three[0]]).toBe(3334);
  expect(byName[three[1]]).toBe(3333);
  expect(byName[three[2]]).toBe(3333);

  for (const line of lines) await page.request.delete(`/api/finances/charges/${line.id}`);
});

test("charging everyone the same amount bills every flying member", async ({ page }) => {
  const label = unique("Fly-in lunch");
  await signIn(page, "robin@vffclub.test");
  await gotoTab(page, "/finances", "Finances");

  const roster: { clubMember: boolean }[] = await page.request
    .get("/api/members")
    .then((r) => r.json());
  const flying = roster.filter((m) => m.clubMember).length;

  const modal = await openAdd(page);
  await mode(modal, "Charge");
  await modal.getByRole("button", { name: /^Each pays/ }).click();
  await expect(modal.getByRole("button", { name: `Everyone (${flying})` })).toHaveAttribute(
    "aria-pressed",
    "true"
  );
  await modal.getByLabel("What for").fill(label);
  await modal.getByLabel("Per person", { exact: true }).fill("12");
  const total = `$${(12 * flying).toFixed(2)}`;
  await expect(
    modal.getByText(`${flying} people × $12.00 = ${total}.`)
  ).toBeVisible();
  await modal.getByRole("button", { name: `Charge ${flying} people` }).click();
  await expect(modal).toBeHidden({ timeout: 30_000 });

  const lines = (await ledgerLines(page, true)).filter((c) => c.description === label);
  expect(lines).toHaveLength(flying);
  expect(lines.every((c) => c.amountCents === 1200 && c.kind === "ONE_OFF")).toBe(true);
  // Every line is somebody's, and nobody is billed twice.
  expect(new Set(lines.map((c) => c.member!.name)).size).toBe(flying);

  for (const line of lines) await page.request.delete(`/api/finances/charges/${line.id}`);
});

test("the Finance Officer can reimburse any member", async ({ page }) => {
  const label = unique("Fuel receipt — Tacoma");
  await signIn(page, "robin@vffclub.test");
  await gotoTab(page, "/finances", "Finances");

  const modal = await openAdd(page);
  await mode(modal, "Reimburse");
  await modal.getByLabel("Member").selectOption({ label: "Alex Rivera" });
  await modal.getByLabel("What for").fill(label);
  await modal.getByLabel("Amount", { exact: true }).fill("60.00");
  await expect(modal.getByText("The club will owe Alex Rivera $60.00.")).toBeVisible();
  await modal.getByRole("button", { name: "Add reimbursement" }).click();
  await expect(modal).toBeHidden({ timeout: 30_000 });

  await signIn(page, "alex@vffclub.test");
  await gotoTab(page, "/finances", "Finances");
  const row = page.getByRole("main").getByRole("row").filter({ hasText: label });
  await expect(row.getByText("-$60.00")).toBeVisible({ timeout: 30_000 });
});

test("with a member filtered, a month's + charges that member", async ({ page }) => {
  await signIn(page, "robin@vffclub.test");
  // Alex needs a line last month, or narrowing to Alex leaves no such month
  // (and so no header "+") on screen.
  const alex = await memberId(page, "Alex Rivera");
  await addCharge(page, {
    memberId: alex,
    description: unique("Filtered-month line"),
    amountDollars: 5,
    incurredOn: dayIn(1),
  });
  await gotoTab(page, "/finances", "Finances");
  await openView(page, "Club");
  const main = page.getByRole("main");

  // Unfiltered, the charge opens on everyone.
  const section = main.getByRole("region", { name: monthName(1) });
  await section.getByRole("button", { name: `Add transaction in ${monthName(1)}` }).click();
  const modal = page.getByRole("dialog");
  await expect(modal.getByRole("button", { name: /^Everyone/ })).toHaveAttribute("aria-pressed", "true");
  await modal.getByRole("button", { name: "Close", exact: true }).click();
  await expect(modal).toBeHidden();

  // Narrowed to Alex, it opens on Alex alone.
  await main.getByRole("button", { name: /^Alex Rivera / }).click();
  await expect(main.getByRole("button", { name: /^Clear filter: Alex Rivera/ })).toBeVisible({
    timeout: 30_000,
  });
  await main
    .getByRole("region", { name: monthName(1) })
    .getByRole("button", { name: `Add transaction in ${monthName(1)}` })
    .click();
  await expect(modal.getByRole("button", { name: "Choose people" })).toHaveAttribute("aria-pressed", "true");
  await expect(modal.getByRole("checkbox", { name: "Alex Rivera" })).toBeChecked();
  await expect(modal.getByRole("checkbox", { checked: true })).toHaveCount(1);
});

test("the month header's + adds a line to THAT month", async ({ page }) => {
  const label = unique("Back-dated checkout fee");
  await signIn(page, "robin@vffclub.test");
  await gotoTab(page, "/finances", "Finances");
  await openView(page, "Club");

  const main = page.getByRole("main");
  // Last month: always loaded on the first page (three months at a time).
  const section = main.getByRole("region", { name: monthName(1) });
  await section.getByRole("button", { name: `Add transaction in ${monthName(1)}` }).click();

  const modal = page.getByRole("dialog");
  await expect(modal.getByText(monthName(1))).toBeVisible();
  // The date box opens on the LAST day of the month the header named.
  const date = modal.getByLabel("Date");
  const lastMonthEnd = new Date(new Date().getFullYear(), new Date().getMonth(), 0);
  expect(await date.inputValue()).toBe(
    `${lastMonthEnd.getFullYear()}-${String(lastMonthEnd.getMonth() + 1).padStart(2, "0")}-${String(lastMonthEnd.getDate()).padStart(2, "0")}`
  );

  await mode(modal, "Charge");
  await modal.getByRole("button", { name: "Choose people" }).click();
  await modal.getByRole("checkbox", { name: "Alex Rivera" }).check();
  await modal.getByLabel("What for").fill(label);
  await modal.getByLabel("Total", { exact: true }).fill("12.00");
  await modal.getByRole("button", { name: "Charge 1 person" }).click();
  await expect(modal).toBeHidden({ timeout: 30_000 });

  // It lands under last month's header, not this month's.
  await expect(section.getByRole("row").filter({ hasText: label })).toBeVisible({
    timeout: 30_000,
  });
  await expect(
    main.getByRole("region", { name: monthName(0) }).getByRole("row").filter({ hasText: label })
  ).toHaveCount(0);
});

test("a line can be back-dated into an earlier month from this month's +", async ({ page }) => {
  const label = unique("Back-dated club fees");
  await signIn(page, "robin@vffclub.test");
  await gotoTab(page, "/finances", "Finances");

  const modal = await openAdd(page);
  await expect(modal.getByText(monthName(0))).toBeVisible();
  await mode(modal, "Charge");
  await modal.getByRole("button", { name: "Choose people" }).click();
  await modal.getByRole("checkbox", { name: "Alex Rivera" }).check();
  await modal.getByLabel("What for").fill(label);
  await modal.getByLabel("Total", { exact: true }).fill("9.00");
  // Two months back: not this month, and not the header it was opened from.
  const then = new Date(new Date().getFullYear(), new Date().getMonth() - 2, 15);
  await modal
    .getByLabel("Date")
    .fill(`${then.getFullYear()}-${String(then.getMonth() + 1).padStart(2, "0")}-15`);
  // The subtitle follows the date, naming the month the line will land in.
  await expect(modal.getByText(monthName(2))).toBeVisible();
  await modal.getByRole("button", { name: "Charge 1 person" }).click();
  await expect(modal).toBeHidden({ timeout: 30_000 });

  const lines = await ledgerLines(page, true);
  const line = lines.find((l) => l.description === label);
  expect(line?.period).toBe(
    `${then.getFullYear()}-${String(then.getMonth() + 1).padStart(2, "0")}`
  );
});

test("voiding a line asks first, then strikes it through rather than deleting it", async ({
  page,
}) => {
  const label = unique("Charged in error");
  await signIn(page, "robin@vffclub.test");
  await addCharge(page, {
    memberId: await memberId(page, "Alex Rivera"),
    description: label,
    amountDollars: 15,
  });
  await gotoTab(page, "/finances", "Finances");
  await openView(page, "Club");

  const main = page.getByRole("main");
  const row = main.getByRole("row").filter({ hasText: label });
  await expect(row).toBeVisible({ timeout: 30_000 });

  // No dialog: the row is struck through on the spot. (Wait for the save
  // itself before the reload below: the row changes before the server has
  // it, by design.)
  const saved = page.waitForResponse(
    (r) => r.url().includes("/api/finances/charges/") && r.request().method() === "PATCH"
  );
  await row.getByRole("button", { name: "Void" }).click();
  expect((await saved).ok()).toBe(true);
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(row).toHaveAttribute("data-state", "voided");
  await expect(row.getByText("voided")).toBeVisible();

  // The line stays on the statement — the trail of what was charged and unwound
  // is the point, so a void is not a delete. And it sticks on the server.
  await page.reload();
  await expect(main.getByRole("heading", { name: "Your balance" })).toBeVisible({
    timeout: 60_000,
  });
  await openView(page, "Club");
  await expect(row).toHaveAttribute("data-state", "voided", { timeout: 30_000 });

  await row.getByRole("button", { name: "Restore" }).click();
  await expect(row).toHaveAttribute("data-state", "open");
  await expect(row.getByRole("button", { name: "Void" })).toBeEnabled();
});

test("a payment is its own line, and brings the member's running balance down", async ({
  page,
}) => {
  const label = unique("Tiedown share");
  const paidLabel = unique("Zelle");
  await signIn(page, "robin@vffclub.test");
  await addCharge(page, {
    memberId: await memberId(page, "Alex Rivera"),
    description: label,
    amountDollars: 33,
  });
  await gotoTab(page, "/finances", "Finances");
  await openView(page, "Club");
  const main = page.getByRole("main");
  const row = main.getByRole("row").filter({ hasText: label });
  await expect(row).toBeVisible({ timeout: 30_000 });
  // There is no "paid" any more: no Paid button, no Mark all paid, no filter.
  await expect(row.getByRole("button", { name: "Paid", exact: true })).toHaveCount(0);
  await expect(main.getByRole("button", { name: "Mark all paid" })).toHaveCount(0);
  await expect(main.getByRole("switch", { name: "Show settled lines" })).toHaveCount(0);

  const owedBefore = await figure(page, "Members owe");
  const worthBefore = await figure(page, "Club balance");
  const missingBefore = await unsettled(page);

  const modal = await openAdd(page);
  await mode(modal, "Payment");
  await modal.getByLabel("Member").selectOption({ label: "Alex Rivera" });
  await modal.getByLabel("What for").fill(paidLabel);
  await modal.getByLabel("Amount", { exact: true }).fill("33");
  await expect(modal.getByText("Alex Rivera's balance goes down $33.00.")).toBeVisible();
  await modal.getByRole("button", { name: "Record payment" }).click();
  await expect(modal).toBeHidden({ timeout: 30_000 });

  const paymentRow = main.getByRole("row").filter({ hasText: paidLabel });
  await expect(paymentRow).toBeVisible({ timeout: 30_000 });
  await expect(paymentRow).toContainText("Payment");
  await expect(paymentRow).toContainText("-$33.00");
  // The charge itself is untouched.
  await expect(row).toHaveAttribute("data-state", "open");

  // The member owes less, and the club holds more.
  await expect.poll(() => figure(page, "Members owe")).toBe(owedBefore - 3300);
  await expect.poll(() => figure(page, "Club balance")).toBe(worthBefore + 3300);
  await expect.poll(() => unsettled(page)).toBe(missingBefore - 3300);

  // Voiding the payment puts the balance back.
  await paymentRow.getByRole("button", { name: "Void" }).click();
  await expect.poll(() => figure(page, "Members owe")).toBe(owedBefore);
  await expect.poll(() => figure(page, "Club balance")).toBe(worthBefore);
});

test("a month header says what that month's charges come to", async ({ page }) => {
  const a = unique("Month-end line A");
  await signIn(page, "robin@vffclub.test");
  const alex = await memberId(page, "Alex Rivera");
  await addCharge(page, { memberId: alex, description: a, amountDollars: 20, incurredOn: dayIn(2) });
  await gotoTab(page, "/finances", "Finances");
  await openView(page, "Club");

  const main = page.getByRole("main");
  const section = main.getByRole("region", { name: monthName(2) });
  await expect(section.getByRole("row").filter({ hasText: a })).toBeVisible({ timeout: 30_000 });

  // The month's member lines (payments and voided ones aside), from the API.
  const period = dayIn(2).slice(0, 7);
  const lines = (await ledgerLines(page, true)).filter(
    (c) => c.period === period && c.member !== null && c.kind !== "PAYMENT"
  );
  const expected = lines.filter((c) => !c.voided).reduce((sum, c) => sum + c.amountCents, 0);
  const money = `$${(Math.abs(expected) / 100).toLocaleString("en-US", { minimumFractionDigits: 2 })}`;
  await expect(section.getByText(`${money} owed`).first()).toBeVisible();
});

test("a line takes attachments, and opens them from the row", async ({ page }) => {
  const label = unique("Receipt line");
  await signIn(page, "robin@vffclub.test");
  const line = await addCharge(page, {
    memberId: await memberId(page, "Alex Rivera"),
    description: label,
    amountDollars: 12,
  });
  const upload = await page.request.post("/api/photos", {
    multipart: {
      subject: "charge",
      subjectId: line.id,
      file: { name: "receipt.png", mimeType: "image/png", buffer: PNG },
    },
  });
  expect(upload.status()).toBe(201);

  await gotoTab(page, "/finances", "Finances");
  await openView(page, "Club");
  const row = page.getByRole("main").getByRole("row").filter({ hasText: label });
  await expect(row).toBeVisible({ timeout: 30_000 });
  const clip = row.getByRole("button", { name: "Attachment 1" });
  await expect(clip).toBeVisible();
  // The paperclip opens it full screen; the x closes it.
  await clip.click();
  const viewer = page.getByTestId("photo-viewer");
  const shown = viewer.getByRole("img");
  await expect(shown).toBeVisible();
  const img = await page.request.get((await shown.getAttribute("src"))!);
  expect(img.status()).toBe(200);
  await viewer.getByRole("button", { name: "Close photo" }).click();
  await expect(viewer).toHaveCount(0);

  // The pencil shows it, and can take it off.
  await row.getByRole("button", { name: "Edit" }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByRole("img", { name: "Attachment" })).toBeVisible();
  // A member line has no paid date any more.
  await expect(dialog.getByLabel("Paid on")).toHaveCount(0);
  await dialog.getByRole("button", { name: "Remove attachment" }).click();
  await expect(dialog.getByRole("img", { name: "Attachment" })).toHaveCount(0);
  await dialog.getByRole("button", { name: "Save" }).click();
  await expect(dialog).toBeHidden({ timeout: 30_000 });
  await expect(row.getByRole("button", { name: "Attachment 1" })).toHaveCount(0);

  // Somebody else's line is none of another member's business.
  await signIn(page, "sam@vffclub.test");
  const again = await page.request.post("/api/photos", {
    multipart: {
      subject: "charge",
      subjectId: line.id,
      file: { name: "receipt.png", mimeType: "image/png", buffer: PNG },
    },
  });
  expect(again.status()).toBe(403);
});

test("the trash can deletes a hand-entered line after confirming", async ({ page }) => {
  const label = unique("Typo line");
  await signIn(page, "robin@vffclub.test");
  await addCharge(page, {
    memberId: await memberId(page, "Alex Rivera"),
    description: label,
    amountDollars: 9,
  });
  await gotoTab(page, "/finances", "Finances");
  await openView(page, "Club");

  const main = page.getByRole("main");
  const row = main.getByRole("row").filter({ hasText: label });
  await expect(row).toBeVisible({ timeout: 30_000 });

  // Every line has a trash can, derived ones included.
  const dues = main.getByRole("row").filter({ hasText: "Monthly membership" }).first();
  await expect(dues.getByRole("button", { name: "Delete" })).toBeVisible();

  // Cancelling the dialog changes nothing.
  await row.getByRole("button", { name: "Delete" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Close", exact: true }).click();
  await expect(row).toBeVisible();

  await row.getByRole("button", { name: "Delete" }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByText("Delete this line?")).toBeVisible();
  await expect(dialog.getByText("can’t be undone")).toBeVisible();
  await dialog.getByRole("button", { name: "Delete" }).click();
  await expect(dialog).toBeHidden({ timeout: 30_000 });
  await expect(row).toHaveCount(0);

  // Gone on the server too, not just from the screen. A reload opens on Mine.
  await page.reload();
  await expect(main.getByRole("heading", { name: "Your balance" })).toBeVisible({
    timeout: 60_000,
  });
  await openView(page, "Club");
  await expect(main.getByRole("heading", { name: "Members owe" })).toBeVisible();
  await expect(main.getByRole("row").filter({ hasText: label })).toHaveCount(0);
});

test("the pencil corrects a line's amount and wording", async ({ page }) => {
  const label = unique("Pencil line");
  const fixed = unique("Pencil fixed");
  await signIn(page, "robin@vffclub.test");
  await addCharge(page, {
    memberId: await memberId(page, "Alex Rivera"),
    description: label,
    amountDollars: 9,
  });
  await gotoTab(page, "/finances", "Finances");
  await openView(page, "Club");
  const main = page.getByRole("main");
  const row = main.getByRole("row").filter({ hasText: label });
  await expect(row).toBeVisible({ timeout: 30_000 });

  await row.getByRole("button", { name: "Edit" }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByText("Edit line")).toBeVisible();
  await dialog.getByLabel("What for").fill(fixed);
  await dialog.getByLabel("Amount").fill("12.34");
  await dialog.getByRole("button", { name: "Save" }).click();
  await expect(dialog).toBeHidden({ timeout: 30_000 });
  const edited = main.getByRole("row").filter({ hasText: fixed });
  await expect(edited).toContainText("$12.34");

});

test("a club line's pencil takes the day the club paid it out", async ({ page }) => {
  const label = unique("Club paid out");
  await signIn(page, "robin@vffclub.test");
  await addCharge(page, { club: true, description: label, amountDollars: -25 });
  await gotoTab(page, "/finances", "Finances");
  await openView(page, "Club");
  const main = page.getByRole("main");
  const row = main.getByRole("row").filter({ hasText: label });
  await expect(row).toBeVisible({ timeout: 30_000 });

  await row.getByRole("button", { name: "Edit" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("Paid on").fill("2026-01-07");
  await dialog.getByRole("button", { name: "Save" }).click();
  await expect(dialog).toBeHidden({ timeout: 30_000 });
  await expect(row).toContainText("paid");

  const ledger = await (await page.request.get("/api/finances/ledger?all=1&months=1")).json();
  const line = ledger.months
    .flatMap((m: { charges: { description: string; paidAt: string | null }[] }) => m.charges)
    .find((c: { description: string }) => c.description === label);
  expect(new Date(line.paidAt).getDate()).toBe(7);
});

test("deleting a DERIVED line sticks — the month's next read doesn't rebuild it", async ({
  page,
}) => {
  await signIn(page, "robin@vffclub.test");
  // Somebody else's dues this month (the seeded rule starts this month):
  // nobody else in the suite reads them.
  const roster: { name: string; clubMember: boolean }[] = await page.request
    .get("/api/members")
    .then((r) => r.json());
  const victim = roster
    .filter((m) => m.clubMember)
    .map((m) => m.name)
    .find((n) => !["Alex Rivera", "Robin Patel", "Club Admin"].includes(n))!;

  await gotoTab(page, "/finances", "Finances");
  await openView(page, "Club");
  const main = page.getByRole("main");
  const section = main.getByRole("region", { name: monthName(0) });
  const row = section
    .getByRole("row")
    .filter({ hasText: victim })
    .filter({ hasText: "Monthly membership" });
  await expect(row).toHaveCount(1, { timeout: 30_000 });
  const owedBefore = await figure(page, "Members owe");
  const wasOpen = (await row.getAttribute("data-state")) === "open";

  await row.getByRole("button", { name: "Delete" }).click();
  const dialog = page.getByRole("dialog");
  // It says why this one is different from a hand-entered line.
  await expect(dialog.getByText("won’t be rebuilt from its recurring rule")).toBeVisible();
  await dialog.getByRole("button", { name: "Delete" }).click();
  await expect(dialog).toBeHidden({ timeout: 30_000 });
  await expect(row).toHaveCount(0);
  if (wasOpen) {
    // "Members owe" counts each member's balance only down to zero, so the
    // figure falls by the full $250 only if this member had no credit to set
    // against it. Whether they do depends on the seed's flights near today's
    // date — the victim picked here had $113.88 of credit in October 2026,
    // and the old exact `toBe(owedBefore - 25_000)` failed every run that
    // month. What this test is FOR is that the summary moves on the spot, and
    // by no more than the line was worth.
    await expect.poll(() => figure(page, "Members owe")).toBeLessThan(owedBefore);
    expect(await figure(page, "Members owe")).toBeGreaterThanOrEqual(owedBefore - 25_000);
  }

  // Reading the books is what materialises dues — and it must NOT write this
  // one back. Reload twice to be sure the read really ran.
  for (let i = 0; i < 2; i++) {
    await page.reload();
    await expect(main.getByRole("heading", { name: "Your balance" })).toBeVisible({
      timeout: 60_000,
    });
  }
  await openView(page, "Club");
  await expect(main.getByRole("region", { name: monthName(0) })).toBeVisible({ timeout: 30_000 });
  await expect(row).toHaveCount(0);
  // Nor on the monthly statement API.
  const res = await page.request
    .get(`/api/finances?period=${dayIn(0).slice(0, 7)}&all=1`)
    .then((r) => r.json());
  const mine = res.statements.find(
    (st: { member: { name: string } }) => st.member.name === victim
  );
  expect(
    mine.charges.filter((c: { description: string }) => c.description === "Monthly membership")
  ).toHaveLength(0);
});

test("club funds move the club's balance on the spot, and touch no member", async ({
  page,
}) => {
  const label = unique("Annual insurance premium");
  await signIn(page, "robin@vffclub.test");
  await gotoTab(page, "/finances", "Finances");
  await openView(page, "Club");

  const main = page.getByRole("main");
  await expect(main.getByRole("heading", { name: "Club balance" })).toBeVisible();
  // There is no separate "club-level" figure: a line with no member IS the
  // club's balance.
  await expect(main.getByRole("heading", { name: "Club-level lines" })).toHaveCount(0);
  const balanceBefore = await figure(page, "Club balance");
  const missingBefore = await unsettled(page);
  const owedBefore = await figure(page, "Members owe");

  const modal = await openAdd(page);
  await mode(modal, "Club funds");
  await modal.getByRole("button", { name: /^Money out/ }).click();
  await modal.getByLabel("What for").fill(label);
  await modal.getByLabel("Amount", { exact: true }).fill("1200");
  await expect(modal.getByText("The club balance goes down $1,200.00.")).toBeVisible();
  await modal.getByRole("button", { name: "Take from club" }).click();
  await expect(modal).toBeHidden({ timeout: 30_000 });

  // On the month's list with the other lines, belonging to nobody.
  const row = main
    .getByRole("region", { name: monthName(0) })
    .getByRole("row")
    .filter({ hasText: label });
  await expect(row).toBeVisible({ timeout: 30_000 });
  await expect(row).toHaveAttribute("data-state", "open");

  // It counts at once: the balance drops, nothing becomes "missing", no
  // member's figure moves.
  await expect.poll(() => figure(page, "Club balance")).toBe(balanceBefore - 120_000);
  expect(await unsettled(page)).toBe(missingBefore);
  expect(await figure(page, "Members owe")).toBe(owedBefore);

  // Voiding takes it back out of the balance; restoring puts it back.
  await row.getByRole("button", { name: "Void" }).click();
  await expect.poll(() => figure(page, "Club balance")).toBe(balanceBefore);
  await row.getByRole("button", { name: "Restore" }).click();
  await expect.poll(() => figure(page, "Club balance")).toBe(balanceBefore - 120_000);

  // By month names it "Club" in the member column.
  await openView(page, "Club");
  const monthRow = main.getByRole("row").filter({ hasText: label });
  await expect(monthRow.getByRole("cell", { name: "Club", exact: true })).toBeVisible();

  // Deleting it — the one confirmed action — gives the balance back.
  await monthRow.getByRole("button", { name: "Delete" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Delete" }).click();
  await expect.poll(() => figure(page, "Club balance")).toBe(balanceBefore);

  // Nobody's statement shows it.
  await signIn(page, "alex@vffclub.test");
  await gotoTab(page, "/finances", "Finances");
  await expect(page.getByRole("main").getByRole("heading", { name: "Your balance" })).toBeVisible();
  await expect(page.getByRole("main").getByText(label)).toHaveCount(0);
});

test("a member chip narrows both club views to that member, with a loader while it does", async ({
  page,
}) => {
  await signIn(page, "robin@vffclub.test");
  await gotoTab(page, "/finances", "Finances");
  await openView(page, "Club");
  const main = page.getByRole("main");
  await expect(main.getByRole("heading", { name: "Club balance" })).toBeVisible();

  // Slow the narrowed read down so the loader is certainly on screen to see.
  await page.route("**/api/finances/ledger?*member=*", async (route) => {
    await new Promise((resolve) => setTimeout(resolve, 1200));
    await route.continue();
  });

  const chip = main.getByRole("button", { name: /^Alex Rivera / });
  await chip.click();
  await expect(main.getByRole("status", { name: "Filtering" })).toBeVisible();
  await expect(main.getByRole("status", { name: "Filtering" })).toBeHidden({ timeout: 30_000 });
  await expect(chip).toHaveAttribute("aria-pressed", "true");
  await expect(main.getByRole("button", { name: "Clear filter: Alex Rivera" })).toBeVisible();

  // The summary stays club-wide — it's what the chips come from.
  await expect(main.getByRole("button", { name: /^Robin Patel / })).toBeVisible();

  // The months narrow: every member cell is Alex.
  await expect(main.getByRole("status", { name: "Filtering" })).toBeHidden({ timeout: 30_000 });
  const cells = main.getByRole("row").locator("td:nth-child(2)");
  await expect(cells.first()).toBeVisible();
  expect(new Set(await cells.allTextContents())).toEqual(new Set(["Alex Rivera"]));

  // Clearing it brings everyone back.
  await main.getByRole("button", { name: "Clear filter: Alex Rivera" }).click();
  await expect(main.getByRole("status", { name: "Filtering" })).toBeHidden({ timeout: 30_000 });
  await expect
    .poll(async () => new Set(await cells.allTextContents()).size)
    .toBeGreaterThan(1);

  // And "Me" never carries a club filter.
  await chip.click();
  await expect(chip).toHaveAttribute("aria-pressed", "true");
  await openView(page, "Me");
  await openView(page, "Club");
  await expect(main.getByRole("button", { name: /^Alex Rivera / })).toHaveAttribute(
    "aria-pressed",
    "false"
  );
});

test("money boxes carry a $ and fill in the cents; each person's share is bold", async ({
  page,
}) => {
  await signIn(page, "robin@vffclub.test");
  await gotoTab(page, "/finances", "Finances");
  const modal = await openAdd(page);
  await mode(modal, "Charge");
  // The tabs are single words.
  const tabs = modal.getByRole("group", { name: "What kind of money" }).getByRole("button");
  await expect(tabs).toHaveText(["Reimburse", "Charge", "Club funds", "Payment", "Recurring"]);

  const total = modal.getByLabel("Total", { exact: true });
  await expect(modal.getByText("$", { exact: true })).toBeVisible();
  // Junk is refused as it's typed; leaving the box fills in the cents.
  await total.pressSequentially("5a9,0");
  await expect(total).toHaveValue("590");
  await modal.getByLabel("What for").click();
  await expect(total).toHaveValue("590.00");

  await modal.getByRole("button", { name: "Choose people" }).click();
  const boxes = modal.getByRole("checkbox");
  for (let i = 0; i < 3; i++) await boxes.nth(i).check();
  // $590 three ways: the per-person figures are the bold ones.
  const preview = modal.getByRole("status");
  await expect(preview).toHaveText("$590.00 split 3 ways: 2 × $196.67 and 1 × $196.66.");
  await expect(preview.locator("strong")).toHaveText(["$196.67", "$196.66"]);
  await modal.getByRole("button", { name: "Close", exact: true }).click();
});

test("a club line has to be asked for by name", async ({ page }) => {
  await signIn(page, "robin@vffclub.test");
  // No memberId and no `club: true` is still "pick a member" — a form that
  // forgot the field must not quietly file against the club.
  const missing = await page.request.post("/api/finances/charges", {
    data: { description: "Forgot the member", amountDollars: 5 },
  });
  expect(missing.status()).toBe(400);
  const both = await page.request.post("/api/finances/charges", {
    data: {
      club: true,
      memberId: await memberId(page, "Alex Rivera"),
      description: "Both",
      amountDollars: 5,
    },
  });
  expect(both.status()).toBe(400);

  const made = await addCharge(page, {
    club: true,
    description: unique("API club line"),
    amountDollars: 5,
  });
  expect(made.member).toBeNull();
  await page.request.delete(`/api/finances/charges/${made.id}`);
});

test("older months load as you scroll, under a header that sticks", async ({ page }) => {
  const label = unique("Old annual share");
  await signIn(page, "robin@vffclub.test");
  // Eight months back: well past the first page (three months), so it can
  // only appear once the page has fetched older months on its own.
  await addCharge(page, {
    memberId: await memberId(page, "Alex Rivera"),
    description: label,
    amountDollars: 70,
    incurredOn: dayIn(8),
  });

  await signIn(page, "alex@vffclub.test");
  await gotoTab(page, "/finances", "Finances");
  const main = page.getByRole("main");
  await expect(main.getByRole("heading", { name: "Your balance" })).toBeVisible();

  const header = main.getByRole("heading", { name: monthName(8), exact: true });

  // Scroll the app's one scroller (the window never moves) until it arrives.
  await expect
    .poll(
      async () => {
        await page.evaluate(() => {
          const el = document.getElementById("app-scroll");
          el?.scrollTo(0, el.scrollHeight);
        });
        return header.count();
      },
      { timeout: 60_000 }
    )
    .toBe(1);

  const row = main.getByRole("row").filter({ hasText: label });
  await expect(row).toBeVisible();

  // Scroll into THIS month (with everything older loaded beneath it, so the
  // scroller has room to go): its header must be parked at the top of the
  // scroller rather than scrolled away with the rows.
  const current = main.getByRole("heading", { name: monthName(0), exact: true });
  const bar = current.locator("xpath=ancestor::div[contains(@class, 'sticky')][1]");
  expect(await bar.evaluate((el) => getComputedStyle(el).position)).toBe("sticky");
  const offsets = await bar.evaluate((el) => {
    const scroller = document.getElementById("app-scroll")!;
    const section = el.closest("section")!;
    scroller.scrollTop +=
      section.getBoundingClientRect().top - scroller.getBoundingClientRect().top + 60;
    return {
      scroller: scroller.getBoundingClientRect().top,
      section: section.getBoundingClientRect().top,
    };
  });
  // The section itself has scrolled up past the top…
  expect(offsets.section).toBeLessThan(offsets.scroller);
  // …and the header hasn't gone with it.
  await expect
    .poll(async () => Math.round(((await bar.boundingBox())?.y ?? -999) - offsets.scroller))
    .toBe(0);
});

test("the ledger API pages back a few months at a time until the books start", async ({
  page,
}) => {
  await signIn(page, "alex@vffclub.test");
  const first = await page.request.get("/api/finances/ledger").then((r) => r.json());
  // Newest first, three months, and the summary only on the first page.
  expect(first.months).toHaveLength(3);
  expect(first.months[0].period >= first.months[2].period).toBe(true);
  expect(first.summary).not.toBeNull();

  const seen: string[] = first.months.map((m: { period: string }) => m.period);
  let before: string | null = first.nextBefore;
  let guard = 0;
  while (before && guard++ < 100) {
    const next = await page.request
      .get(`/api/finances/ledger?before=${before}`)
      .then((r) => r.json());
    expect(next.summary).toBeNull();
    // Each page starts the month before the last one ended — no gaps, no repeats.
    expect(next.months[0].period < seen[seen.length - 1]).toBe(true);
    seen.push(...next.months.map((m: { period: string }) => m.period));
    before = next.nextBefore;
  }
  expect(before).toBeNull();
  expect(new Set(seen).size).toBe(seen.length);
});

/**
 * Read a downloaded .xlsx as text. The app's writer is STORE-only (no
 * compression — see lib/xlsx.ts), so every cell's text sits in the file as-is
 * and a substring check is a real check of what's in the spreadsheet.
 */
async function downloadedText(download: import("@playwright/test").Download): Promise<string> {
  const path = await download.path();
  const fs = await import("node:fs/promises");
  return (await fs.readFile(path)).toString("latin1");
}

test("a member's export asks for months and kinds, and holds only their own lines", async ({
  page,
}) => {
  await signIn(page, "alex@vffclub.test");
  await gotoTab(page, "/finances", "Finances");
  const main = page.getByRole("main");
  await expect(main.getByRole("heading", { name: "Your balance" })).toBeVisible();

  await main.getByRole("button", { name: "Export", exact: true }).click();
  const modal = page.getByRole("dialog");
  // Defaults: all time, every kind; no People section for a member.
  await expect(modal.getByLabel("Months")).toHaveValue("all");
  for (const kind of ["Dues", "Flight time", "Reimbursement"]) {
    await expect(modal.getByRole("checkbox", { name: kind })).toBeChecked();
  }
  await expect(modal.getByText("People")).toHaveCount(0);

  await modal.getByLabel("Months").selectOption("this-month");
  const [download] = await Promise.all([
    page.waitForEvent("download"),
    modal.getByRole("button", { name: "Download .xlsx" }).click(),
  ]);
  const thisMonth = dayIn(0).slice(0, 7);
  expect(download.suggestedFilename()).toBe(`finances-${thisMonth}-mine.xlsx`);
  const text = await downloadedText(download);
  expect(text).toContain("Monthly membership");
  expect(text).toContain("Alex Rivera");
  expect(text).not.toContain("Robin Patel");
  await expect(modal).toBeHidden();
});

test("the Finance Officer's export narrows to chosen people and kinds", async ({ page }) => {
  await signIn(page, "robin@vffclub.test");
  await gotoTab(page, "/finances", "Finances");
  await openView(page, "Club");
  const main = page.getByRole("main");

  await main.getByRole("button", { name: "Export", exact: true }).click();
  const modal = page.getByRole("dialog");
  await expect(modal.getByRole("button", { name: "Everyone" })).toHaveAttribute(
    "aria-pressed",
    "true"
  );

  // Dues only, Alex only, this month.
  await modal.getByLabel("Months").selectOption("this-month");
  await modal.getByRole("button", { name: "Clear all" }).click();
  await modal.getByRole("checkbox", { name: "Dues" }).check();
  await modal.getByRole("button", { name: "Choose people" }).click();
  await modal.getByRole("checkbox", { name: "Alex Rivera" }).check();

  const [download] = await Promise.all([
    page.waitForEvent("download"),
    modal.getByRole("button", { name: "Download .xlsx" }).click(),
  ]);
  expect(download.suggestedFilename()).toBe(`finances-${dayIn(0).slice(0, 7)}-club.xlsx`);
  const text = await downloadedText(download);
  expect(text).toContain("Alex Rivera");
  expect(text).toContain("Dues");
  // Nobody else, and no other kind of line.
  expect(text).not.toContain("Robin Patel");
  expect(text).not.toContain("Flight time");

  // Asking for nothing is refused in the window rather than downloading an
  // empty file.
  await main.getByRole("button", { name: "Export", exact: true }).click();
  await modal.getByRole("button", { name: "Clear all" }).click();
  await modal.getByRole("button", { name: "Download .xlsx" }).click();
  await expect(modal.getByText("Pick at least one line item.")).toBeVisible();
  await modal.getByRole("button", { name: "Close", exact: true }).click();
});

test("an all-time export reads every month, not just the ones scrolled to", async ({
  page,
}) => {
  const label = unique("Ancient fee");
  await signIn(page, "robin@vffclub.test");
  // Twenty months back: far beyond the three the page loads first.
  await addCharge(page, {
    memberId: await memberId(page, "Alex Rivera"),
    description: label,
    amountDollars: 3,
    incurredOn: dayIn(20),
  });
  await gotoTab(page, "/finances", "Finances");
  await openView(page, "Club");
  const main = page.getByRole("main");
  await expect(main.getByRole("row").filter({ hasText: label })).toHaveCount(0);

  await main.getByRole("button", { name: "Export", exact: true }).click();
  const modal = page.getByRole("dialog");
  const [download] = await Promise.all([
    page.waitForEvent("download"),
    modal.getByRole("button", { name: "Download .xlsx" }).click(),
  ]);
  expect(download.suggestedFilename()).toMatch(/^finances-\d{4}-\d{2}-to-\d{4}-\d{2}-club\.xlsx$/);
  expect(await downloadedText(download)).toContain(label);
});

// A tach span no seeded flight comes near: the log is real club history, all of
// it short local hops, so a 7.3-hour entry can't collide with one of theirs and
// the amounts below are unambiguous in the UI.
const E2E_NOTE = "ledger e2e";
const HOURLY_CENTS = 13_500; // the seeded rate, $135.00/hr

test("filing a flight bills the tach hours and credits the fuel", async ({
  page,
}) => {
  await signIn(page);

  // Filed through the API rather than the post-flight form: this test is about
  // the ledger, and driving another page's whole UI to set up a precondition is
  // how a spec ends up failing for reasons that have nothing to do with it.
  // page.request shares the browser's cookies, so this is the signed-in admin.
  const aircraft = await page.request.get("/api/aircraft").then((r) => r.json());

  // Clear anything a previous attempt filed. Playwright retries this spec, and
  // without this each attempt would add another flight — and another pair of
  // ledger lines — to the same statement.
  const existing = await page.request
    .get("/api/flights?limit=500")
    .then((r) => r.json());
  for (const flight of existing) {
    if (flight.notes === E2E_NOTE) {
      await page.request.delete(`/api/flights/${flight.id}`);
    }
  }

  // An open session left by an earlier spec would be FINISHED by this POST
  // rather than a fresh row being filed — same numbers, different id, and a
  // test that reads as flaky. See clearOpenSessions.
  await clearOpenSessions(page);

  const filed = await page.request.post("/api/flights", {
    data: {
      aircraftId: aircraft[0].id,
      tachStart: 2000,
      tachEnd: 2007.3, // 7.3 tach hr × $135.00 = $985.50
      landings: 1,
      fuelAddedGal: 20,
      fuelCostDollars: 88.4,
      notes: E2E_NOTE,
    },
  });
  expect(filed.ok()).toBeTruthy();
  const flightId = (await filed.json()).id;

  await gotoTab(page, "/finances", "Finances");
  const main = page.getByRole("main");

  const hours = main.getByRole("row").filter({ hasText: "Flight time" });
  await expect(hours.getByText("$985.50")).toBeVisible({ timeout: 30_000 });

  // Fuel the pilot bought is money the club owes back, so it's stored negative.
  const fuel = main.getByRole("row").filter({ hasText: "Fuel credit" });
  await expect(fuel.getByText("-$88.40")).toBeVisible();

  /** This flight's own ledger lines, straight from the statement API. */
  async function chargesForFlight() {
    const statement = await page.request
      .get("/api/finances")
      .then((r) => r.json());
    return statement.statements
      .flatMap((s: { charges: unknown[] }) => s.charges)
      .filter((c: { flightId: string | null }) => c.flightId === flightId);
  }

  // Exactly one of each kind — the unique index on (flightId, kind) is what
  // guarantees it, and it's the reason correcting a flight can't double-bill.
  const lines = await chargesForFlight();
  expect(
    lines.map((c: { kind: string; amountCents: number }) => [
      c.kind,
      c.amountCents,
    ])
  ).toEqual(
    expect.arrayContaining([
      ["FLIGHT", Math.round(7.3 * HOURLY_CENTS)],
      ["FUEL_CREDIT", -8_840],
    ])
  );
  expect(lines).toHaveLength(2);

  // Correcting the flight REBUILDS its lines rather than adding a second pair.
  const patched = await page.request.patch(`/api/flights/${flightId}`, {
    data: { tachEnd: 2005.5 }, // now 5.5 hr = $742.50
  });
  expect(patched.ok()).toBeTruthy();

  const rebuilt = await chargesForFlight();
  expect(rebuilt).toHaveLength(2);
  expect(
    rebuilt.find((c: { kind: string }) => c.kind === "FLIGHT").amountCents
  ).toBe(Math.round(5.5 * HOURLY_CENTS));

  await page.reload();
  await expect(main.getByRole("heading", { name: "Your balance" })).toBeVisible({
    timeout: 60_000,
  });
  await expect(hours.getByText("$742.50")).toBeVisible({ timeout: 30_000 });
  await expect(hours.getByText("$985.50")).toBeHidden();

  // Deleting a derived line tombstones it: correcting the flight again must
  // rebuild the fuel credit but NOT the deleted flight-time charge.
  const flightLine = rebuilt.find((c: { kind: string }) => c.kind === "FLIGHT");
  const deleted = await page.request.delete(`/api/finances/charges/${flightLine.id}`);
  expect(deleted.ok()).toBeTruthy();
  const again = await page.request.patch(`/api/flights/${flightId}`, {
    data: { tachEnd: 2006 },
  });
  expect(again.ok()).toBeTruthy();
  const afterDelete = await chargesForFlight();
  expect(afterDelete.map((c: { kind: string }) => c.kind)).toEqual(["FUEL_CREDIT"]);
});

// ── Invoices ────────────────────────────────────────────────────────────────
// The e2e server runs with EMAIL_DRIVER=log, so "sent" means printed to the
// server log: nobody is mailed. What's under test is the window — the
// preview, choosing people, the confirmation, the result — and the record
// that stops the same month going out twice.

test("the Finance Officer emails one member this month's invoice", async ({ page }) => {
  await signIn(page, "robin@vffclub.test");
  await gotoTab(page, "/finances", "Finances");
  await openView(page, "Club");

  const main = page.getByRole("main");
  await main.getByRole("button", { name: "Send invoices" }).click();
  const window = page.getByRole("dialog").filter({ hasText: "Send invoices" });
  await expect(window).toBeVisible();

  // Last month is the default; this month has the seeded dues for everyone.
  await window.getByLabel("Statement").selectOption({ label: `${monthName()} (so far)` });
  const recipients = window.getByRole("list", { name: "Recipients" });
  await expect(recipients.getByText("Alex Rivera")).toBeVisible();

  await window.getByRole("button", { name: "Choose people", exact: true }).click();
  // Nobody is picked yet, so there is nothing to send.
  await expect(window.getByRole("button", { name: "Send", exact: true })).toBeDisabled();
  await recipients
    .getByRole("listitem")
    .filter({ hasText: "Alex Rivera" })
    .getByRole("checkbox")
    .check();
  await window.getByRole("button", { name: "Send 1 invoice", exact: true }).click();

  // A bulk action that leaves the app asks first.
  const confirm = page.getByRole("dialog").filter({ hasText: "Email 1 invoice?" });
  await expect(confirm).toContainText("Alex Rivera gets their");
  await confirm.getByRole("button", { name: "Send", exact: true }).click();

  const done = page.getByRole("dialog").filter({ hasText: "Invoices sent" });
  await expect(done.getByRole("status")).toHaveText("Sent 1 invoice.");
  await expect(done).toContainText("alex@vffclub.test");
  await done.getByRole("button", { name: "Close", exact: true }).click();

  // The send is recorded, and the window says so beside the name next time.
  const preview = await page.request
    .get(`/api/finances/invoices?scope=${thisPeriod()}`)
    .then((r) => r.json());
  const alex = preview.recipients.find(
    (r: { member: { name: string } }) => r.member.name === "Alex Rivera"
  );
  expect(alex.lastSentAt).not.toBeNull();
  await main.getByRole("button", { name: "Send invoices" }).click();
  const again = page.getByRole("dialog").filter({ hasText: "Send invoices" });
  await again.getByLabel("Statement").selectOption({ label: `${monthName()} (so far)` });
  await expect(
    again.getByRole("list", { name: "Recipients" }).getByRole("listitem").filter({
      hasText: "Alex Rivera",
    })
  ).toContainText("Sent ");
});

test("a member can't send invoices, on the page or through the API", async ({ page }) => {
  await signIn(page, "alex@vffclub.test");
  await gotoTab(page, "/finances", "Finances");
  const main = page.getByRole("main");
  await expect(main.getByRole("heading", { name: "Your balance" })).toBeVisible();
  await expect(main.getByRole("button", { name: "Send invoices" })).toHaveCount(0);

  const preview = await page.request.get("/api/finances/invoices?scope=all");
  expect(preview.status()).toBe(403);
  const send = await page.request.post("/api/finances/invoices", { data: { scope: "all" } });
  expect(send.status()).toBe(403);
});

test("the Finance Officer sets the club balance, and later lines move from it", async ({
  page,
}) => {
  await signIn(page, "robin@vffclub.test");
  await gotoTab(page, "/finances", "Finances");
  await openView(page, "Club");
  const main = page.getByRole("main");

  // Type what the bank says. The figure becomes exactly that.
  await main.getByRole("button", { name: "Change club balance" }).click();
  const modal = page.getByRole("dialog");
  await expect(modal.getByText("Set club balance")).toBeVisible();
  await modal.getByLabel("Club balance").fill("4321.09");
  await modal.getByRole("button", { name: "Save" }).click();
  await expect(modal).toBeHidden({ timeout: 30_000 });
  await expect.poll(() => figure(page, "Club balance")).toBe(432109);

  // The reset is on the books as a club line saying what it did.
  await expect(main.getByText(/Club balance set to \$4,321\.09 \(was/).first()).toBeVisible();

  // And it's the new starting point: money in afterwards adds to it.
  await addCharge(page, { club: true, description: unique("After the reset"), amountDollars: 10 });
  await page.reload();
  await openView(page, "Club");
  await expect.poll(() => figure(page, "Club balance")).toBe(433109);
});

test("only an officer can set the club balance", async ({ page }) => {
  await signIn(page, "alex@vffclub.test");
  const res = await page.request.post("/api/finances/balance", {
    data: { balanceDollars: 1 },
  });
  expect(res.status()).toBe(403);
  await gotoTab(page, "/finances", "Finances");
  await expect(
    page.getByRole("main").getByRole("button", { name: "Change club balance" })
  ).toHaveCount(0);
});

test("every club member is listed and invoiced, even at $0.00", async ({ page }) => {
  await signIn(page, "robin@vffclub.test");
  const roster: { id: string; name: string; clubMember?: boolean }[] = await page.request
    .get("/api/members")
    .then((r) => r.json());
  const flying = roster.filter((m) => m.clubMember !== false);

  // The club summary names every one of them, whatever they owe.
  const ledger = await page.request.get("/api/finances/ledger?all=1").then((r) => r.json());
  const listed = new Set(
    ledger.summary.members.map((m: { member: { id: string } }) => m.member.id)
  );
  for (const m of flying) expect(listed.has(m.id), m.name).toBe(true);

  // And the invoice run skips nobody for having nothing on their statement.
  const preview = await page.request.get("/api/finances/invoices?scope=all").then((r) => r.json());
  for (const r of preview.recipients as { skipReason: string | null }[]) {
    expect(r.skipReason ?? "").not.toMatch(/^Nothing/);
  }
  expect(preview.recipients.length).toBeGreaterThanOrEqual(flying.length);

  // On the page, a settled member's chip reads $0.00 rather than vanishing.
  await gotoTab(page, "/finances", "Finances");
  await openView(page, "Club");
  const zero = ledger.summary.members.find(
    (m: { outstandingCents: number }) => m.outstandingCents === 0
  );
  if (zero) {
    await expect(
      page.getByRole("main").getByRole("button", { name: `${zero.member.name} $0.00` })
    ).toBeVisible();
  }
});

test("Club jumps straight to an older month", async ({ page }) => {
  await signIn(page, "robin@vffclub.test");
  // A line eight months back: well past the first page of three.
  const label = unique("Old club line");
  await addCharge(page, { club: true, description: label, amountDollars: 5, incurredOn: dayIn(8) });
  await gotoTab(page, "/finances", "Finances");
  await openView(page, "Club");
  const main = page.getByRole("main");

  // Opens as it always has: newest first, nothing chosen.
  const picker = main.getByLabel("Jump to month");
  await expect(picker).toHaveValue("");
  await expect(main.getByRole("region", { name: monthName(8) })).toHaveCount(0);

  await picker.selectOption({ label: monthName(8) });
  const target = main.getByRole("region", { name: monthName(8) });
  await expect(target).toBeInViewport({ timeout: 30_000 });
  await expect(target.getByText(label)).toBeVisible();
  // A shortcut, not a filter: it reads "Jump to month" again.
  await expect(picker).toHaveValue("");
});

// Dylan, 2026-12-08: the club owes the lessor $1,400 a month and $35 per tach
// hour, "slapped on at the end of each month vs per flight".
test("a club cost books one line on the club's books on each month's last day", async ({
  page,
}) => {
  const label = unique("Aircraft lease");
  await signIn(page, "robin@vffclub.test");
  await gotoTab(page, "/finances", "Finances");

  const modal = await openAdd(page);
  await mode(modal, "Recurring");
  await modal.getByRole("button", { name: "Open recurring charges & rate" }).click();
  const rules = page
    .getByRole("dialog")
    .filter({ has: page.getByRole("heading", { name: "Recurring charges & rate" }) });
  await rules.getByRole("button", { name: "Club pays", exact: true }).click();
  await rules.getByLabel("Name").fill(label);
  await rules.getByLabel("Paid per month").fill("1400");
  const last = new Date(new Date().getFullYear(), new Date().getMonth() - 1, 1);
  await rules
    .getByLabel("Starts")
    .fill(`${last.getFullYear()}-${String(last.getMonth() + 1).padStart(2, "0")}`);
  await rules.getByRole("button", { name: "Add", exact: true }).click();
  const row = rules.getByRole("row").filter({ hasText: label });
  await expect(row).toContainText("The club");
  await expect(row).toContainText("$1,400.00/mo");

  // Last month is booked; this month books only on its last day. Nobody is
  // billed for it.
  const today = new Date();
  const lastDayToday =
    new Date(today.getFullYear(), today.getMonth(), today.getDate() + 1).getDate() === 1;
  const booked = (await ledgerLines(page, true)).filter((c) => c.description === label);
  expect(booked).toHaveLength(lastDayToday ? 2 : 1);
  const lastMonth = booked.find((c) => c.period !== thisPeriod());
  expect(lastMonth?.amountCents).toBe(-140_000);
  expect(lastMonth?.kind).toBe("CLUB_RECURRING");
  expect(lastMonth?.member).toBeNull();
  // A second read books nothing more.
  expect(
    (await ledgerLines(page, true)).filter((c) => c.description === label)
  ).toHaveLength(booked.length);

  // A club cost can't also bill a member.
  const both = await page.request.post("/api/finances/recurring", {
    data: {
      label: "Nope",
      amountDollars: 5,
      club: true,
      memberId: await memberId(page, "Robin Patel"),
    },
  });
  expect(both.status()).toBe(400);

  // Tidy up: stop the rule, take the line off the books.
  const all: { id: string; label: string }[] = await page.request
    .get("/api/finances/recurring")
    .then((r) => r.json());
  const rule = all.find((r) => r.label === label)!;
  await page.request.patch(`/api/finances/recurring/${rule.id}`, { data: { active: false } });
  for (const line of booked) await page.request.delete(`/api/finances/charges/${line.id}`);
});

test("only the Finance Officer or an admin can add to a past month", async ({ page }) => {
  // A member may claim or charge in this month, but not back-date into one
  // that has ended (Dylan, 2026-12-16).
  await signIn(page, "alex@vffclub.test");
  const late = await page.request.post("/api/finances/charges", {
    data: { reimbursement: true, description: unique("Late claim"), amountDollars: 5, incurredOn: dayIn(1) },
  });
  expect(late.status()).toBe(403);
  const now = await page.request.post("/api/finances/charges", {
    data: { reimbursement: true, description: unique("On-time claim"), amountDollars: 5 },
  });
  expect(now.status()).toBe(201);
  // Tidy up so later specs' totals aren't moved.
  const { id } = await now.json();
  await signIn(page, "robin@vffclub.test");
  await page.request.delete(`/api/finances/charges/${id}`);

  // The Finance Officer still can.
  const officerLate = await page.request.post("/api/finances/charges", {
    data: { reimbursement: true, description: unique("Officer back-dated"), amountDollars: 5, incurredOn: dayIn(1) },
  });
  expect(officerLate.status()).toBe(201);
  await page.request.delete(`/api/finances/charges/${(await officerLate.json()).id}`);
});
