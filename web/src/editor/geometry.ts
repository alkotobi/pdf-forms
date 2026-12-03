// Normalized-rectangle geometry for the drag/resize overlay.

import type { Point, Rect } from "./types";

export type ResizeHandle = "nw" | "n" | "ne" | "e" | "se" | "s" | "sw" | "w";

export const MIN_FIELD_WIDTH = 0.02;
export const MIN_FIELD_HEIGHT = 0.01;

export function clamp01(value: number): number {
  return Math.min(1, Math.max(0, value));
}

/** Build a positive rectangle from two normalized corner points. */
export function normalizeRect(a: Point, b: Point): Rect {
  return {
    x: Math.min(a.x, b.x),
    y: Math.min(a.y, b.y),
    w: Math.abs(b.x - a.x),
    h: Math.abs(b.y - a.y),
  };
}

/** Move a rectangle by a normalized delta, keeping it inside the page. */
export function moveRect(rect: Rect, dx: number, dy: number): Rect {
  return {
    ...rect,
    x: clamp01(Math.min(rect.x + dx, 1 - rect.w)),
    y: clamp01(Math.min(rect.y + dy, 1 - rect.h)),
  };
}

/**
 * Resize a rectangle from one handle. The opposite edge stays anchored
 * and the result is clamped to the page and a minimum size.
 */
export function resizeRect(
  rect: Rect,
  handle: ResizeHandle,
  dx: number,
  dy: number,
  minW = MIN_FIELD_WIDTH,
  minH = MIN_FIELD_HEIGHT,
): Rect {
  let { x, y, w, h } = rect;

  if (handle.includes("e")) w += dx;
  if (handle.includes("s")) h += dy;
  if (handle.includes("w")) {
    x += dx;
    w -= dx;
  }
  if (handle.includes("n")) {
    y += dy;
    h -= dy;
  }

  if (w < minW) {
    if (handle.includes("w")) x -= minW - w;
    w = minW;
  }
  if (h < minH) {
    if (handle.includes("n")) y -= minH - h;
    h = minH;
  }

  if (x < 0) {
    w += x;
    x = 0;
  }
  if (y < 0) {
    h += y;
    y = 0;
  }
  if (x + w > 1) w = 1 - x;
  if (y + h > 1) h = 1 - y;

  return { x, y, w: Math.max(w, minW), h: Math.max(h, minH) };
}

/** Clamp a normalized rectangle to the page bounds. */
export function clampRect(rect: Rect): Rect {
  const w = Math.min(Math.max(rect.w, MIN_FIELD_WIDTH), 1);
  const h = Math.min(Math.max(rect.h, MIN_FIELD_HEIGHT), 1);
  return {
    w,
    h,
    x: clamp01(Math.min(rect.x, 1 - w)),
    y: clamp01(Math.min(rect.y, 1 - h)),
  };
}
