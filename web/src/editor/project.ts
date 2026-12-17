import { isFontFamily } from "./fonts";
import { LETTER_SIZE } from "../pdf/blank";
import type { Field, PageMeta, PageStyle } from "./types";

export interface ProjectSourceMeta {
  name: string;
  size: number;
}

export interface ProjectPage {
  width: number;
  height: number;
}

export interface SerializedBackgroundImage {
  name: string;
  mimeType: string;
  dataBase64: string;
}

export interface SerializedPageStyle {
  backgroundColor: string;
  backgroundImage?: SerializedBackgroundImage;
}

export interface PdfFormProjectV1 {
  version: 1;
  app: "pdf-forms";
  source: ProjectSourceMeta;
  pages?: ProjectPage[];
  fields: Field[];
  pageStyles: Record<string, SerializedPageStyle>;
}

/** A parsed project with background image bytes restored. */
export interface ParsedProject {
  version: 1;
  app: "pdf-forms";
  source: ProjectSourceMeta;
  pages: ProjectPage[];
  fields: Field[];
  pageStyles: Record<number, PageStyle>;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function asString(value: unknown): string | undefined {
  return typeof value === "string" ? value : undefined;
}

function asNumber(value: unknown): number | undefined {
  return typeof value === "number" && Number.isFinite(value) ? value : undefined;
}

function asBool(value: unknown): boolean | undefined {
  return typeof value === "boolean" ? value : undefined;
}

function bytesToBase64(bytes: Uint8Array): string {
  let binary = "";
  const chunk = 0x8000;
  for (let offset = 0; offset < bytes.length; offset += chunk) {
    binary += String.fromCharCode(...bytes.subarray(offset, offset + chunk));
  }
  return btoa(binary);
}

function base64ToBytes(base64: string): Uint8Array {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) {
    bytes[index] = binary.charCodeAt(index);
  }
  return bytes;
}

function serializePageStyles(pageStyles: Record<number, PageStyle>): Record<string, SerializedPageStyle> {
  const out: Record<string, SerializedPageStyle> = {};
  for (const [key, style] of Object.entries(pageStyles)) {
    out[key] = {
      backgroundColor: style.backgroundColor,
      ...(style.backgroundImage
        ? {
            backgroundImage: {
              name: style.backgroundImage.name,
              mimeType: style.backgroundImage.mimeType,
              dataBase64: bytesToBase64(style.backgroundImage.bytes),
            },
          }
        : {}),
    };
  }
  return out;
}

function parsePageStyles(value: unknown): Record<number, PageStyle> {
  if (!isRecord(value)) throw new Error("Project pageStyles must be an object.");
  const out: Record<number, PageStyle> = {};
  for (const [key, raw] of Object.entries(value)) {
    const page = Number(key);
    if (!Number.isInteger(page) || page < 0 || !isRecord(raw)) {
      throw new Error(`Invalid page style entry "${key}".`);
    }
    const backgroundColor = asString(raw.backgroundColor);
    if (!backgroundColor || !/^#[0-9a-f]{6}$/i.test(backgroundColor)) {
      throw new Error(`Invalid background color for page ${key}.`);
    }
    let backgroundImage: PageStyle["backgroundImage"];
    if (raw.backgroundImage !== undefined) {
      if (!isRecord(raw.backgroundImage)) throw new Error(`Invalid background image for page ${key}.`);
      const name = asString(raw.backgroundImage.name);
      const mimeType = asString(raw.backgroundImage.mimeType);
      const dataBase64 = asString(raw.backgroundImage.dataBase64);
      if (!name || !mimeType || dataBase64 === undefined) {
        throw new Error(`Invalid background image for page ${key}.`);
      }
      backgroundImage = { name, mimeType, bytes: base64ToBytes(dataBase64) };
    }
    out[page] = { backgroundColor, ...(backgroundImage ? { backgroundImage } : {}) };
  }
  return out;
}

function parseField(value: unknown, index: number): Field {
  if (!isRecord(value)) throw new Error(`Invalid field at index ${index}.`);
  const id = asString(value.id);
  const name = asString(value.name);
  const type = asString(value.type);
  const origin = asString(value.origin);
  const page = asNumber(value.page);
  const rectRaw = value.rect;
  if (!id || !name || !type || (origin !== "editor" && origin !== "source") || page === undefined || !isRecord(rectRaw)) {
    throw new Error(`Invalid field at index ${index}.`);
  }
  const x = asNumber(rectRaw.x);
  const y = asNumber(rectRaw.y);
  const w = asNumber(rectRaw.w);
  const h = asNumber(rectRaw.h);
  if (x === undefined || y === undefined || w === undefined || h === undefined) {
    throw new Error(`Invalid field rect at index ${index}.`);
  }
  const allowedTypes = new Set(["text", "multiline", "checkbox", "radio", "dropdown", "list", "barcode"]);
  if (!allowedTypes.has(type)) throw new Error(`Unsupported field type "${type}".`);
  const fontFamilyRaw = asString(value.fontFamily) ?? "Helvetica";
  const fontFamily = isFontFamily(fontFamilyRaw) ? fontFamilyRaw : "Helvetica";
  const field: Field = {
    id,
    name,
    type: type as Field["type"],
    origin,
    page,
    rect: { x, y, w, h },
    required: asBool(value.required) ?? false,
    readOnly: asBool(value.readOnly) ?? false,
    fontSize: asNumber(value.fontSize) ?? 12,
    fontFamily,
    bold: asBool(value.bold) ?? false,
    italic: asBool(value.italic) ?? false,
    borderWidth: asNumber(value.borderWidth) ?? 0,
    borderColor: asString(value.borderColor) ?? "#808080",
    backgroundColor: asString(value.backgroundColor) ?? "#ffffff",
    textColor: asString(value.textColor) ?? "#000000",
  };
  const barcodeFormat = asString(value.barcodeFormat);
  if (type === "barcode") {
    field.barcodeFormat = barcodeFormat === "code128" ? "code128" : "qr";
  }
  if (asString(value.sourceName) !== undefined) field.sourceName = asString(value.sourceName);
  if (asNumber(value.sourceFieldIndex) !== undefined) field.sourceFieldIndex = asNumber(value.sourceFieldIndex);
  if (asBool(value.sourceDirty) !== undefined) field.sourceDirty = asBool(value.sourceDirty);
  if (asString(value.defaultValue) !== undefined) field.defaultValue = asString(value.defaultValue);
  if (Array.isArray(value.options)) field.options = value.options.filter((v): v is string => typeof v === "string");
  if (asString(value.sourceFieldId) !== undefined) field.sourceFieldId = asString(value.sourceFieldId);
  return field;
}

function parsePages(value: unknown): ProjectPage[] | undefined {
  if (value === undefined) return undefined;
  if (!Array.isArray(value)) throw new Error("Project pages are invalid.");
  return value.map((entry, index) => {
    if (!isRecord(entry)) throw new Error(`Invalid project page at index ${index}.`);
    const width = asNumber(entry.width);
    const height = asNumber(entry.height);
    if (width === undefined || height === undefined || width <= 0 || height <= 0) {
      throw new Error(`Invalid project page at index ${index}.`);
    }
    return { width, height };
  });
}

function inferPages(fields: Field[], pageStyles: Record<number, PageStyle>): ProjectPage[] {
  let maxPage = -1;
  for (const field of fields) maxPage = Math.max(maxPage, field.page);
  for (const key of Object.keys(pageStyles)) maxPage = Math.max(maxPage, Number(key));
  const count = Math.max(1, maxPage + 1);
  return Array.from({ length: count }, () => ({ width: LETTER_SIZE.width, height: LETTER_SIZE.height }));
}

export function serializeProject(
  source: ProjectSourceMeta,
  fields: Field[],
  pageStyles: Record<number, PageStyle>,
  pages?: PageMeta[],
): PdfFormProjectV1 {
  return {
    version: 1,
    app: "pdf-forms",
    source,
    ...(pages && pages.length > 0
      ? { pages: pages.map((page) => ({ width: page.width, height: page.height })) }
      : {}),
    fields,
    pageStyles: serializePageStyles(pageStyles),
  };
}

export function parseProject(json: string): ParsedProject {
  let raw: unknown;
  try {
    raw = JSON.parse(json);
  } catch {
    throw new Error("Project file is not valid JSON.");
  }
  if (!isRecord(raw)) throw new Error("Project file is invalid.");
  if (raw.version !== 1) throw new Error("Unsupported project version.");
  if (raw.app !== "pdf-forms") throw new Error("Not a PDF Forms project file.");
  if (!isRecord(raw.source)) throw new Error("Project source metadata is missing.");
  const name = asString(raw.source.name);
  const size = asNumber(raw.source.size);
  if (!name || size === undefined) throw new Error("Project source metadata is invalid.");
  if (!Array.isArray(raw.fields)) throw new Error("Project fields are invalid.");
  const fields = raw.fields.map((field, index) => parseField(field, index));
  const pageStyles = parsePageStyles(raw.pageStyles ?? {});
  const pages = parsePages(raw.pages) ?? inferPages(fields, pageStyles);
  return { version: 1, app: "pdf-forms", source: { name, size }, pages, fields, pageStyles };
}

export function projectFileName(sourceName: string): string {
  const base = sourceName.replace(/\.pdf$/i, "") || "untitled";
  return `${base}.pdfproj.json`;
}
