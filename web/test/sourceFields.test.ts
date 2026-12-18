import { describe, expect, it } from "vitest";
import { degrees, PDFDocument, PDFName, rgb, StandardFonts } from "pdf-lib";
import { readSourceFields } from "../src/pdf/sourceFields";
import { pdfRectToNormalized } from "../src/pdf/coords";
import type { PageMeta } from "../src/editor/types";

function expectClose(actual: number, expected: number): void {
  expect(actual).toBeCloseTo(expected, 9);
}

describe("readSourceFields", () => {
  it("reads existing text widgets with their flags, colors, value, and page", async () => {
    const doc = await PDFDocument.create();
    const first = doc.addPage([600, 800]);
    first.setCropBox(10, 20, 500, 600);
    const second = doc.addPage([600, 800]);
    second.setRotation(degrees(90));

    const form = doc.getForm();
    const name = form.createTextField("customer_name");
    name.setText("Ada Lovelace");
    name.enableRequired();
    name.enableReadOnly();
    name.enableMultiline();
    name.addToPage(first, {
      x: 100,
      y: 200,
      width: 300,
      height: 40,
      borderWidth: 1.5,
      borderColor: rgb(1, 0, 0),
      backgroundColor: rgb(0, 1, 0),
      textColor: rgb(0, 0, 1),
    });
    name.setFontSize(11);

    const notes = form.createTextField("notes");
    notes.addToPage(second, { x: 50, y: 60, width: 200, height: 30 });

    form.createCheckBox("agree").addToPage(first, { x: 20, y: 20, width: 20, height: 20 });

    const nameWidget = name.acroField.getWidgets()[0];
    const notesWidget = notes.acroField.getWidgets()[0];
    if (!nameWidget || !notesWidget) throw new Error("missing fixture widgets");

    const pages: PageMeta[] = [
      {
        index: 0,
        width: 500,
        height: 600,
        crop: first.getCropBox(),
        rotation: 0,
      },
      {
        index: 1,
        width: 800,
        height: 600,
        crop: second.getCropBox(),
        rotation: 90,
      },
    ];

    const bytes = await doc.save();
    const imported = await readSourceFields(bytes, pages);
    const fields = imported.fields;
    const firstMeta = pages[0];
    const secondMeta = pages[1];
    if (!firstMeta || !secondMeta) throw new Error("missing fixture pages");

    expect(fields.map((field) => field.name)).toEqual(["customer_name", "notes"]);
    expect(imported.names).toEqual(["customer_name", "notes", "agree"]);
    const importedName = fields[0];
    const importedNotes = fields[1];
    if (!importedName || !importedNotes) throw new Error("missing imported fields");

    expect(importedName).toMatchObject({
      origin: "source",
      sourceName: "customer_name",
      sourceFieldIndex: 0,
      sourceDirty: false,
      type: "multiline",
      page: 0,
      required: true,
      readOnly: true,
      fontSize: 11,
      fontFamily: "Helvetica",
      bold: false,
      italic: false,
      borderWidth: 1.5,
      borderColor: "#ff0000",
      backgroundColor: "#00ff00",
      textColor: "#0000ff",
      defaultValue: "Ada Lovelace",
    });
    const nameRect = nameWidget.getRectangle();
    const expectedName = pdfRectToNormalized(
      { x: nameRect.x, y: nameRect.y, w: nameRect.width, h: nameRect.height },
      firstMeta.crop,
      0,
    );
    expectClose(importedName.rect.x, expectedName.x);
    expectClose(importedName.rect.y, expectedName.y);
    expectClose(importedName.rect.w, expectedName.w);
    expectClose(importedName.rect.h, expectedName.h);

    expect(importedNotes.page).toBe(1);
    const notesRect = notesWidget.getRectangle();
    const expectedNotes = pdfRectToNormalized(
      { x: notesRect.x, y: notesRect.y, w: notesRect.width, h: notesRect.height },
      secondMeta.crop,
      90,
    );
    expectClose(importedNotes.rect.x, expectedNotes.x);
    expectClose(importedNotes.rect.y, expectedNotes.y);
    expectClose(importedNotes.rect.w, expectedNotes.w);
    expectClose(importedNotes.rect.h, expectedNotes.h);
  });

  it("imports a widget without a background color as transparent", async () => {
    const doc = await PDFDocument.create();
    const page = doc.addPage([600, 800]);
    const field = doc.getForm().createTextField("notes");
    field.addToPage(page, { x: 50, y: 60, width: 200, height: 30 });
    const widget = field.acroField.getWidgets()[0];
    if (!widget) throw new Error("missing fixture widget");
    widget.getOrCreateAppearanceCharacteristics().dict.delete(PDFName.of("BG"));

    const pages: PageMeta[] = [
      { index: 0, width: 600, height: 800, crop: page.getCropBox(), rotation: 0 },
    ];
    const bytes = await doc.save();
    const imported = await readSourceFields(bytes, pages);
    const importedField = imported.fields[0];
    if (!importedField) throw new Error("missing imported field");
    expect(importedField.backgroundColor).toBe("transparent");
  });

  it("finds a widget without a /P page reference through its page annotations", async () => {
    const doc = await PDFDocument.create();
    const page = doc.addPage([600, 800]);
    const field = doc.getForm().createTextField("no_page_ref");
    field.addToPage(page, { x: 20, y: 20, width: 100, height: 24 });
    const widget = field.acroField.getWidgets()[0];
    if (!widget) throw new Error("missing fixture widget");
    widget.dict.delete(PDFName.of("P"));

    const pages: PageMeta[] = [
      {
        index: 0,
        width: 600,
        height: 800,
        crop: page.getCropBox(),
        rotation: 0,
      },
    ];

    const imported = await readSourceFields(await doc.save(), pages);
    expect(imported.fields.map((importedField) => importedField.name)).toEqual(["no_page_ref"]);
  });

  it("finds a separate page annotation when the field and widget are different objects", async () => {
    const doc = await PDFDocument.create();
    const page = doc.addPage([600, 800]);
    const field = doc.getForm().createTextField("split_widget");
    field.setText("split value");
    field.addToPage(page, { x: 20, y: 20, width: 100, height: 24 });
    const widget = field.acroField.getWidgets()[0];
    if (!widget) throw new Error("missing fixture widget");

    widget.dict.delete(PDFName.of("P"));
    const rect = widget.getRectangle();
    const separateAnnotation = doc.context.register(
      doc.context.obj({
        Type: "Annot",
        Subtype: "Widget",
        Rect: [rect.x, rect.y, rect.x + rect.width, rect.y + rect.height],
        T: "split_widget",
        FT: "Tx",
        V: "split value",
      }),
    );
    const annotations = page.node.Annots();
    if (!annotations) throw new Error("missing page annotations");
    annotations.remove(0);
    annotations.push(separateAnnotation);

    const pages: PageMeta[] = [
      {
        index: 0,
        width: 600,
        height: 800,
        crop: page.getCropBox(),
        rotation: 0,
      },
    ];

    const imported = await readSourceFields(await doc.save(), pages);
    expect(imported.fields.map((importedField) => importedField.name)).toEqual(["split_widget"]);
    expect(imported.fields[0]?.page).toBe(0);
  });

  it("normalizes a widget rectangle written with reversed corners", async () => {
    const doc = await PDFDocument.create();
    const page = doc.addPage([600, 800]);
    const field = doc.getForm().createTextField("reversed_rect");
    field.addToPage(page, { x: 20, y: 20, width: 100, height: 24 });
    const widget = field.acroField.getWidgets()[0];
    if (!widget) throw new Error("missing fixture widget");

    const rect = widget.getRectangle();
    widget.dict.set(
      PDFName.of("Rect"),
      doc.context.obj([rect.x + rect.width, rect.y + rect.height, rect.x, rect.y]),
    );

    const pages: PageMeta[] = [
      {
        index: 0,
        width: 600,
        height: 800,
        crop: page.getCropBox(),
        rotation: 0,
      },
    ];

    const imported = await readSourceFields(await doc.save(), pages);
    expect(imported.fields.map((importedField) => importedField.name)).toEqual(["reversed_rect"]);
    const expected = pdfRectToNormalized(
      { x: rect.x, y: rect.y, w: rect.width, h: rect.height },
      pages[0]?.crop ?? page.getCropBox(),
      0,
    );
    const importedRect = imported.fields[0]?.rect;
    if (!importedRect) throw new Error("missing imported field");
    expectClose(importedRect.x, expected.x);
    expectClose(importedRect.y, expected.y);
    expectClose(importedRect.w, expected.w);
    expectClose(importedRect.h, expected.h);
  });

  it("reads the font family and style from the default appearance", async () => {
    const doc = await PDFDocument.create();
    const page = doc.addPage([600, 800]);
    const field = doc.getForm().createTextField("styled_font");
    const font = await doc.embedFont(StandardFonts.TimesRomanBoldItalic);
    field.addToPage(page, { x: 20, y: 20, width: 100, height: 24, font });
    field.acroField.setDefaultAppearance("0 0 0 rg /Times-BoldItalic 10 Tf");

    const pages: PageMeta[] = [
      {
        index: 0,
        width: 600,
        height: 800,
        crop: page.getCropBox(),
        rotation: 0,
      },
    ];

    const imported = await readSourceFields(await doc.save(), pages);
    const importedField = imported.fields[0];
    if (!importedField) throw new Error("missing imported field");
    expect(importedField).toMatchObject({
      fontFamily: "Times",
      bold: true,
      italic: true,
      fontSize: 10,
    });
  });

  it("returns an empty list when there are no existing text fields", async () => {
    const doc = await PDFDocument.create();
    doc.addPage([600, 800]);
    const pages: PageMeta[] = [
      {
        index: 0,
        width: 600,
        height: 800,
        crop: { x: 0, y: 0, width: 600, height: 800 },
        rotation: 0,
      },
    ];

    await expect(readSourceFields(await doc.save(), pages)).resolves.toEqual({
      fields: [],
      names: [],
    });
  });
});
