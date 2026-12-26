import { describe, expect, it } from "vitest";
import { stepValue } from "@/lib/stepper";

describe("stepValue", () => {
  it("counts an empty or unreadable box from 0", () => {
    expect(stepValue("", 1)).toBe("1");
    expect(stepValue("abc", 0.5)).toBe("0.5");
  });

  it("never goes below 0", () => {
    expect(stepValue("0.5", -1)).toBe("0");
  });

  it("keeps a typed part-quart, without floating-point crumbs", () => {
    expect(stepValue("5.5", 0.5)).toBe("6");
    expect(stepValue("0.1", 0.2)).toBe("0.3");
  });
});
