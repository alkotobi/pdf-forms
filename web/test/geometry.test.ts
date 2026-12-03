import { describe, expect, it } from "vitest";
import { clampRect, clamp01, normalizeRect, moveRect, resizeRect } from "../src/editor/geometry";

describe("clamp01", () => {
  it("clamps to the unit interval", () => {
    expect(clamp01(-1)).toBe(0);
    expect(clamp01(0.5)).toBe(0.5);
    expect(clamp01(2)).toBe(1);
  });
});

describe("normalizeRect", () => {
  it("handles drags in every direction", () => {
    const rect = normalizeRect({ x: 0.6, y: 0.7 }, { x: 0.2, y: 0.3 });
    expect(rect.x).toBeCloseTo(0.2);
    expect(rect.y).toBeCloseTo(0.3);
    expect(rect.w).toBeCloseTo(0.4);
    expect(rect.h).toBeCloseTo(0.4);
  });
});

describe("moveRect", () => {
  it("moves by a delta", () => {
    const rect = moveRect({ x: 0.1, y: 0.2, w: 0.2, h: 0.1 }, 0.3, 0.4);
    expect(rect.x).toBeCloseTo(0.4);
    expect(rect.y).toBeCloseTo(0.6);
    expect(rect.w).toBeCloseTo(0.2);
    expect(rect.h).toBeCloseTo(0.1);
  });

  it("clamps to page bounds", () => {
    expect(moveRect({ x: 0.8, y: 0.8, w: 0.2, h: 0.1 }, 0.5, 0.5)).toEqual({
      x: 0.8,
      y: 0.9,
      w: 0.2,
      h: 0.1,
    });
    expect(moveRect({ x: 0.1, y: 0.1, w: 0.2, h: 0.1 }, -0.5, -0.5)).toEqual({
      x: 0,
      y: 0,
      w: 0.2,
      h: 0.1,
    });
  });
});

describe("resizeRect", () => {
  const base = { x: 0.2, y: 0.2, w: 0.4, h: 0.4 };

  it("resizes from the south-east handle", () => {
    expect(resizeRect(base, "se", 0.1, 0.05)).toEqual({ x: 0.2, y: 0.2, w: 0.5, h: 0.45 });
  });

  it("resizes from the north-west handle keeping the opposite edge", () => {
    const result = resizeRect(base, "nw", 0.1, 0.1);
    expect(result.x).toBeCloseTo(0.3);
    expect(result.y).toBeCloseTo(0.3);
    expect(result.w).toBeCloseTo(0.3);
    expect(result.h).toBeCloseTo(0.3);
  });

  it("enforces a minimum size", () => {
    const result = resizeRect(base, "se", -1, -1);
    expect(result.w).toBeCloseTo(0.02);
    expect(result.h).toBeCloseTo(0.01);
  });

  it("stays inside the page", () => {
    const result = resizeRect(base, "se", 1, 1);
    expect(result.x + result.w).toBeLessThanOrEqual(1);
    expect(result.y + result.h).toBeLessThanOrEqual(1);
  });
});

describe("clampRect", () => {
  it("clamps size and position", () => {
    expect(clampRect({ x: 0.95, y: 0.95, w: 0.5, h: 0.5 })).toEqual({
      x: 0.5,
      y: 0.5,
      w: 0.5,
      h: 0.5,
    });
  });

  it("restores a minimum size", () => {
    const result = clampRect({ x: 0.5, y: 0.5, w: 0, h: 0 });
    expect(result.w).toBeCloseTo(0.02);
    expect(result.h).toBeCloseTo(0.01);
  });
});
