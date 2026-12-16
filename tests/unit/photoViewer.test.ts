import { describe, expect, it } from "vitest";
import { dragOffset, stepIndex, swipeStep } from "@/lib/photoViewer";

describe("swipeStep", () => {
  it("a long drag left goes to the next photo, right to the previous", () => {
    expect(swipeStep(-120, 5, 600, 400)).toBe(1);
    expect(swipeStep(120, -5, 600, 400)).toBe(-1);
  });
  it("a short slow drag stays put", () => {
    expect(swipeStep(-30, 0, 600, 400)).toBe(0);
  });
  it("a quick flick turns the photo even when short", () => {
    expect(swipeStep(-50, 0, 60, 400)).toBe(1);
  });
  it("a mostly vertical drag never turns the photo", () => {
    expect(swipeStep(-150, 200, 300, 400)).toBe(0);
  });
});

describe("stepIndex", () => {
  it("moves by one and stops at the ends", () => {
    expect(stepIndex(1, 1, 3)).toBe(2);
    expect(stepIndex(2, 1, 3)).toBe(2);
    expect(stepIndex(0, -1, 3)).toBe(0);
  });
});

describe("dragOffset", () => {
  it("follows the finger, and only a third past either end", () => {
    expect(dragOffset(-90, 0, 3)).toBe(-90);
    expect(dragOffset(90, 0, 3)).toBe(30);
    expect(dragOffset(-90, 2, 3)).toBe(-30);
  });
});
