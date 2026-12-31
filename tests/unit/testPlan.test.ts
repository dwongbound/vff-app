import { readdirSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { PASSED_JOB, everything, planSincePass } from "@/scripts/test-plan.mjs";

const changed = (...paths: string[]) => paths.map((path) => ({ path }));
const legs = (...paths: string[]) =>
  planSincePass(changed(...paths)).legs.map((l) => `${l.project}: ${l.specs}`);

describe("what CI runs on top of code that already passed", () => {
  it("runs nothing for the same code, or for docs", () => {
    for (const paths of [[], ["CLAUDE.md", "README.md", "env.example/test.env"]]) {
      expect(planSincePass(changed(...paths))).toMatchObject({ unit: false, migrations: false, legs: [] });
    }
  });

  it("runs only the browser specs that changed, on the layouts they're for", () => {
    expect(legs("tests/e2e/ifr.spec.ts", "tests/e2e/mobile.spec.ts")).toEqual([
      "desktop: tests/e2e/ifr.spec.ts",
      "iphone: tests/e2e/mobile.spec.ts",
    ]);
    expect(legs("tests/e2e/tour.spec.ts")).toHaveLength(3);
  });

  it("runs no browser at all for a unit test, or a spec that was deleted", () => {
    expect(planSincePass(changed("tests/unit/fuel.test.ts"))).toMatchObject({ unit: true, legs: [] });
    expect(planSincePass([{ path: "tests/e2e/gone.spec.ts", deleted: true }]).legs).toEqual([]);
  });

  it("runs everything for anything else", () => {
    for (const path of [
      "app/log/page.tsx",
      "lib/finance.ts",
      "app/globals.css",
      "prisma/schema.prisma",
      "package-lock.json",
      "playwright.config.ts",
      "tests/e2e/helpers.ts",
      ".github/workflows/ci.yml",
      "scripts/test-plan.mjs",
      "something-new",
    ]) {
      const { why, ...plan } = planSincePass(changed("tests/e2e/ifr.spec.ts", path));
      expect(why).toContain(path);
      expect(plan).toEqual({ unit: true, migrations: true, legs: everything("").legs });
    }
  });

  it("agrees with ci.yml and playwright.config.ts on the names they share", () => {
    expect(readFileSync(".github/workflows/ci.yml", "utf8")).toContain(`name: ${PASSED_JOB}\n`);
    const config = readFileSync("playwright.config.ts", "utf8");
    expect(config).toContain("testIgnore: /(mobile|ipad)\\.spec\\.ts/");
    expect(config).toContain("testMatch: /(ipad|tour)\\.spec\\.ts/");
    expect(config).toContain("testMatch: /(mobile|tour)\\.spec\\.ts/");
    expect(readdirSync("tests/e2e")).toEqual(
      expect.arrayContaining(["mobile.spec.ts", "ipad.spec.ts", "tour.spec.ts"]),
    );
  });
});
