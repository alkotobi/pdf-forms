// Load a PDF with pdf.js and derive page metadata used by the editor.

import * as pdfjs from "pdfjs-dist";
import type { PDFDocumentProxy } from "pdfjs-dist";
import workerUrl from "pdfjs-dist/build/pdf.worker.min.mjs?url";
import { normalizeRotation } from "./coords";
import type { PageMeta } from "../editor/types";

pdfjs.GlobalWorkerOptions.workerSrc = workerUrl;

export interface LoadedPdf {
  doc: PDFDocumentProxy;
  pages: PageMeta[];
}

/**
 * Parse PDF bytes with pdf.js. `bytes` is copied because pdf.js transfers
 * the buffer to its worker, and the caller keeps the original for export.
 */
export async function loadPdfDocument(bytes: Uint8Array): Promise<LoadedPdf> {
  const doc = await pdfjs.getDocument({
    data: bytes.slice(),
    enableXfa: false,
  }).promise;

  const pages: PageMeta[] = [];
  for (let pageNumber = 1; pageNumber <= doc.numPages; pageNumber += 1) {
    const page = await doc.getPage(pageNumber);
    const viewport = page.getViewport({ scale: 1 });
    const [x0 = 0, y0 = 0, x1 = 0, y1 = 0] = page.view;
    pages.push({
      index: pageNumber - 1,
      width: viewport.width,
      height: viewport.height,
      crop: { x: x0, y: y0, width: x1 - x0, height: y1 - y0 },
      rotation: normalizeRotation(page.rotate),
    });
  }

  return { doc, pages };
}
