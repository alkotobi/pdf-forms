// Coordinate conversion between the displayed page and PDF user space.
//
// The editor stores rectangles normalized to the *rotated* page in
// top-left [0..1] coordinates. pdf-lib needs points in unrotated user
// space with a bottom-left origin. Every conversion in the app goes
// through this file so the flip/rotation logic exists exactly once.

import type { Box, Point, Rect, Rotation, Size } from "../editor/types";

const FULL_TURN = 360;

/** Clamp an arbitrary page rotation to one of the four PDF values. */
export function normalizeRotation(angle: number): Rotation {
  const normalized = ((Math.round(angle) % FULL_TURN) + FULL_TURN) % FULL_TURN;
  if (normalized === 90 || normalized === 180 || normalized === 270) {
    return normalized;
  }
  return 0;
}

/** Size of the page as displayed after rotation (points). */
export function displayedSize(box: Box, rotation: Rotation): Size {
  if (rotation === 90 || rotation === 270) {
    return { width: box.height, height: box.width };
  }
  return { width: box.width, height: box.height };
}

function displayedPointToUnrotated(x: number, y: number, box: Box, rotation: Rotation): Point {
  switch (rotation) {
    case 90:
      return { x: y, y: box.height - x };
    case 180:
      return { x: box.width - x, y: box.height - y };
    case 270:
      return { x: box.width - y, y: x };
    case 0:
    default:
      return { x, y };
  }
}

function unrotatedPointToDisplayed(x: number, y: number, box: Box, rotation: Rotation): Point {
  switch (rotation) {
    case 90:
      return { x: box.height - y, y: x };
    case 180:
      return { x: box.width - x, y: box.height - y };
    case 270:
      return { x: y, y: box.width - x };
    case 0:
    default:
      return { x, y };
  }
}

export interface PageImagePlacement {
  x: number;
  y: number;
  width: number;
  height: number;
  rotation: Rotation;
}

/**
 * Place a full-page image in PDF user space. The image's own width/height are
 * the displayed dimensions; `rotation` compensates for the page's /Rotate so
 * the image appears upright when the viewer rotates the page.
 */
export function pageImagePlacement(crop: Box, rotation: Rotation): PageImagePlacement {
  const display = displayedSize(crop, rotation);
  let x = crop.x;
  let y = crop.y;
  switch (rotation) {
    case 90:
      x = crop.x + crop.width;
      y = crop.y;
      break;
    case 180:
      x = crop.x + crop.width;
      y = crop.y + crop.height;
      break;
    case 270:
      x = crop.x;
      y = crop.y + crop.height;
      break;
    case 0:
    default:
      break;
  }
  return { x, y, width: display.width, height: display.height, rotation };
}

function cornersToRect(a: Point, b: Point): Rect {
  const x = Math.min(a.x, b.x);
  const y = Math.min(a.y, b.y);
  return { x, y, w: Math.abs(b.x - a.x), h: Math.abs(b.y - a.y) };
}

/**
 * Convert a normalized displayed-page rectangle into PDF points.
 * The result uses the PDF convention: lower-left origin, CropBox offset
 * included.
 */
export function normalizedToPdfRect(norm: Rect, crop: Box, rotation: Rotation): Rect {
  const display = displayedSize(crop, rotation);
  const top = displayedPointToUnrotated(
    norm.x * display.width,
    norm.y * display.height,
    crop,
    rotation,
  );
  const bottom = displayedPointToUnrotated(
    (norm.x + norm.w) * display.width,
    (norm.y + norm.h) * display.height,
    crop,
    rotation,
  );
  const box = cornersToRect(top, bottom);
  return {
    x: crop.x + box.x,
    y: crop.y + crop.height - (box.y + box.h),
    w: box.w,
    h: box.h,
  };
}

/** Inverse of {@link normalizedToPdfRect}. */
export function pdfRectToNormalized(rect: Rect, crop: Box, rotation: Rotation): Rect {
  const display = displayedSize(crop, rotation);
  const left = rect.x - crop.x;
  const top = crop.y + crop.height - (rect.y + rect.h);
  const a = unrotatedPointToDisplayed(left, top, crop, rotation);
  const b = unrotatedPointToDisplayed(left + rect.w, top + rect.h, crop, rotation);
  const box = cornersToRect(a, b);
  return {
    x: box.x / display.width,
    y: box.y / display.height,
    w: box.w / display.width,
    h: box.h / display.height,
  };
}
