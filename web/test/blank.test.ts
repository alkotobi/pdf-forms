import { describe, expect, it } from "vitest";
import { PDFDocument } from "pdf-lib";
import { createBlankPdf, LETTER_SIZE } from "../src/pdf/blank";

describe("createBlankPdf", () => {
  it("creates one US Letter page", async () => {
    const doc = await PDFDocument.load(await createBlankPdf());
    expect(doc.getPageCount()).toBe(1);
    expect(doc.getPage(0).getSize()).toEqual(LETTER_SIZE);
    expect(doc.getForm().getFields()).toEqual([]);
  });

  it("clamps the page count and accepts a custom size", async () => {
    const doc = await PDFDocument.load(await createBlankPdf(0, { width: 400, height: 300 }));
    expect(doc.getPageCount()).toBe(1);
    expect(doc.getPage(0).getSize()).toEqual({ width: 400, height: 300 });
  });
});
