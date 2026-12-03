// Field defaults shared by the store and tests.

import { clampRect } from "./geometry";
import { uniqueFieldName } from "./naming";
import type { Field, Rect } from "./types";

let fieldCounter = 0;

export function nextFieldId(): string {
  fieldCounter += 1;
  return `field-${fieldCounter}`;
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
    borderWidth: 0,
    borderColor: "#808080",
    backgroundColor: "#ffffff",
    textColor: "#000000",
  };
}
