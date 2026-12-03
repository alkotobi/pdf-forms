import { describe, expect, it } from "vitest";
import {
  displayedSize,
  normalizeRotation,
  normalizedToPdfRect,
  pageImagePlacement,
  pdfRectToNormalized,
} from "../src/pdf/coords";
import type { Box, Rect, Rotation } from "../src/editor/types";

const CROP: Box = { x: 0, y: 0, width: 100, height: 200 };

function expectRectClose(actual: Rect, expected: Rect, tolerance = 1e-9): void {
  expect(actual.x).toBeCloseTo(expected.x, 9);
  expect(actual.y).toBeCloseTo(expected.y, 9);
  expect(actual.w).toBeCloseTo(expected.w, 9);
  expect(actual.h).toBeCloseTo(expected.h, 9);
  expect(tolerance).toBeGreaterThanOrEqual(0);
}

describe("normalizeRotation", () => {
  it.each([
    [-90, 270],
    [0, 0],
    [90, 90],
    [180, 180],
    [270, 270],
    [360, 0],
    [450, 90],
  ] as const)("normalizes %i to %i", (input, expected) => {
    expect(normalizeRotation(input)).toBe(expected);
  });
});

describe("displayedSize", () => {
  it("keeps dimensions for 0/180", () => {
    expect(displayedSize(CROP, 0)).toEqual({ width: 100, height: 200 });
    expect(displayedSize(CROP, 180)).toEqual({ width: 100, height: 200 });
  });

  it("swaps dimensions for 90/270", () => {
    expect(displayedSize(CROP, 90)).toEqual({ width: 200, height: 100 });
    expect(displayedSize(CROP, 270)).toEqual({ width: 200, height: 100 });
  });
});

describe("pageImagePlacement", () => {
  const crop = { x: 50, y: 60, width: 500, height: 700 };

  it.each([
    [0, { x: 50, y: 60, width: 500, height: 700, rotation: 0 }],
    [90, { x: 550, y: 60, width: 700, height: 500, rotation: 90 }],
    [180, { x: 550, y: 760, width: 500, height: 700, rotation: 180 }],
    [270, { x: 50, y: 760, width: 700, height: 500, rotation: 270 }],
  ] as const)("places a full-page image for rotation %i", (rotation, expected) => {
    expect(pageImagePlacement(crop, rotation)).toEqual(expected);
  });
});

describe("normalizedToPdfRect", () => {
  it("maps the full page to the CropBox", () => {
    const crop = { x: 50, y: 60, width: 500, height: 700 };
    expect(normalizedToPdfRect({ x: 0, y: 0, w: 1, h: 1 }, crop, 0)).toEqual({
      x: 50,
      y: 60,
      w: 500,
      h: 700,
    });
  });

  it("flips the Y axis for unrotated pages", () => {
    const crop = { x: 50, y: 60, width: 500, height: 700 };
    expectRectClose(normalizedToPdfRect({ x: 0, y: 0, w: 0.1, h: 0.1 }, crop, 0), {
      x: 50,
      y: 690,
      w: 50,
      h: 70,
    });
  });

  it("maps a 90 degree rotated rectangle into user space", () => {
    expectRectClose(normalizedToPdfRect({ x: 0.05, y: 0.2, w: 0.15, h: 0.4 }, CROP, 90), {
      x: 20,
      y: 10,
      w: 40,
      h: 30,
    });
  });

  it("maps a 180 degree rotated rectangle into user space", () => {
    expectRectClose(normalizedToPdfRect({ x: 0.1, y: 0.1, w: 0.2, h: 0.1 }, CROP, 180), {
      x: 70,
      y: 20,
      w: 20,
      h: 20,
    });
  });

  it("maps a 270 degree rotated rectangle into user space", () => {
    expectRectClose(normalizedToPdfRect({ x: 0.05, y: 0.1, w: 0.3, h: 0.2 }, CROP, 270), {
      x: 70,
      y: 130,
      w: 20,
      h: 60,
    });
  });
});

describe("round trip", () => {
  const crop: Box = { x: 30, y: 40, width: 540, height: 720 };
  const samples: Rect[] = [
    { x: 0, y: 0, w: 1, h: 1 },
    { x: 0.1, y: 0.2, w: 0.3, h: 0.15 },
    { x: 0.75, y: 0.65, w: 0.2, h: 0.25 },
    { x: 0.45, y: 0.05, w: 0.05, h: 0.9 },
  ];

  ([0, 90, 180, 270] as Rotation[])
    .flatMap((rotation) => samples.map((sample) => [rotation, sample] as const))
    .forEach(([rotation, sample]) => {
      it(`rotation ${rotation} sample ${JSON.stringify(sample)}`, () => {
        const pdfRect = normalizedToPdfRect(sample, crop, rotation);
        expectRectClose(pdfRectToNormalized(pdfRect, crop, rotation), sample);
      });
    });
});
