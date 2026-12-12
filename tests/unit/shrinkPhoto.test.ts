import { describe, expect, it } from "vitest";
import {
  MAX_PHOTO_EDGE,
  SMALL_PHOTO_BYTES,
  fitWithin,
  jpegName,
  shouldShrink,
} from "@/lib/shrinkPhoto";

describe("fitWithin", () => {
  it("leaves an image that already fits alone", () => {
    expect(fitWithin(1600, 1200, 2000)).toEqual({ width: 1600, height: 1200 });
  });
  it("scales the longest side down to the limit, keeping the shape", () => {
    expect(fitWithin(4032, 3024, 2000)).toEqual({ width: 2000, height: 1500 });
    expect(fitWithin(3024, 4032, 2000)).toEqual({ width: 1500, height: 2000 });
  });
  it("never rounds a side to zero", () => {
    expect(fitWithin(10000, 1, 2000)).toEqual({ width: 2000, height: 1 });
  });
});

describe("shouldShrink", () => {
  it("skips a small photo within the size limit", () => {
    expect(shouldShrink(1200, 900, 200 * 1024)).toBe(false);
  });
  it("shrinks one that's too big on either count", () => {
    expect(shouldShrink(MAX_PHOTO_EDGE + 1, 900, 1000)).toBe(true);
    expect(shouldShrink(1200, 900, SMALL_PHOTO_BYTES + 1)).toBe(true);
  });
});

describe("jpegName", () => {
  it("swaps the extension for .jpg", () => {
    expect(jpegName("IMG_0412.HEIC")).toBe("IMG_0412.jpg");
    expect(jpegName("receipt.final.png")).toBe("receipt.final.jpg");
  });
  it("copes with no extension or no name", () => {
    expect(jpegName("hobbs")).toBe("hobbs.jpg");
    expect(jpegName(".png")).toBe(".png.jpg");
  });
});
