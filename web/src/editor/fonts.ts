// Font family options shared by the store and inspector.

import type { FontFamily } from "./types";

export const FONT_FAMILIES: readonly FontFamily[] = ["Helvetica", "Times", "Courier"];

export function isFontFamily(value: string): value is FontFamily {
  return (FONT_FAMILIES as readonly string[]).includes(value);
}
