// Apply page background color/image behind existing PDF content.

import { degrees, PDFArray, PDFDocument, type PDFPage } from "pdf-lib";
import type { PageStyle, Rotation } from "../editor/types";
import { normalizeRotation, pageImagePlacement } from "./coords";
import { hexToRgb } from "./colors";

const MAX_BACKGROUND_BYTES = 20 * 1024 * 1024;
const WHITE: [number, number, number] = [1, 1, 1];

async function embedBackgroundImage(doc: PDFDocument, style: PageStyle) {
  const image = style.backgroundImage;
  if (!image) return null;
  if (image.bytes.byteLength > MAX_BACKGROUND_BYTES) {
    throw new Error(`page background image "${image.name}" is larger than 20 MB`);
  }
  const mime = image.mimeType.toLowerCase();
  if (mime === "image/png") return doc.embedPng(image.bytes);
  if (mime === "image/jpeg" || mime === "image/jpg") return doc.embedJpg(image.bytes);
  throw new Error(`page background image "${image.name}" must be PNG or JPEG`);
}

async function applyPageBackground(
  doc: PDFDocument,
  page: PDFPage,
  style: PageStyle,
  rotation: Rotation,
): Promise<void> {
  const image = await embedBackgroundImage(doc, style);
  const crop = page.getCropBox();
  page.node.normalize();
  const beforeContents = page.node.Contents();
  const beforeCount = beforeContents instanceof PDFArray ? beforeContents.size() : 0;

  page.drawRectangle({
    x: crop.x,
    y: crop.y,
    width: crop.width,
    height: crop.height,
    color: hexToRgb(style.backgroundColor, WHITE),
  });

  if (image) {
    page.drawImage(image, {
      ...pageImagePlacement(crop, rotation),
      rotate: degrees(rotation),
    });
  }

  const contents = page.node.Contents();
  if (!(contents instanceof PDFArray)) return;
  const added = contents.size() - beforeCount;
  for (let index = 0; index < added; index += 1) {
    const last = contents.size() - 1;
    const stream = contents.get(last);
    contents.remove(last);
    contents.insert(0, stream);
  }
}

/** Apply edited page backgrounds before field widgets are written. */
export async function applyPageBackgrounds(
  doc: PDFDocument,
  pageStyles: Record<number, PageStyle>,
): Promise<void> {
  const pages = doc.getPages();
  for (const [key, style] of Object.entries(pageStyles)) {
    const index = Number(key);
    const page = pages[index];
    if (!page) {
      throw new Error(`page ${index + 1} is missing from the PDF`);
    }
    const rotation = normalizeRotation(page.getRotation().angle);
    await applyPageBackground(doc, page, style, rotation);
  }
}
