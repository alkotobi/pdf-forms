import { describe, expect, it } from "vitest";
import {
  decodePDFRawStream,
  degrees,
  PDFArray,
  PDFDict,
  PDFDocument,
  PDFName,
  PDFRawStream,
  rgb,
} from "pdf-lib";
import { exportPdf } from "../src/pdf/export";
import type { PageMeta, PageStyle } from "../src/editor/types";

const PNG = Uint8Array.from(
  Buffer.from(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAFgwJ/lK3mAAAAAElFTkSuQmCC",
    "base64",
  ),
);

function contentStreams(doc: PDFDocument, pageIndex: number): string[] {
  const contents = doc.getPage(pageIndex).node.Contents();
  if (!(contents instanceof PDFArray)) throw new Error("missing page contents");
  const decoded: string[] = [];
  for (let index = 0; index < contents.size(); index += 1) {
    const stream = contents.lookup(index);
    if (!(stream instanceof PDFRawStream)) throw new Error("unexpected content stream");
    decoded.push(new TextDecoder().decode(decodePDFRawStream(stream).decode()));
  }
  return decoded;
}

describe("page backgrounds", () => {
  it("draws the color before existing page content", async () => {
    const source = await PDFDocument.create();
    const page = source.addPage([600, 800]);
    page.drawRectangle({ x: 10, y: 10, width: 20, height: 20, color: rgb(1, 0, 1) });
    const sourceBytes = await source.save();
    const pages: PageMeta[] = [
      { index: 0, width: 600, height: 800, crop: page.getCropBox(), rotation: 0 },
    ];
    const styles: Record<number, PageStyle> = {
      0: { backgroundColor: "#00ff00" },
    };

    const bytes = await exportPdf(sourceBytes, pages, [], styles);
    const doc = await PDFDocument.load(bytes);
    const streams = contentStreams(doc, 0);
    expect(streams[0]).toContain("0 1 0 rg");
    expect(streams[0]).toContain("0 800 l");
    expect(streams.slice(1).join("\n")).toContain("1 0 1 rg");
  });

  it("draws an image on a rotated page", async () => {
    const source = await PDFDocument.create();
    const page = source.addPage([600, 800]);
    page.setRotation(degrees(90));
    const sourceBytes = await source.save();
    const pages: PageMeta[] = [
      { index: 0, width: 800, height: 600, crop: page.getCropBox(), rotation: 90 },
    ];
    const styles: Record<number, PageStyle> = {
      0: {
        backgroundColor: "#00ff00",
        backgroundImage: { name: "bg.png", mimeType: "image/png", bytes: PNG },
      },
    };

    const bytes = await exportPdf(sourceBytes, pages, [], styles);
    const doc = await PDFDocument.load(bytes);
    const streams = contentStreams(doc, 0);
    expect(streams).toHaveLength(1);
    expect(streams[0]).toContain("0 1 0 rg");
    expect(streams[0]).toContain("/Image");
    expect(streams[0]).toMatch(/1 -1 0\.0/);

    const resources = doc.getPage(0).node.Resources();
    const xObjects = resources?.lookup(PDFName.of("XObject"), PDFDict);
    expect(xObjects?.keys()).toHaveLength(1);
  });

  it("rejects unsupported background image types", async () => {
    const source = await PDFDocument.create();
    const page = source.addPage([600, 800]);
    const sourceBytes = await source.save();
    const pages: PageMeta[] = [
      { index: 0, width: 600, height: 800, crop: page.getCropBox(), rotation: 0 },
    ];
    const styles: Record<number, PageStyle> = {
      0: {
        backgroundColor: "#ffffff",
        backgroundImage: { name: "bg.gif", mimeType: "image/gif", bytes: PNG },
      },
    };

    await expect(exportPdf(sourceBytes, pages, [], styles)).rejects.toThrow(/PNG or JPEG/);
  });
});
