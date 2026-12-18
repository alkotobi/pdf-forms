import { describe, expect, it } from "vitest";
import {
  PDFArray,
  PDFDict,
  PDFDocument,
  PDFHexString,
  PDFName,
  PDFRawStream,
  PDFString,
  PDFWidgetAnnotation,
  decodePDFRawStream,
} from "pdf-lib";
import { exportFilledPdf, exportPdf, hexToRgb, outputPdfName } from "../src/pdf/export";
import { readSourceFields } from "../src/pdf/sourceFields";
import { normalizedToPdfRect } from "../src/pdf/coords";
import type { Field, PageMeta } from "../src/editor/types";
import { makeFixture } from "./fixtures";

function textField(
  overrides: Partial<Field> & Pick<Field, "id" | "name" | "page" | "rect">,
): Field {
  return {
    type: "text",
    origin: "editor",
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

describe("exportPdf", () => {
  it("writes text fields into the AcroForm at the converted coordinates", async () => {
    const fixture = await makeFixture([
      { rotation: 0 },
      { crop: { x: 10, y: 20, width: 500, height: 700 }, rotation: 90 },
      { rotation: 270 },
    ]);

    const fields: Field[] = [
      textField({
        id: "a",
        name: "customer_name",
        page: 0,
        rect: { x: 0.1, y: 0.1, w: 0.4, h: 0.05 },
        required: true,
      }),
      textField({
        id: "b",
        name: "notes",
        page: 1,
        type: "multiline",
        rect: { x: 0.2, y: 0.4, w: 0.5, h: 0.2 },
        readOnly: true,
      }),
      textField({
        id: "c",
        name: "amount",
        page: 2,
        rect: { x: 0.6, y: 0.7, w: 0.2, h: 0.08 },
      }),
    ];

    const bytes = await exportPdf(fixture.bytes, fixture.pages, fields);
    expect(new TextDecoder().decode(bytes.subarray(0, 5))).toBe("%PDF-");

    const doc = await PDFDocument.load(bytes);
    const form = doc.getForm();
    expect(
      form
        .getFields()
        .map((field) => field.getName())
        .sort(),
    ).toEqual(["amount", "customer_name", "notes"]);

    for (const field of fields) {
      const meta = fixture.pages[field.page];
      if (!meta) throw new Error("missing fixture page");
      const text = form.getTextField(field.name);
      const widget = text.acroField.getWidgets()[0];
      if (!widget) throw new Error(`missing widget for ${field.name}`);

      const rect = widget.getRectangle();
      const expected = normalizedToPdfRect(field.rect, meta.crop, meta.rotation);
      expect(rect.x).toBeCloseTo(expected.x, 4);
      expect(rect.y).toBeCloseTo(expected.y, 4);
      expect(rect.width).toBeCloseTo(expected.w, 4);
      expect(rect.height).toBeCloseTo(expected.h, 4);
    }

    expect(form.getTextField("customer_name").isRequired()).toBe(true);
    expect(form.getTextField("notes").isReadOnly()).toBe(true);
    expect(form.getTextField("notes").isMultiline()).toBe(true);
  });

  it("defaults text fields to no border and writes custom colors", async () => {
    const fixture = await makeFixture([{}]);
    const fields = [
      textField({
        id: "plain",
        name: "plain",
        page: 0,
        rect: { x: 0.1, y: 0.1, w: 0.3, h: 0.05 },
      }),
      textField({
        id: "styled",
        name: "styled",
        page: 0,
        rect: { x: 0.5, y: 0.1, w: 0.3, h: 0.08 },
        borderWidth: 2,
        borderColor: "#ff0000",
        backgroundColor: "#00ff00",
        textColor: "#0000ff",
      }),
    ];

    const bytes = await exportPdf(fixture.bytes, fixture.pages, fields);
    const doc = await PDFDocument.load(bytes);
    const form = doc.getForm();

    const plainWidget = form.getTextField("plain").acroField.getWidgets()[0];
    if (!plainWidget) throw new Error("missing plain widget");
    expect(plainWidget.getBorderStyle()?.getWidth()).toBe(0);
    expect(plainWidget.getAppearanceCharacteristics()?.getBackgroundColor()).toEqual([1, 1, 1]);

    const styled = form.getTextField("styled");
    const styledWidget = styled.acroField.getWidgets()[0];
    if (!styledWidget) throw new Error("missing styled widget");
    expect(styledWidget.getBorderStyle()?.getWidth()).toBe(2);
    const appearance = styledWidget.getAppearanceCharacteristics();
    expect(appearance?.getBorderColor()).toEqual([1, 0, 0]);
    expect(appearance?.getBackgroundColor()).toEqual([0, 1, 0]);
    expect(styled.acroField.getDefaultAppearance()).toContain("0 0 1 rg");

    const page = fixture.pages[0];
    const styledField = fields[1];
    if (!page || !styledField) throw new Error("missing fixture data");
    const expected = normalizedToPdfRect(styledField.rect, page.crop, 0);
    const rect = styledWidget.getRectangle();
    expect(rect.x).toBeCloseTo(expected.x, 4);
    expect(rect.y).toBeCloseTo(expected.y, 4);
    expect(rect.width).toBeCloseTo(expected.w, 4);
    expect(rect.height).toBeCloseTo(expected.h, 4);
  });

  it("writes a transparent background without a fill color", async () => {
    const fixture = await makeFixture([{}]);
    const fields = [
      textField({
        id: "transparent",
        name: "transparent",
        page: 0,
        rect: { x: 0.1, y: 0.1, w: 0.3, h: 0.05 },
        backgroundColor: "transparent",
      }),
      textField({
        id: "solid",
        name: "solid",
        page: 0,
        rect: { x: 0.5, y: 0.1, w: 0.3, h: 0.05 },
      }),
    ];

    const bytes = await exportPdf(fixture.bytes, fixture.pages, fields);
    const doc = await PDFDocument.load(bytes);
    const form = doc.getForm();

    const transparentWidget = form.getTextField("transparent").acroField.getWidgets()[0];
    if (!transparentWidget) throw new Error("missing transparent widget");
    expect(transparentWidget.getAppearanceCharacteristics()?.getBackgroundColor()).toBeUndefined();

    const solidWidget = form.getTextField("solid").acroField.getWidgets()[0];
    if (!solidWidget) throw new Error("missing solid widget");
    expect(solidWidget.getAppearanceCharacteristics()?.getBackgroundColor()).toEqual([1, 1, 1]);
  });

  it("writes the selected font family and style", async () => {
    const fixture = await makeFixture([{}]);
    const fields = [
      textField({
        id: "bold_times",
        name: "bold_times",
        page: 0,
        rect: { x: 0.1, y: 0.1, w: 0.3, h: 0.05 },
        fontFamily: "Times",
        bold: true,
        italic: true,
      }),
      textField({
        id: "courier",
        name: "courier",
        page: 0,
        rect: { x: 0.5, y: 0.1, w: 0.3, h: 0.05 },
        fontFamily: "Courier",
      }),
    ];

    const bytes = await exportPdf(fixture.bytes, fixture.pages, fields);
    const form = (await PDFDocument.load(bytes)).getForm();

    expect(form.getTextField("bold_times").acroField.getDefaultAppearance()).toContain(
      "/Times-BoldItalic",
    );
    expect(form.getTextField("courier").acroField.getDefaultAppearance()).toContain("/Courier");
  });

  it("converts hex colors and falls back on malformed values", () => {
    expect(hexToRgb("#ff8000", [0, 0, 0])).toMatchObject({ red: 1, green: 128 / 255, blue: 0 });
    expect(hexToRgb("not-a-color", [0.1, 0.2, 0.3])).toMatchObject({
      red: 0.1,
      green: 0.2,
      blue: 0.3,
    });
  });

  it("rejects duplicate field names", async () => {
    const fixture = await makeFixture([{}]);
    const fields = [
      textField({ id: "a", name: "same", page: 0, rect: { x: 0, y: 0, w: 0.2, h: 0.05 } }),
      textField({ id: "b", name: "same", page: 0, rect: { x: 0.3, y: 0, w: 0.2, h: 0.05 } }),
    ];

    await expect(exportPdf(fixture.bytes, fixture.pages, fields)).rejects.toThrow(
      /duplicate field name/,
    );
  });

  it("rejects a name that already exists in the source PDF", async () => {
    const source = await PDFDocument.create();
    const page = source.addPage([600, 800]);
    const sourceForm = source.getForm();
    const existing = sourceForm.createTextField("taken");
    existing.addToPage(page, { x: 20, y: 20, width: 120, height: 24 });
    const sourceBytes = await source.save();
    const pages: PageMeta[] = [
      { index: 0, width: 600, height: 800, crop: page.getCropBox(), rotation: 0 },
    ];

    const added = textField({
      id: "a",
      name: "taken",
      page: 0,
      rect: { x: 0.1, y: 0.1, w: 0.3, h: 0.05 },
    });

    await expect(exportPdf(sourceBytes, pages, [added])).rejects.toThrow(
      /already exists in the source PDF/,
    );
  });

  it("preserves existing source fields and their values", async () => {
    const source = await PDFDocument.create();
    const page = source.addPage([600, 800]);
    const sourceForm = source.getForm();
    const existing = sourceForm.createTextField("source_field");
    existing.setText("keep me");
    existing.addToPage(page, { x: 20, y: 20, width: 120, height: 24 });
    const sourceBytes = await source.save();
    const pages: PageMeta[] = [
      { index: 0, width: 600, height: 800, crop: page.getCropBox(), rotation: 0 },
    ];

    const added = textField({
      id: "a",
      name: "added",
      page: 0,
      rect: { x: 0.1, y: 0.1, w: 0.3, h: 0.05 },
      defaultValue: "Alice",
    });

    const bytes = await exportPdf(sourceBytes, pages, [added]);
    const doc = await PDFDocument.load(bytes);
    const form = doc.getForm();
    expect(
      form
        .getFields()
        .map((field) => field.getName())
        .sort(),
    ).toEqual(["added", "source_field"]);
    expect(form.getTextField("source_field").getText()).toBe("keep me");
    expect(form.getTextField("added").getText()).toBe("Alice");
    expect(doc.getPageCount()).toBe(1);
  });

  it("does not recreate imported source fields on export", async () => {
    const source = await PDFDocument.create();
    const page = source.addPage([600, 800]);
    const sourceForm = source.getForm();
    const existing = sourceForm.createTextField("source_field");
    existing.setText("keep me");
    existing.addToPage(page, { x: 20, y: 20, width: 120, height: 24 });
    const sourceBytes = await source.save();
    const pages: PageMeta[] = [
      { index: 0, width: 600, height: 800, crop: page.getCropBox(), rotation: 0 },
    ];
    const sourceFields = (await readSourceFields(sourceBytes, pages)).fields;

    const added = textField({
      id: "a",
      name: "added",
      page: 0,
      rect: { x: 0.1, y: 0.1, w: 0.3, h: 0.05 },
      defaultValue: "Alice",
    });

    const bytes = await exportPdf(sourceBytes, pages, [...sourceFields, added]);
    const doc = await PDFDocument.load(bytes);
    const form = doc.getForm();
    expect(
      form
        .getFields()
        .map((field) => field.getName())
        .sort(),
    ).toEqual(["added", "source_field"]);
    expect(form.getTextField("source_field").getText()).toBe("keep me");
    expect(form.getTextField("added").getText()).toBe("Alice");
  });

  it("applies editable properties to existing source fields in place", async () => {
    const source = await PDFDocument.create();
    const page = source.addPage([600, 800]);
    const sourceForm = source.getForm();
    const existing = sourceForm.createTextField("old_name");
    existing.setText("Ada Lovelace");
    existing.addToPage(page, {
      x: 20,
      y: 20,
      width: 120,
      height: 24,
      borderWidth: 1,
    });
    const sourceBytes = await source.save();
    const pages: PageMeta[] = [
      { index: 0, width: 600, height: 800, crop: page.getCropBox(), rotation: 0 },
    ];
    const imported = await readSourceFields(sourceBytes, pages);
    const original = imported.fields[0];
    if (!original) throw new Error("missing imported source field");
    const originalWidget = existing.acroField.getWidgets()[0];
    if (!originalWidget) throw new Error("missing original widget");
    const originalRect = originalWidget.getRectangle();

    const edited: Field = {
      ...original,
      sourceDirty: true,
      name: "new_name",
      type: "multiline",
      required: true,
      readOnly: true,
      fontSize: 9,
      fontFamily: "Times",
      bold: true,
      italic: true,
      borderWidth: 3,
      borderColor: "#ff0000",
      backgroundColor: "#00ff00",
      textColor: "#0000ff",
    };

    const bytes = await exportPdf(sourceBytes, pages, [edited]);
    const doc = await PDFDocument.load(bytes);
    const form = doc.getForm();
    expect(form.getFields().map((field) => field.getName())).toEqual(["new_name"]);

    const text = form.getTextField("new_name");
    expect(text.getText()).toBe("Ada Lovelace");
    expect(text.isMultiline()).toBe(true);
    expect(text.isRequired()).toBe(true);
    expect(text.isReadOnly()).toBe(true);

    const widget = text.acroField.getWidgets()[0];
    if (!widget) throw new Error("missing edited widget");
    expect(widget.getBorderStyle()?.getWidth()).toBe(3);
    expect(widget.getAppearanceCharacteristics()?.getBorderColor()).toEqual([1, 0, 0]);
    expect(widget.getAppearanceCharacteristics()?.getBackgroundColor()).toEqual([0, 1, 0]);
    expect(widget.getDefaultAppearance()).toContain("0 0 1 rg");
    expect(widget.getDefaultAppearance()).toContain("9 Tf");
    expect(widget.getDefaultAppearance()).toContain("/Times-BoldItalic");

    const rect = widget.getRectangle();
    expect(rect.x).toBeCloseTo(originalRect.x, 4);
    expect(rect.y).toBeCloseTo(originalRect.y, 4);
    expect(rect.width).toBeCloseTo(originalRect.width, 4);
    expect(rect.height).toBeCloseTo(originalRect.height, 4);
  });

  it("removes the background fill when a source field is edited to transparent", async () => {
    const source = await PDFDocument.create();
    const page = source.addPage([600, 800]);
    const existing = source.getForm().createTextField("notes");
    existing.addToPage(page, { x: 20, y: 20, width: 120, height: 24, borderWidth: 1 });
    const sourceWidget = existing.acroField.getWidgets()[0];
    if (!sourceWidget) throw new Error("missing fixture widget");
    expect(sourceWidget.getAppearanceCharacteristics()?.getBackgroundColor()).toEqual([1, 1, 1]);

    const sourceBytes = await source.save();
    const pages: PageMeta[] = [
      { index: 0, width: 600, height: 800, crop: page.getCropBox(), rotation: 0 },
    ];
    const imported = await readSourceFields(sourceBytes, pages);
    const original = imported.fields[0];
    if (!original) throw new Error("missing imported source field");
    expect(original.backgroundColor).toBe("#ffffff");

    const transparent: Field = {
      ...original,
      sourceDirty: true,
      backgroundColor: "transparent",
    };
    const bytes = await exportPdf(sourceBytes, pages, [transparent]);
    const doc = await PDFDocument.load(bytes);
    const widget = doc.getForm().getTextField("notes").acroField.getWidgets()[0];
    if (!widget) throw new Error("missing edited widget");
    expect(widget.getAppearanceCharacteristics()?.getBackgroundColor()).toBeUndefined();

    // A later edit that keeps the transparent background must not re-add a fill.
    const resized: Field = { ...transparent, fontSize: 10 };
    const resizedBytes = await exportPdf(sourceBytes, pages, [resized]);
    const resizedDoc = await PDFDocument.load(resizedBytes);
    const resizedWidget = resizedDoc.getForm().getTextField("notes").acroField.getWidgets()[0];
    if (!resizedWidget) throw new Error("missing resized widget");
    expect(resizedWidget.getAppearanceCharacteristics()?.getBackgroundColor()).toBeUndefined();
  });

  it("updates the separate page annotation used by some PDF producers", async () => {
    const source = await PDFDocument.create();
    const page = source.addPage([600, 800]);
    const form = source.getForm();
    const existing = form.createTextField("split_name");
    existing.setText("Ada Lovelace");
    existing.addToPage(page, { x: 20, y: 20, width: 120, height: 24, borderWidth: 1 });
    const widget = existing.acroField.getWidgets()[0];
    if (!widget) throw new Error("missing fixture widget");

    widget.dict.delete(PDFName.of("P"));
    const rect = widget.getRectangle();
    const separateAnnotation = source.context.register(
      source.context.obj({
        Type: "Annot",
        Subtype: "Widget",
        Rect: [rect.x, rect.y, rect.x + rect.width, rect.y + rect.height],
        T: "split_name",
        FT: "Tx",
        V: "Ada Lovelace",
        DA: "/Helvetica 8 Tf 0 g",
      }),
    );
    const annotations = page.node.Annots();
    if (!annotations) throw new Error("missing page annotations");
    annotations.remove(0);
    annotations.push(separateAnnotation);

    const sourceBytes = await source.save();
    const pages: PageMeta[] = [
      { index: 0, width: 600, height: 800, crop: page.getCropBox(), rotation: 0 },
    ];
    const imported = await readSourceFields(sourceBytes, pages);
    const original = imported.fields[0];
    if (!original) throw new Error("missing imported source field");

    const edited: Field = {
      ...original,
      sourceDirty: true,
      name: "split_new",
      required: true,
      readOnly: true,
      fontSize: 9,
      borderWidth: 3,
      borderColor: "#ff0000",
      backgroundColor: "#00ff00",
      textColor: "#0000ff",
    };

    const bytes = await exportPdf(sourceBytes, pages, [edited]);
    const doc = await PDFDocument.load(bytes);
    expect(
      doc
        .getForm()
        .getFields()
        .map((field) => field.getName()),
    ).toEqual(["split_new"]);

    const exportedAnnotations = doc.getPage(0).node.Annots();
    const annotation = exportedAnnotations?.lookup(0);
    if (!(annotation instanceof PDFDict)) throw new Error("missing exported annotation");
    const annotationWidget = PDFWidgetAnnotation.fromDict(annotation);

    const name = annotation.lookup(PDFName.of("T"));
    if (!(name instanceof PDFString || name instanceof PDFHexString)) {
      throw new Error("missing annotation name");
    }
    expect(name.decodeText()).toBe("split_new");
    expect(annotation.lookup(PDFName.of("Ff"))?.toString()).toBe("3");
    expect(annotationWidget.getDefaultAppearance()).toContain("0 0 1 rg");
    expect(annotationWidget.getDefaultAppearance()).toContain("9 Tf");
    expect(annotationWidget.getAppearanceCharacteristics()?.getBorderColor()).toEqual([1, 0, 0]);
    expect(annotationWidget.getAppearanceCharacteristics()?.getBackgroundColor()).toEqual([
      0, 1, 0,
    ]);
    expect(annotationWidget.getBorderStyle()?.getWidth()).toBe(3);
  });

  it("derives an output name", () => {
    expect(outputPdfName("invoice.pdf")).toBe("invoice-form.pdf");
    expect(outputPdfName("INVOICE.PDF")).toBe("INVOICE-form.pdf");
    expect(outputPdfName("report")).toBe("report-form.pdf");
  });
});

describe("exportFilledPdf / barcode", () => {
  it("exports filled text and flattens form", async () => {
    const fixture = await makeFixture([{}]);
    const field = textField({
      id: "a",
      name: "name",
      page: 0,
      rect: { x: 0.1, y: 0.1, w: 0.3, h: 0.05 },
      defaultValue: "orig",
    });
    const bytes = await exportFilledPdf(fixture.bytes, fixture.pages, [field], {}, { a: "filled" });
    const doc = await PDFDocument.load(bytes);
    expect(doc.getForm().getFields()).toHaveLength(0);
    // flattened appearance exists as page content; field widgets removed
  });

  it("draws barcode QR for linked source value", async () => {
    const fixture = await makeFixture([{}]);
    const src = textField({
      id: "src",
      name: "src",
      page: 0,
      rect: { x: 0.1, y: 0.2, w: 0.3, h: 0.05 },
    });
    const barcode: Field = {
      id: "qr1",
      name: "Barcode1",
      type: "barcode",
      origin: "editor",
      page: 0,
      rect: { x: 0.1, y: 0.1, w: 0.2, h: 0.2 },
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
      sourceFieldId: "src",
    };

    const bytes = await exportFilledPdf(fixture.bytes, fixture.pages, [src, barcode], {}, { src: "HELLO-123" });
    const doc = await PDFDocument.load(bytes);
    const contents = doc.getPage(0).node.Contents();
    expect(contents).toBeTruthy();

    const streams: string[] = [];
    if (contents instanceof PDFArray) {
      for (let i = 0; i < contents.size(); i += 1) {
        const obj = contents.lookup(i);
        if (obj instanceof PDFRawStream) {
          streams.push(new TextDecoder().decode(decodePDFRawStream(obj).decode()));
        }
      }
    } else if (contents instanceof PDFRawStream) {
      streams.push(new TextDecoder().decode(decodePDFRawStream(contents).decode()));
    }
    const ops = streams.join("\n");
    // QR is drawn as filled rectangle paths.
    expect(ops).toContain("0 0 0 rg");
    expect(ops).toMatch(/\n\s*f\s*\n/);
  });

  it("draws Code 128 barcode for linked source value", async () => {
    const fixture = await makeFixture([{}]);
    const src = textField({
      id: "src",
      name: "src",
      page: 0,
      rect: { x: 0.1, y: 0.2, w: 0.3, h: 0.05 },
    });
    const barcode: Field = {
      id: "bc1",
      name: "Barcode1",
      type: "barcode",
      origin: "editor",
      page: 0,
      rect: { x: 0.1, y: 0.1, w: 0.4, h: 0.12 },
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
      sourceFieldId: "src",
      barcodeFormat: "code128",
    };

    const bytes = await exportFilledPdf(fixture.bytes, fixture.pages, [src, barcode], {}, { src: "ABC-123" });
    const doc = await PDFDocument.load(bytes);
    const contents = doc.getPage(0).node.Contents();
    const streams: string[] = [];
    if (contents instanceof PDFArray) {
      for (let i = 0; i < contents.size(); i += 1) {
        const obj = contents.lookup(i);
        if (obj instanceof PDFRawStream) {
          streams.push(new TextDecoder().decode(decodePDFRawStream(obj).decode()));
        }
      }
    } else if (contents instanceof PDFRawStream) {
      streams.push(new TextDecoder().decode(decodePDFRawStream(contents).decode()));
    }
    const ops = streams.join("\n");
    expect(ops).toContain("0 0 0 rg");
    expect(ops).toMatch(/\n\s*f\s*\n/);
  });
});
