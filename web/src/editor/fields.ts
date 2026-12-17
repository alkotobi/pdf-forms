// Field defaults shared by the store and tests.

import { clampRect } from "./geometry";
import { isFontFamily } from "./fonts";
import { uniqueFieldName } from "./naming";
import type { Field, Rect } from "./types";

let fieldCounter = 0;

export const PASTE_OFFSET = 0.012;

export function nextFieldId(): string {
  fieldCounter += 1;
  return `field-${fieldCounter}`;
}

/** Properties the inspector may change on an existing source widget. */
export function sourcePropertyPatch(patch: Partial<Field>): Partial<Field> {
  const allowed: Partial<Field> = {};
  if (patch.type === "text" || patch.type === "multiline") allowed.type = patch.type;
  if (patch.fontSize !== undefined && Number.isFinite(patch.fontSize)) {
    allowed.fontSize = Math.max(0, patch.fontSize);
  }
  if (patch.fontFamily !== undefined && isFontFamily(patch.fontFamily)) {
    allowed.fontFamily = patch.fontFamily;
  }
  if (patch.bold !== undefined) allowed.bold = patch.bold;
  if (patch.italic !== undefined) allowed.italic = patch.italic;
  if (patch.borderWidth !== undefined && Number.isFinite(patch.borderWidth)) {
    allowed.borderWidth = Math.min(8, Math.max(0, patch.borderWidth));
  }
  if (patch.borderColor !== undefined) allowed.borderColor = patch.borderColor;
  if (patch.backgroundColor !== undefined) allowed.backgroundColor = patch.backgroundColor;
  if (patch.textColor !== undefined) allowed.textColor = patch.textColor;
  if (patch.required !== undefined) allowed.required = patch.required;
  if (patch.readOnly !== undefined) allowed.readOnly = patch.readOnly;
  return allowed;
}

/** Clone an editor field for paste/duplicate with a unique name and small offset. */
export function copyEditorField(
  source: Field,
  page: number,
  existing: Field[],
  reservedNames: Iterable<string> = [],
): Field {
  const rect = clampRect({
    ...source.rect,
    x: source.rect.x + PASTE_OFFSET,
    y: source.rect.y + PASTE_OFFSET,
  });
  const name = uniqueFieldName(source.name, [
    ...existing.map((field) => field.name),
    ...reservedNames,
  ]);
  return {
    ...source,
    id: nextFieldId(),
    name,
    origin: "editor",
    page,
    rect,
    sourceName: undefined,
    sourceFieldIndex: undefined,
    sourceDirty: undefined,
  };
}

export function defaultTextField(
  page: number,
  rect: Rect,
  existing: Field[],
  reservedNames: Iterable<string> = [],
): Field {
  const editorCount = existing.filter((field) => field.origin === "editor").length;
  return {
    id: nextFieldId(),
    name: uniqueFieldName(`text_${editorCount + 1}`, [
      ...existing.map((field) => field.name),
      ...reservedNames,
    ]),
    type: "text",
    origin: "editor",
    page,
    rect: clampRect(rect),
    required: false,
    readOnly: false,
    fontSize: 12,
    fontFamily: "Helvetica",
    bold: false,
    italic: false,
    borderWidth: 0,
    borderColor: "#808080",
    backgroundColor: "#ffffff",
    textColor: "#000000",
  };
}

export function defaultBarcodeField(
  page: number,
  rect: Rect,
  existing: Field[],
  reservedNames: Iterable<string> = [],
): Field {
  const count = existing.filter((field) => field.type === "barcode").length;
  return {
    id: nextFieldId(),
    name: uniqueFieldName(`Barcode${count + 1}`, [
      ...existing.map((field) => field.name),
      ...reservedNames,
    ]),
    type: "barcode",
    origin: "editor",
    page,
    rect: clampRect(rect),
    required: false,
    readOnly: false,
    fontSize: 12,
    fontFamily: "Helvetica",
    bold: false,
    italic: false,
    borderWidth: 0,
    borderColor: "#808080",
    backgroundColor: "#ffffff",
    textColor: "#000000",
    barcodeFormat: "qr",
  };
}

export function isBarcodeSourceCandidate(field: Field): boolean {
  return field.origin === "editor" && (field.type === "text" || field.type === "multiline");
}
