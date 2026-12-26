import { describe, expect, it } from "vitest";
import {
  BOARD_WIDTH,
  boardLines,
  centerLine,
  changedCells,
  scrambleSteps,
} from "@/lib/splitFlap";

describe("centerLine", () => {
  it("pads to the board's width, upper-cased", () => {
    expect(centerLine("flyers")).toBe("  FLYERS  ");
    expect(centerLine("Clear prop")).toBe("CLEAR PROP");
  });

  it("puts the odd space on the right", () => {
    expect(centerLine("abc", 6)).toBe(" ABC  ");
  });

  it("never returns a line wider than the board", () => {
    expect(centerLine("far too long for this")).toHaveLength(BOARD_WIDTH);
  });
});

describe("boardLines", () => {
  it("wraps the club name onto lines that fit", () => {
    expect(boardLines("Varda Free Flyers")).toEqual(["VARDA FREE", "  FLYERS  "]);
  });

  it("keeps every line exactly the board's width", () => {
    for (const line of boardLines("A club with a rather long name indeed")) {
      expect(line).toHaveLength(BOARD_WIDTH);
    }
  });

  it("cuts a word longer than the board instead of dropping it", () => {
    expect(boardLines("Aeronautically").join("").replace(/ /g, "")).toBe("AERONAUTICALLY");
  });

  it("is empty for empty text", () => {
    expect(boardLines("   ")).toEqual([]);
  });
});

describe("changedCells", () => {
  it("names only the cells that differ", () => {
    expect(changedCells("  FLYERS  ", "  N8318B  ")).toEqual([2, 3, 4, 5, 6, 7]);
    expect(changedCells("CLEAR PROP", "CLEAR PROP")).toEqual([]);
  });
});

describe("scrambleSteps", () => {
  it("settles left to right", () => {
    expect(scrambleSteps(0)).toBeLessThan(scrambleSteps(9));
  });
});
