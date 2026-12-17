import { describe, expect, it } from "vitest";
import { parseProject, projectFileName, serializeProject } from "../src/editor/project";
import type { Field, PageMeta, PageStyle } from "../src/editor/types";

function field(overrides: Partial<Field> = {}): Field {
  return {
    id: "f1",
    name: "text_1",
    type: "text",
    origin: "editor",
    page: 0,
    rect: { x: 0.1, y: 0.2, w: 0.3, h: 0.04 },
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
    ...overrides,
  };
}

describe("project", () => {
  it("round-trips fields and page styles", () => {
    const pageStyles: Record<number, PageStyle> = {
      0: {
        backgroundColor: "#ffeeaa",
        backgroundImage: { name: "bg.png", mimeType: "image/png", bytes: new Uint8Array([1, 2, 3]) },
      },
      2: { backgroundColor: "#112233" },
    };
    const fields = [
      field(),
      field({ id: "b1", name: "Barcode1", type: "barcode", sourceFieldId: "f1", defaultValue: undefined, barcodeFormat: "qr" }),
      field({ id: "b2", name: "Barcode2", type: "barcode", sourceFieldId: "f1", defaultValue: undefined, barcodeFormat: "code128" }),
    ];
    const pages: PageMeta[] = [
      { index: 0, width: 612, height: 792, crop: { x: 0, y: 0, width: 612, height: 792 }, rotation: 0 },
      { index: 1, width: 612, height: 792, crop: { x: 0, y: 0, width: 612, height: 792 }, rotation: 0 },
      { index: 2, width: 612, height: 792, crop: { x: 0, y: 0, width: 612, height: 792 }, rotation: 0 },
    ];

    const json = JSON.stringify(serializeProject({ name: "doc.pdf", size: 123 }, fields, pageStyles, pages));
    const parsed = parseProject(json);

    expect(parsed.source).toEqual({ name: "doc.pdf", size: 123 });
    expect(parsed.pages).toEqual([
      { width: 612, height: 792 },
      { width: 612, height: 792 },
      { width: 612, height: 792 },
    ]);
    expect(parsed.fields).toEqual(fields);
    expect(parsed.pageStyles[0]?.backgroundColor).toBe("#ffeeaa");
    expect(parsed.pageStyles[0]?.backgroundImage?.name).toBe("bg.png");
    expect(Array.from(parsed.pageStyles[0]?.backgroundImage?.bytes ?? [])).toEqual([1, 2, 3]);
    expect(parsed.pageStyles[2]).toEqual({ backgroundColor: "#112233" });
  });

  it("infers pages for legacy projects without page metadata", () => {
    const json = JSON.stringify({
      version: 1,
      app: "pdf-forms",
      source: { name: "legacy.pdf", size: 10 },
      fields: [field({ page: 1 })],
      pageStyles: { 2: { backgroundColor: "#abcdef" } },
    });
    const parsed = parseProject(json);
    expect(parsed.pages).toHaveLength(3);
    expect(parsed.pages[0]).toEqual({ width: 612, height: 792 });
  });

  it("rejects invalid project files", () => {
    expect(() => parseProject("{")).toThrow(/not valid JSON/);
    expect(() => parseProject(JSON.stringify({ version: 2, app: "pdf-forms" }))).toThrow(/Unsupported project version/);
    expect(() => parseProject(JSON.stringify({ version: 1, app: "other" }))).toThrow(/Not a PDF Forms project/);
    expect(() =>
      parseProject(JSON.stringify({ version: 1, app: "pdf-forms", source: { name: "a.pdf", size: 1 }, fields: [{ bad: true }] })),
    ).toThrow(/Invalid field/);
  });

  it("defaults missing barcode format to qr", () => {
    const json = JSON.stringify({
      version: 1,
      app: "pdf-forms",
      source: { name: "doc.pdf", size: 1 },
      fields: [
        {
          id: "b1",
          name: "Barcode1",
          type: "barcode",
          origin: "editor",
          page: 0,
          rect: { x: 0, y: 0, w: 0.2, h: 0.1 },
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
        },
      ],
      pageStyles: {},
    });
    const parsed = parseProject(json);
    expect(parsed.fields[0]?.barcodeFormat).toBe("qr");
  });

  it("builds a project file name", () => {
    expect(projectFileName("invoice.pdf")).toBe("invoice.pdfproj.json");
    expect(projectFileName("invoice")).toBe("invoice.pdfproj.json");
  });
});
