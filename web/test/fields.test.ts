import { describe, expect, it } from "vitest";
import { defaultBarcodeField, defaultTextField, sourcePropertyPatch } from "../src/editor/fields";
import type { Field } from "../src/editor/types";

describe("defaultTextField", () => {
  it("creates text fields with no border and editable colors", () => {
    const field = defaultTextField(0, { x: 0.1, y: 0.2, w: 0.3, h: 0.05 }, []);

    expect(field).toMatchObject({
      type: "text",
      page: 0,
      fontSize: 12,
      fontFamily: "Helvetica",
      bold: false,
      italic: false,
      borderWidth: 0,
      borderColor: "#808080",
      backgroundColor: "#ffffff",
      textColor: "#000000",
    });
  });

  it("picks a unique name based on existing fields", () => {
    const first = defaultTextField(0, { x: 0, y: 0, w: 0.1, h: 0.1 }, []);
    const field = defaultTextField(0, { x: 0, y: 0, w: 0.1, h: 0.1 }, [first]);

    expect(field.name).not.toBe(first.name);
  });

  it("avoids names reserved by non-imported source widgets", () => {
    const field = defaultTextField(0, { x: 0, y: 0, w: 0.1, h: 0.1 }, [], ["text_1"]);

    expect(field.name).toBe("text_1_2");
  });
});

describe("defaultBarcodeField", () => {
  it("defaults to QR format", () => {
    const field = defaultBarcodeField(0, { x: 0.1, y: 0.2, w: 0.2, h: 0.1 }, []);
    expect(field.type).toBe("barcode");
    expect(field.barcodeFormat).toBe("qr");
  });
});

describe("sourcePropertyPatch", () => {
  it("allows font family and style edits", () => {
    expect(sourcePropertyPatch({ fontFamily: "Courier", bold: true, italic: true })).toEqual({
      fontFamily: "Courier",
      bold: true,
      italic: true,
    });
  });

  it("ignores unknown font families while keeping valid edits", () => {
    const patch = sourcePropertyPatch({
      fontFamily: "Comic Sans" as Field["fontFamily"],
      bold: false,
    });
    expect(patch).toEqual({ bold: false });
  });
});
