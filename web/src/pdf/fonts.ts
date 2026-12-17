// Map editor font choices to the standard PDF fonts and back.

import { StandardFonts } from "pdf-lib";
import type { FontFamily } from "../editor/types";

export interface FontDescriptor {
  family: FontFamily;
  bold: boolean;
  italic: boolean;
}

export function standardFontFor(family: FontFamily, bold: boolean, italic: boolean): StandardFonts {
  switch (family) {
    case "Times":
      if (bold && italic) return StandardFonts.TimesRomanBoldItalic;
      if (bold) return StandardFonts.TimesRomanBold;
      if (italic) return StandardFonts.TimesRomanItalic;
      return StandardFonts.TimesRoman;
    case "Courier":
      if (bold && italic) return StandardFonts.CourierBoldOblique;
      if (bold) return StandardFonts.CourierBold;
      if (italic) return StandardFonts.CourierOblique;
      return StandardFonts.Courier;
    case "Helvetica":
    default:
      if (bold && italic) return StandardFonts.HelveticaBoldOblique;
      if (bold) return StandardFonts.HelveticaBold;
      if (italic) return StandardFonts.HelveticaOblique;
      return StandardFonts.Helvetica;
  }
}

const DESCRIPTOR_BY_FONT: Record<string, FontDescriptor> = {
  Helvetica: { family: "Helvetica", bold: false, italic: false },
  "Helvetica-Bold": { family: "Helvetica", bold: true, italic: false },
  "Helvetica-Oblique": { family: "Helvetica", bold: false, italic: true },
  "Helvetica-BoldOblique": { family: "Helvetica", bold: true, italic: true },
  "Times-Roman": { family: "Times", bold: false, italic: false },
  "Times-Bold": { family: "Times", bold: true, italic: false },
  "Times-Italic": { family: "Times", bold: false, italic: true },
  "Times-BoldItalic": { family: "Times", bold: true, italic: true },
  Courier: { family: "Courier", bold: false, italic: false },
  "Courier-Bold": { family: "Courier", bold: true, italic: false },
  "Courier-Oblique": { family: "Courier", bold: false, italic: true },
  "Courier-BoldOblique": { family: "Courier", bold: true, italic: true },
};

const STANDARD_FONT_BY_ALIAS: Record<string, StandardFonts> = {
  Helvetica: StandardFonts.Helvetica,
  Helv: StandardFonts.Helvetica,
  Arial: StandardFonts.Helvetica,
  "Helvetica-Bold": StandardFonts.HelveticaBold,
  HeBo: StandardFonts.HelveticaBold,
  "Helvetica-Oblique": StandardFonts.HelveticaOblique,
  HeOb: StandardFonts.HelveticaOblique,
  "Helvetica-BoldOblique": StandardFonts.HelveticaBoldOblique,
  HeBO: StandardFonts.HelveticaBoldOblique,
  "Times-Roman": StandardFonts.TimesRoman,
  Times: StandardFonts.TimesRoman,
  TiRo: StandardFonts.TimesRoman,
  "Times-Bold": StandardFonts.TimesRomanBold,
  TiBo: StandardFonts.TimesRomanBold,
  "Times-Italic": StandardFonts.TimesRomanItalic,
  TiIt: StandardFonts.TimesRomanItalic,
  "Times-BoldItalic": StandardFonts.TimesRomanBoldItalic,
  TiBI: StandardFonts.TimesRomanBoldItalic,
  Courier: StandardFonts.Courier,
  Cour: StandardFonts.Courier,
  CoRo: StandardFonts.Courier,
  "Courier-Bold": StandardFonts.CourierBold,
  CoBo: StandardFonts.CourierBold,
  "Courier-Oblique": StandardFonts.CourierOblique,
  CoOb: StandardFonts.CourierOblique,
  "Courier-BoldOblique": StandardFonts.CourierBoldOblique,
  CoBO: StandardFonts.CourierBoldOblique,
  Symbol: StandardFonts.Symbol,
  ZapfDingbats: StandardFonts.ZapfDingbats,
};

const DEFAULT_DESCRIPTOR: FontDescriptor = {
  family: "Helvetica",
  bold: false,
  italic: false,
};

export function descriptorForStandardFont(font: StandardFonts): FontDescriptor {
  return DESCRIPTOR_BY_FONT[font] ?? DEFAULT_DESCRIPTOR;
}

/** Read the font family/style from an AcroForm default appearance (`/Helv 12 Tf`). */
export function fontDescriptorFromAppearance(
  defaultAppearance: string | undefined,
): FontDescriptor {
  const match = /\/([^\s/]+)\s+[-\d.]+\s+Tf\b/.exec(defaultAppearance ?? "");
  const font = match?.[1] ? STANDARD_FONT_BY_ALIAS[match[1]] : undefined;
  return font ? descriptorForStandardFont(font) : DEFAULT_DESCRIPTOR;
}
