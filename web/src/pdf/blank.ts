// Create a new blank PDF document without touching the filesystem.

import { PDFDocument } from "pdf-lib";

export const LETTER_SIZE = { width: 612, height: 792 };

export interface BlankPageSize {
  width: number;
  height: number;
}

/** One US Letter page by default. Page count is clamped to a sane bound. */
export async function createBlankPdf(
  pageCount = 1,
  size: BlankPageSize = LETTER_SIZE,
): Promise<Uint8Array> {
  const count = Math.min(100, Math.max(1, Math.floor(pageCount)));
  const width = Math.max(1, size.width);
  const height = Math.max(1, size.height);
  const doc = await PDFDocument.create();
  for (let index = 0; index < count; index += 1) {
    doc.addPage([width, height]);
  }
  return doc.save({ useObjectStreams: false });
}

/** Create a blank PDF with explicit per-page sizes. */
export async function createBlankPdfForPages(sizes: BlankPageSize[]): Promise<Uint8Array> {
  const safe = (sizes.length > 0 ? sizes : [LETTER_SIZE]).slice(0, 100).map((size) => ({
    width: Math.max(1, size.width),
    height: Math.max(1, size.height),
  }));
  const doc = await PDFDocument.create();
  for (const size of safe) {
    doc.addPage([size.width, size.height]);
  }
  return doc.save({ useObjectStreams: false });
}
