// Shared color conversion used by field and page export.

import { rgb } from "pdf-lib";

export type RgbComponents = [number, number, number];

/** Sentinel background value: the widget draws no fill, so the page shows through. */
export const TRANSPARENT_BACKGROUND = "transparent";

export function isTransparentBackground(color: string): boolean {
  return color === TRANSPARENT_BACKGROUND;
}

/** Convert `#rrggbb` to a pdf-lib RGB color, falling back when malformed. */
export function hexToRgb(hex: string, fallback: RgbComponents): ReturnType<typeof rgb> {
  const match = /^#?([0-9a-f]{6})$/i.exec(hex.trim());
  if (!match) return rgb(fallback[0], fallback[1], fallback[2]);
  const value = parseInt(match[1] ?? "000000", 16);
  return rgb(((value >> 16) & 0xff) / 255, ((value >> 8) & 0xff) / 255, (value & 0xff) / 255);
}

export function hexToComponents(hex: string, fallback: RgbComponents): RgbComponents {
  const color = hexToRgb(hex, fallback);
  return [color.red, color.green, color.blue];
}
