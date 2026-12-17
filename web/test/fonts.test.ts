import { describe, expect, it } from "vitest";
import { StandardFonts } from "pdf-lib";
import {
  descriptorForStandardFont,
  fontDescriptorFromAppearance,
  standardFontFor,
} from "../src/pdf/fonts";
import type { FontFamily } from "../src/editor/types";

const families: FontFamily[] = ["Helvetica", "Times", "Courier"];

describe("standardFontFor", () => {
  it("maps each family and style to a distinct standard font", () => {
    for (const family of families) {
      const fonts = new Set([
        standardFontFor(family, false, false),
        standardFontFor(family, true, false),
        standardFontFor(family, false, true),
        standardFontFor(family, true, true),
      ]);
      expect(fonts.size).toBe(4);
    }
    expect(standardFontFor("Helvetica", true, false)).toBe(StandardFonts.HelveticaBold);
    expect(standardFontFor("Times", false, true)).toBe(StandardFonts.TimesRomanItalic);
    expect(standardFontFor("Courier", true, true)).toBe(StandardFonts.CourierBoldOblique);
  });

  it("round-trips through the font descriptor", () => {
    for (const family of families) {
      for (const bold of [false, true]) {
        for (const italic of [false, true]) {
          const font = standardFontFor(family, bold, italic);
          expect(descriptorForStandardFont(font)).toEqual({ family, bold, italic });
        }
      }
    }
  });
});

describe("fontDescriptorFromAppearance", () => {
  it("reads the family and style from a default appearance", () => {
    expect(fontDescriptorFromAppearance("0 g /Helvetica 12 Tf")).toEqual({
      family: "Helvetica",
      bold: false,
      italic: false,
    });
    expect(fontDescriptorFromAppearance("0 g /Helv 9 Tf")).toEqual({
      family: "Helvetica",
      bold: false,
      italic: false,
    });
    expect(fontDescriptorFromAppearance("0 g /Times-BoldItalic 9 Tf")).toEqual({
      family: "Times",
      bold: true,
      italic: true,
    });
    expect(fontDescriptorFromAppearance("0 g /CoBO 9 Tf")).toEqual({
      family: "Courier",
      bold: true,
      italic: true,
    });
  });

  it("falls back to regular Helvetica for missing or unknown fonts", () => {
    const fallback = { family: "Helvetica", bold: false, italic: false };
    expect(fontDescriptorFromAppearance(undefined)).toEqual(fallback);
    expect(fontDescriptorFromAppearance("0 g /Mystery 12 Tf")).toEqual(fallback);
  });
});
