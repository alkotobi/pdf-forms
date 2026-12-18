// Write editor fields into a PDF as real AcroForm widgets using pdf-lib.

import {
  PDFArray,
  PDFDict,
  PDFDocument,
  PDFHexString,
  PDFName,
  PDFString,
  PDFTextField,
  StandardFonts,
  type PDFFont,
  type PDFPage,
} from "pdf-lib";
import type { Field, PageMeta, PageStyle } from "../editor/types";
import { hexToComponents, hexToRgb, isTransparentBackground } from "./colors";
import { normalizeRotation, normalizedToPdfRect } from "./coords";
import { standardFontFor } from "./fonts";
import { applyPageBackgrounds } from "./pageBackground";
import { drawBarcodeOnPage } from "./barcode";

export { hexToRgb } from "./colors";

interface PageGeometry {
  page: PDFPage;
  crop: { x: number; y: number; width: number; height: number };
  rotation: ReturnType<typeof normalizeRotation>;
}

function assertSameGeometry(meta: PageMeta, page: PageGeometry, field: Field): void {
  const { crop, rotation } = page;
  const near = (a: number, b: number) => Math.abs(a - b) < 0.01;
  if (
    !near(meta.crop.x, crop.x) ||
    !near(meta.crop.y, crop.y) ||
    !near(meta.crop.width, crop.width) ||
    !near(meta.crop.height, crop.height) ||
    meta.rotation !== rotation
  ) {
    throw new Error(`page ${field.page + 1} changed since it was loaded; reload the PDF`);
  }
}

const DEFAULT_BORDER_COLOR: [number, number, number] = [0.5, 0.5, 0.5];
const DEFAULT_BACKGROUND_COLOR: [number, number, number] = [1, 1, 1];
const DEFAULT_TEXT_COLOR: [number, number, number] = [0, 0, 0];

type FontLoader = (name: StandardFonts) => Promise<PDFFont>;

function createFontLoader(doc: PDFDocument): FontLoader {
  const fonts = new Map<StandardFonts, PDFFont>();
  return async (name) => {
    const cached = fonts.get(name);
    if (cached) return cached;
    const font = await doc.embedFont(name);
    fonts.set(name, font);
    return font;
  };
}

interface AnnotationInfo {
  dict: PDFDict;
  name?: string;
  rect?: { x: number; y: number; w: number; h: number };
}

function annotationName(dict: PDFDict): string | undefined {
  const value = dict.lookup(PDFName.of("T"));
  if (value instanceof PDFString || value instanceof PDFHexString) return value.decodeText();
  if (value instanceof PDFName) return value.asString().replace(/^\//, "");
  return undefined;
}

function annotationRect(dict: PDFDict): AnnotationInfo["rect"] {
  const value = dict.lookup(PDFName.of("Rect"));
  if (!(value instanceof PDFArray)) return undefined;
  try {
    const rect = value.asRectangle();
    return {
      x: Math.min(rect.x, rect.x + rect.width),
      y: Math.min(rect.y, rect.y + rect.height),
      w: Math.abs(rect.width),
      h: Math.abs(rect.height),
    };
  } catch {
    return undefined;
  }
}

function collectAnnotations(doc: PDFDocument): AnnotationInfo[] {
  const annotations: AnnotationInfo[] = [];
  for (const page of doc.getPages()) {
    const pageAnnotations = page.node.Annots();
    if (!pageAnnotations) continue;
    for (let index = 0; index < pageAnnotations.size(); index += 1) {
      const annotation = pageAnnotations.lookup(index);
      if (annotation instanceof PDFDict) {
        annotations.push({
          dict: annotation,
          name: annotationName(annotation),
          rect: annotationRect(annotation),
        });
      }
    }
  }
  return annotations;
}

function rectsMatch(a: AnnotationInfo["rect"], b: AnnotationInfo["rect"]): boolean {
  if (!a || !b) return false;
  const tolerance = 1;
  return (
    Math.abs(a.x - b.x) <= tolerance &&
    Math.abs(a.y - b.y) <= tolerance &&
    Math.abs(a.w - b.w) <= tolerance &&
    Math.abs(a.h - b.h) <= tolerance
  );
}

function copyEntry(source: PDFDict, target: PDFDict, key: string): void {
  const name = PDFName.of(key);
  const value = source.lookup(name);
  if (value) target.set(name, value);
  else target.delete(name);
}

async function applySourceFieldEdits(
  doc: PDFDocument,
  form: ReturnType<PDFDocument["getForm"]>,
  fields: Field[],
  fontFor: FontLoader,
): Promise<void> {
  const edited = fields.filter((field) => field.origin === "source" && field.sourceDirty);
  if (edited.length === 0) return;

  const formFields = form.getFields();
  const editsByIndex = new Map<number, Field>();
  for (const field of edited) {
    let index = field.sourceFieldIndex;
    if (index === undefined) {
      index = formFields.findIndex(
        (formField) => formField.getName() === (field.sourceName ?? field.name),
      );
    }
    if (index === undefined || index < 0) {
      throw new Error(`source field "${field.name}" could not be found in the PDF`);
    }
    editsByIndex.set(index, field);
  }

  const names = new Set(formFields.map((field) => field.getName()));
  for (const [index, field] of editsByIndex) {
    const target = formFields[index];
    if (!target) {
      throw new Error(`source field "${field.name}" could not be found in the PDF`);
    }
    if (!(target instanceof PDFTextField)) {
      throw new Error(`source field "${field.name}" is not a text field`);
    }
    if (field.type !== "text" && field.type !== "multiline") {
      throw new Error(`source field "${field.name}" has unsupported type "${field.type}"`);
    }

    const oldName = target.getName();
    if (field.name !== oldName) {
      if (names.has(field.name)) {
        throw new Error(`field name "${field.name}" already exists in the source PDF`);
      }
      names.delete(oldName);
      names.add(field.name);
      target.acroField.setPartialName(field.name);
    }

    if (field.type === "multiline") target.enableMultiline();
    else target.disableMultiline();
    if (field.required) target.enableRequired();
    else target.disableRequired();
    if (field.readOnly) target.enableReadOnly();
    else target.disableReadOnly();

    const font = await fontFor(standardFontFor(field.fontFamily, field.bold, field.italic));
    const borderWidth = Number.isFinite(field.borderWidth)
      ? Math.min(8, Math.max(0, field.borderWidth))
      : 0;
    const borderColor = hexToComponents(field.borderColor, DEFAULT_BORDER_COLOR);
    const backgroundColor = hexToComponents(field.backgroundColor, DEFAULT_BACKGROUND_COLOR);
    const textColor = hexToComponents(field.textColor, DEFAULT_TEXT_COLOR);
    const defaultAppearance = `${textColor.join(" ")} rg /${font.name} ${Math.max(
      0,
      field.fontSize,
    )} Tf`;
    const transparent = isTransparentBackground(field.backgroundColor);

    target.acroField.setDefaultAppearance(defaultAppearance);
    const widgets = target.acroField.getWidgets();
    for (const widget of widgets) {
      widget.getOrCreateBorderStyle().setWidth(borderWidth);
      const characteristics = widget.getOrCreateAppearanceCharacteristics();
      characteristics.setBorderColor(borderColor);
      if (transparent) {
        // No /BG entry: viewers draw no fill and the page shows through.
        characteristics.dict.delete(PDFName.of("BG"));
      } else {
        characteristics.setBackgroundColor(backgroundColor);
      }
      widget.setDefaultAppearance(defaultAppearance);
    }

    try {
      target.updateAppearances(font);
    } catch (error) {
      const detail = error instanceof Error ? error.message : String(error);
      throw new Error(`could not update source field "${field.name}": ${detail}`, {
        cause: error,
      });
    }

    const partialName = target.acroField.getPartialName();
    const widgetRects = widgets.map((widget) => {
      try {
        const rect = widget.getRectangle();
        return {
          x: Math.min(rect.x, rect.x + rect.width),
          y: Math.min(rect.y, rect.y + rect.height),
          w: Math.abs(rect.width),
          h: Math.abs(rect.height),
        };
      } catch {
        return undefined;
      }
    });
    const widgetDicts = new Set(widgets.map((widget) => widget.dict));
    for (const annotation of collectAnnotations(doc)) {
      const matchesIdentity = widgetDicts.has(annotation.dict);
      const matchesName =
        annotation.name !== undefined &&
        (annotation.name === oldName ||
          (partialName !== undefined && annotation.name === partialName));
      if (matchesIdentity) continue;
      const rectIndex = annotation.rect
        ? widgetRects.findIndex((rect) => rectsMatch(rect, annotation.rect))
        : -1;
      if (!matchesName || (rectIndex < 0 && widgets.length !== 1)) continue;

      const sourceWidget = widgets[rectIndex >= 0 ? rectIndex : 0];
      if (!sourceWidget) continue;
      copyEntry(target.acroField.dict, annotation.dict, "T");
      copyEntry(target.acroField.dict, annotation.dict, "Ff");
      copyEntry(sourceWidget.dict, annotation.dict, "DA");
      copyEntry(sourceWidget.dict, annotation.dict, "MK");
      copyEntry(sourceWidget.dict, annotation.dict, "BS");
      copyEntry(sourceWidget.dict, annotation.dict, "AP");
    }
  }
}

function findTextFieldByName(
  form: ReturnType<PDFDocument["getForm"]>,
  ...names: string[]
): PDFTextField | undefined {
  for (const name of names) {
    try {
      const field = form.getFieldMaybe(name);
      if (field instanceof PDFTextField) return field;
    } catch {
      // try next
    }
  }
  return undefined;
}

function addTextField(
  form: ReturnType<PDFDocument["getForm"]>,
  field: Field,
  page: PageGeometry,
  font: Awaited<ReturnType<PDFDocument["embedFont"]>>,
): void {
  const rect = normalizedToPdfRect(field.rect, page.crop, page.rotation);
  const borderWidth = Number.isFinite(field.borderWidth) ? Math.max(0, field.borderWidth) : 0;
  const textField = form.createTextField(field.name);
  if (field.type === "multiline") textField.enableMultiline();
  if (field.required) textField.enableRequired();
  if (field.readOnly) textField.enableReadOnly();
  if (field.defaultValue) textField.setText(field.defaultValue);

  // pdf-lib grows the widget rect by borderWidth and shifts it by half the
  // border. Compensate so the annotation's outer rect matches the editor box.
  const inset = borderWidth / 2;
  textField.addToPage(page.page, {
    x: rect.x + inset,
    y: rect.y + inset,
    width: Math.max(rect.w - borderWidth, 0.1),
    height: Math.max(rect.h - borderWidth, 0.1),
    font,
    borderWidth,
    borderColor: borderWidth > 0 ? hexToRgb(field.borderColor, DEFAULT_BORDER_COLOR) : undefined,
    // Passing the key with `undefined` skips pdf-lib's white-background default,
    // so the widget gets no /BG and renders transparent.
    backgroundColor: isTransparentBackground(field.backgroundColor)
      ? undefined
      : hexToRgb(field.backgroundColor, DEFAULT_BACKGROUND_COLOR),
    textColor: hexToRgb(field.textColor, DEFAULT_TEXT_COLOR),
  });
  textField.setFontSize(field.fontSize);
  textField.updateAppearances(font);
}

function getGeometry(
  pdfPages: PDFPage[],
  pages: PageMeta[],
  field: Field,
): PageGeometry {
  const page = pdfPages[field.page];
  const meta = pages[field.page];
  if (!page || !meta) {
    throw new Error(`field "${field.name}" targets missing page ${field.page + 1}`);
  }
  const geometry: PageGeometry = {
    page,
    crop: page.getCropBox(),
    rotation: normalizeRotation(page.getRotation().angle),
  };
  assertSameGeometry(meta, geometry, field);
  return geometry;
}

function barcodeValueFor(
  field: Field,
  fields: Field[],
  previewValues: Record<string, string>,
): string {
  if (!field.sourceFieldId) return "";
  const source = fields.find((candidate) => candidate.id === field.sourceFieldId);
  if (!source) return "";
  return previewValues[field.sourceFieldId] ?? source.defaultValue ?? "";
}

/**
 * Build a new PDF with `fields` added to `original`. Existing form fields in
 * the source document are preserved; fields added by the editor are created
 * as AcroForm widgets so Acrobat, Preview, and browsers can fill them.
 */
export async function exportPdf(
  original: Uint8Array,
  pages: PageMeta[],
  fields: Field[],
  pageStyles: Record<number, PageStyle> = {},
): Promise<Uint8Array> {
  const doc = await PDFDocument.load(original);
  const form = doc.getForm();
  const fontFor = createFontLoader(doc);
  await applySourceFieldEdits(doc, form, fields, fontFor);
  await applyPageBackgrounds(doc, pageStyles);
  const pdfPages = doc.getPages();
  const sourceNames = new Set([
    ...form.getFields().map((field) => field.getName()),
    ...fields.filter((field) => field.origin === "source").map((field) => field.name),
  ]);
  const names = new Set<string>();

  for (const field of fields) {
    if (field.origin === "source") continue;
    if (names.has(field.name)) {
      throw new Error(`duplicate field name: ${field.name}`);
    }
    if (sourceNames.has(field.name)) {
      throw new Error(`field name "${field.name}" already exists in the source PDF`);
    }
    names.add(field.name);

    const geometry = getGeometry(pdfPages, pages, field);

    if (field.type === "text" || field.type === "multiline") {
      const font = await fontFor(standardFontFor(field.fontFamily, field.bold, field.italic));
      addTextField(form, field, geometry, font);
    } else if (field.type === "barcode") {
      // Barcode is a visual field (no AcroForm widget); bake a static placeholder/value.
      const rect = normalizedToPdfRect(field.rect, geometry.crop, geometry.rotation);
      drawBarcodeOnPage(geometry.page, rect, "", field.barcodeFormat ?? "qr");
    } else {
      throw new Error(`field type "${field.type}" is not exported yet (${field.name})`);
    }
  }

  return doc.save({ useObjectStreams: false });
}

export async function exportFilledPdf(
  original: Uint8Array,
  pages: PageMeta[],
  fields: Field[],
  pageStyles: Record<number, PageStyle> = {},
  previewValues: Record<string, string> = {},
): Promise<Uint8Array> {
  const doc = await PDFDocument.load(original);
  const form = doc.getForm();
  const fontFor = createFontLoader(doc);
  await applySourceFieldEdits(doc, form, fields, fontFor);
  await applyPageBackgrounds(doc, pageStyles);
  const pdfPages = doc.getPages();
  const sourceNames = new Set([
    ...form.getFields().map((field) => field.getName()),
    ...fields.filter((field) => field.origin === "source").map((field) => field.name),
  ]);
  const names = new Set<string>();

  for (const field of fields) {
    if (field.origin === "source") continue;
    if (names.has(field.name)) {
      throw new Error(`duplicate field name: ${field.name}`);
    }
    if (sourceNames.has(field.name)) {
      throw new Error(`field name "${field.name}" already exists in the source PDF`);
    }
    names.add(field.name);

    const geometry = getGeometry(pdfPages, pages, field);

    if (field.type === "text" || field.type === "multiline") {
      const font = await fontFor(standardFontFor(field.fontFamily, field.bold, field.italic));
      const value = previewValues[field.id] ?? field.defaultValue ?? "";
      addTextField(form, { ...field, defaultValue: value }, geometry, font);
    } else if (field.type === "barcode") {
      const rect = normalizedToPdfRect(field.rect, geometry.crop, geometry.rotation);
      drawBarcodeOnPage(
        geometry.page,
        rect,
        barcodeValueFor(field, fields, previewValues),
        field.barcodeFormat ?? "qr",
      );
    } else {
      throw new Error(`field type "${field.type}" is not exported yet (${field.name})`);
    }
  }

  // Apply preview values to edited source text fields too.
  for (const field of fields) {
    if (field.origin !== "source") continue;
    if (field.type !== "text" && field.type !== "multiline") continue;
    const value = previewValues[field.id];
    if (value === undefined) continue;
    const target = findTextFieldByName(form, field.sourceName ?? field.name, field.name);
    if (target) {
      try {
        target.setText(value);
        const font = await fontFor(standardFontFor(field.fontFamily, field.bold, field.italic));
        target.updateAppearances(font);
      } catch {
        // ignore if appearance update fails for this source field
      }
    }
  }

  form.flatten();
  return doc.save({ useObjectStreams: false });
}

/** Derive an output file name such as `invoice-form.pdf`. */
export function outputPdfName(sourceName: string): string {
  const base = sourceName.replace(/\.pdf$/i, "");
  return `${base || "document"}-form.pdf`;
}
