import {
  PDFArray,
  PDFDict,
  PDFDocument,
  PDFHexString,
  PDFName,
  PDFString,
  PDFTextField,
} from "pdf-lib";
import type { Field, PageMeta } from "../editor/types";
import { TRANSPARENT_BACKGROUND } from "./colors";
import { pdfRectToNormalized } from "./coords";
import { fontDescriptorFromAppearance } from "./fonts";

const MAX_SOURCE_FIELDS = 5000;

interface PdfRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

interface PageAnnotation {
  page: number;
  name?: string;
  rect?: PdfRect;
}

function normalizePdfRect(rect: { x: number; y: number; width: number; height: number }): PdfRect {
  return {
    x: Math.min(rect.x, rect.x + rect.width),
    y: Math.min(rect.y, rect.y + rect.height),
    w: Math.abs(rect.width),
    h: Math.abs(rect.height),
  };
}

function rectMatches(a: PdfRect | undefined, b: PdfRect): boolean {
  if (!a) return false;
  const tolerance = 1;
  return (
    Math.abs(a.x - b.x) <= tolerance &&
    Math.abs(a.y - b.y) <= tolerance &&
    Math.abs(a.w - b.w) <= tolerance &&
    Math.abs(a.h - b.h) <= tolerance
  );
}

function readAnnotationName(dict: PDFDict): string | undefined {
  const value = dict.lookup(PDFName.of("T"));
  if (value instanceof PDFString || value instanceof PDFHexString) return value.decodeText();
  if (value instanceof PDFName) return value.asString().replace(/^\//, "");
  return undefined;
}

function readAnnotationRect(dict: PDFDict): PdfRect | undefined {
  const value = dict.lookup(PDFName.of("Rect"));
  if (!(value instanceof PDFArray)) return undefined;
  try {
    const rect = value.asRectangle();
    return normalizePdfRect({
      x: rect.x,
      y: rect.y,
      width: rect.width,
      height: rect.height,
    });
  } catch {
    return undefined;
  }
}

function findAnnotationPage(
  annotations: PageAnnotation[],
  fieldName: string,
  partialName: string | undefined,
  rect: PdfRect,
): number | undefined {
  const byName = annotations.filter(
    (annotation) =>
      annotation.name !== undefined &&
      (annotation.name === fieldName ||
        (partialName !== undefined && annotation.name === partialName)),
  );
  const exact = byName.find((annotation) => rectMatches(annotation.rect, rect));
  if (exact) return exact.page;
  if (byName.length === 1) return byName[0]?.page;

  const byRect = annotations.filter((annotation) => rectMatches(annotation.rect, rect));
  if (byRect.length === 1) return byRect[0]?.page;
  return undefined;
}

function toHex(value: number): string {
  return Math.min(255, Math.max(0, Math.round(value * 255)))
    .toString(16)
    .padStart(2, "0");
}

function componentsToHex(components: number[]): string | undefined {
  if (components.length === 1) {
    const [gray = 0] = components;
    return `#${toHex(gray)}${toHex(gray)}${toHex(gray)}`;
  }
  if (components.length === 3) {
    const [r = 0, g = 0, b = 0] = components;
    return `#${toHex(r)}${toHex(g)}${toHex(b)}`;
  }
  if (components.length === 4) {
    const [c = 0, m = 0, y = 0, k = 0] = components;
    return `#${toHex(1 - Math.min(1, c + k))}${toHex(1 - Math.min(1, m + k))}${toHex(
      1 - Math.min(1, y + k),
    )}`;
  }
  return undefined;
}

function parseColor(defaultAppearance: string | undefined): string | undefined {
  if (!defaultAppearance) return undefined;

  const rgb = /(-?\d*\.?\d+)\s+(-?\d*\.?\d+)\s+(-?\d*\.?\d+)\s+(?:rg|RG)\b/.exec(defaultAppearance);
  if (rgb) {
    return componentsToHex([Number(rgb[1] ?? 0), Number(rgb[2] ?? 0), Number(rgb[3] ?? 0)]);
  }

  const cmyk = /(-?\d*\.?\d+)\s+(-?\d*\.?\d+)\s+(-?\d*\.?\d+)\s+(-?\d*\.?\d+)\s+(?:k|K)\b/.exec(
    defaultAppearance,
  );
  if (cmyk) {
    return componentsToHex([
      Number(cmyk[1] ?? 0),
      Number(cmyk[2] ?? 0),
      Number(cmyk[3] ?? 0),
      Number(cmyk[4] ?? 0),
    ]);
  }

  const gray = /(-?\d*\.?\d+)\s+(?:g|G)\b/.exec(defaultAppearance);
  if (gray) return componentsToHex([Number(gray[1] ?? 0)]);

  return undefined;
}

function parseFontSize(defaultAppearance: string | undefined): number {
  if (!defaultAppearance) return 0;
  const match = /(-?\d*\.?\d+)\s+Tf\b/.exec(defaultAppearance);
  const size = match ? Number(match[1]) : 0;
  return Number.isFinite(size) && size > 0 ? size : 0;
}

export interface SourceFieldImport {
  fields: Field[];
  names: string[];
}

export async function readSourceFields(
  bytes: Uint8Array,
  pages: PageMeta[],
): Promise<SourceFieldImport> {
  const doc = await PDFDocument.load(bytes.slice());
  const pageIndexByRef = new Map<string, number>();
  const pageIndexByAnnotation = new Map<unknown, number>();
  const pageAnnotations: PageAnnotation[] = [];
  doc.getPages().forEach((page, index) => {
    pageIndexByRef.set(page.ref.toString(), index);
    const annotations = page.node.Annots();
    if (!annotations) return;
    for (let annotationIndex = 0; annotationIndex < annotations.size(); annotationIndex += 1) {
      const annotation = annotations.lookup(annotationIndex);
      if (!annotation) continue;
      pageIndexByAnnotation.set(annotation, index);
      if (annotation instanceof PDFDict) {
        pageAnnotations.push({
          page: index,
          name: readAnnotationName(annotation),
          rect: readAnnotationRect(annotation),
        });
      }
    }
  });

  const formFields = doc.getForm().getFields();
  const fields: Field[] = [];
  let sourceIndex = 0;

  for (const [formFieldIndex, formField] of formFields.entries()) {
    if (fields.length >= MAX_SOURCE_FIELDS) break;
    if (!(formField instanceof PDFTextField)) continue;

    for (const widget of formField.acroField.getWidgets()) {
      if (fields.length >= MAX_SOURCE_FIELDS) break;

      let rect: { x: number; y: number; width: number; height: number };
      try {
        rect = widget.getRectangle();
      } catch {
        continue;
      }
      const normalizedRect = normalizePdfRect(rect);
      if (normalizedRect.w <= 0 || normalizedRect.h <= 0) continue;

      const pageRef = widget.P();
      let pageIndex = pageRef
        ? pageIndexByRef.get(pageRef.toString())
        : pageIndexByAnnotation.get(widget.dict);
      if (pageIndex === undefined) {
        pageIndex = findAnnotationPage(
          pageAnnotations,
          formField.getName(),
          formField.acroField.getPartialName(),
          normalizedRect,
        );
      }
      if (pageIndex === undefined) continue;
      const meta = pages[pageIndex];
      if (!meta) continue;

      let value: string | undefined;
      try {
        value = formField.getText();
      } catch {
        value = undefined;
      }

      const defaultAppearance =
        widget.getDefaultAppearance() ?? formField.acroField.getDefaultAppearance();
      const font = fontDescriptorFromAppearance(defaultAppearance);
      const characteristics = widget.getAppearanceCharacteristics();
      const background = characteristics?.getBackgroundColor();
      const normalized = pdfRectToNormalized(normalizedRect, meta.crop, meta.rotation);

      fields.push({
        id: `source_${sourceIndex}`,
        origin: "source",
        sourceName: formField.getName(),
        sourceFieldIndex: formFieldIndex,
        sourceDirty: false,
        name: formField.getName(),
        type: formField.isMultiline() ? "multiline" : "text",
        page: pageIndex,
        rect: normalized,
        required: formField.isRequired(),
        readOnly: formField.isReadOnly(),
        fontSize: parseFontSize(defaultAppearance),
        fontFamily: font.family,
        bold: font.bold,
        italic: font.italic,
        borderWidth: Math.max(0, widget.getBorderStyle()?.getWidth() ?? 0),
        borderColor: componentsToHex(characteristics?.getBorderColor() ?? []) ?? "#808080",
        // No /BG means the widget draws no fill; keep that as transparent so a
        // re-export does not invent a white background.
        backgroundColor: background
          ? componentsToHex(background) ?? "#ffffff"
          : TRANSPARENT_BACKGROUND,
        textColor: parseColor(defaultAppearance) ?? "#000000",
        defaultValue: value || undefined,
      });
      sourceIndex += 1;
    }
  }

  return { fields, names: formFields.map((field) => field.getName()) };
}
