// What CI needs to run for this push. The rule: the whole suite runs ONCE for a
// given set of files, not once per branch they pass through (Dylan, 2026-12-31).
//
//   exactly this code already passed        → nothing (a merge or rebase on the
//                                             way to dev, staging and main)
//   only docs changed since code that did   → nothing
//   only tests changed since code that did  → typecheck, unit tests, and just
//                                             the browser specs that changed
//   anything else, or any doubt             → everything
//
// "Already passed" is read off this workflow's own past runs, so nothing is
// stored anywhere. If GitHub can't be asked, everything runs.
import { execFileSync } from "node:child_process";
import { appendFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

/** The job that is green only when a run's code has had the whole suite. ci.yml names it. */
export const PASSED_JOB = "All tests passed";
/** An older pass is run again: some tests read today's date. */
const PASS_GOOD_FOR_DAYS = 7;

/** Files no test can see. Anything not listed here, or under tests/, is the app. */
const DOCS = [/\.md$/, /^env\.example\//, /^\.github\/dependabot\.yml$/];
const SPEC = /^tests\/e2e\/([\w-]+\.spec\.ts)$/;

// The browser legs, as in playwright.config.ts's projects. Each is its own
// runner and its own Postgres. Desktop holds three quarters of the tests, so it
// is split in three; the gate's wall clock is the slowest leg.
//
// `browser` is which engine to download. NOT uniform: Playwright's iPad and
// iPhone are Safari profiles and run on WEBKIT, which is also what members use.
const DESKTOP = { project: "desktop", browser: "chromium" };
const IPAD = { project: "ipad", browser: "webkit" };
const IPHONE = { project: "iphone", browser: "webkit" };
const leg = (project, shard, specs = "") => ({
  ...project,
  shard,
  shardKey: shard.split("/")[0],
  specs,
});
const ALL_LEGS = [
  leg(DESKTOP, "1/3"),
  leg(DESKTOP, "2/3"),
  leg(DESKTOP, "3/3"),
  leg(IPAD, "1/1"),
  leg(IPHONE, "1/1"),
];

function projectsFor(spec) {
  if (spec === "mobile.spec.ts") return [IPHONE];
  if (spec === "ipad.spec.ts") return [IPAD];
  if (spec === "tour.spec.ts") return [DESKTOP, IPAD, IPHONE];
  return [DESKTOP];
}

export function everything(why) {
  return { unit: true, migrations: true, legs: ALL_LEGS, why };
}

/**
 * The plan when `changed` is all that differs from code that passed.
 *
 * @param {{ path: string, deleted?: boolean }[]} changed
 */
export function planSincePass(changed) {
  const files = changed.filter((f) => !DOCS.some((re) => re.test(f.path)));
  if (files.length === 0) {
    return { unit: false, migrations: false, legs: [], why: "this code already passed every test" };
  }
  const specs = [];
  for (const f of files) {
    const spec = f.path.match(SPEC)?.[1];
    if (spec && !f.deleted) specs.push(spec);
    else if (!spec && !f.path.startsWith("tests/unit/")) return everything(`${f.path} changed`);
  }
  const legs = [DESKTOP, IPAD, IPHONE].flatMap((project) => {
    const mine = specs.filter((s) => projectsFor(s).includes(project));
    return mine.length ? [leg(project, "1/1", mine.map((s) => `tests/e2e/${s}`).join(" "))] : [];
  });
  return { unit: true, migrations: false, legs, why: "only tests changed since code that passed" };
}

// ── The half that asks git and GitHub ───────────────────────────────────────

const git = (...args) => execFileSync("git", args, { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim();

/** What differs from `sha`, or null when it isn't part of this branch's history. */
function changedSince(sha) {
  try {
    git("merge-base", "--is-ancestor", sha, "HEAD");
  } catch {
    return null;
  }
  // No rename detection: a moved file counts as its old path and its new one.
  return git("diff", "--name-status", "--no-renames", sha, "HEAD")
    .split("\n")
    .filter(Boolean)
    .map((line) => ({ deleted: line.startsWith("D"), path: line.split("\t")[1] }));
}

async function get(where) {
  const { GITHUB_API_URL, GITHUB_REPOSITORY, GITHUB_TOKEN } = process.env;
  const res = await fetch(`${GITHUB_API_URL}/repos/${GITHUB_REPOSITORY}/${where}`, {
    headers: { authorization: `Bearer ${GITHUB_TOKEN}`, accept: "application/vnd.github+json" },
    signal: AbortSignal.timeout(20_000),
  });
  if (!res.ok) throw new Error(`GitHub answered ${res.status}`);
  return res.json();
}

async function plan() {
  if (process.env.GITHUB_EVENT_NAME === "workflow_dispatch") return everything("run by hand");
  const since = new Date(Date.now() - PASS_GOOD_FOR_DAYS * 86_400_000).toISOString();
  const { workflow_runs } = await get(
    `actions/workflows/ci.yml/runs?status=success&per_page=100&created=${encodeURIComponent(`>=${since}`)}`,
  );
  const tree = git("rev-parse", "HEAD^{tree}");
  const candidates = workflow_runs
    // Pushes only: a run of a fork's code proves nothing about this repo's.
    .filter((r) => r.event === "push" || r.event === "workflow_dispatch")
    .map((r) => ({
      run: r,
      changed: r.head_commit?.tree_id === tree ? [] : changedSince(r.head_sha),
    }))
    .filter((c) => c.changed)
    .sort((a, b) => a.changed.length - b.changed.length);
  for (const { run, changed } of candidates) {
    const found = planSincePass(changed);
    if (found.legs === ALL_LEGS) continue;
    const { jobs } = await get(`actions/runs/${run.id}/jobs?per_page=50`);
    if (jobs.some((j) => j.name === PASSED_JOB && j.conclusion === "success")) {
      return { ...found, why: `${found.why}: ${run.html_url}` };
    }
  }
  return everything("this code hasn't passed the whole suite yet");
}

async function main() {
  const { unit, migrations, legs, why } = await plan().catch((err) =>
    everything(`couldn't look up past runs (${err.message})`),
  );
  const summary = `${why}\n\nTypecheck and unit: ${unit} · Migrations: ${migrations} · Browser legs: ${
    legs.map((l) => `${l.project} ${l.specs || l.shard}`).join(", ") || "none"
  }\n`;
  console.log(summary);
  if (!process.env.GITHUB_OUTPUT) return;
  appendFileSync(process.env.GITHUB_STEP_SUMMARY, summary);
  appendFileSync(
    process.env.GITHUB_OUTPUT,
    `unit=${unit}\nmigrations=${migrations}\ne2e=${legs.length > 0}\nlegs=${JSON.stringify(legs)}\n`,
  );
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await main();
