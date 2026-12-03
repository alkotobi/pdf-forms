// Test fixtures: generate small PDFs with known CropBox/rotation.

import { PDFDocument, degrees } from "pdf-lib";
import { displayedSize, normalizeRotation } from "../src/pdf/coords";
import type { PageMeta, Rotation } from "../src/editor/types";

export interface PageSpec {
  width?: number;
  height?: number;
  crop?: { x: number; y: number; width: number; height: number };
  rotation?: Rotation;
}

export interface Fixture {
  bytes: Uint8Array;
  pages: PageMeta[];
}

export async function makeFixture(specs: PageSpec[]): Promise<Fixture> {
  const doc = await PDFDocument.create();
  const pages: PageMeta[] = [];

  specs.forEach((spec, index) => {
    const page = doc.addPage([spec.width ?? 600, spec.height ?? 800]);
    if (spec.crop) {
      page.setCropBox(spec.crop.x, spec.crop.y, spec.crop.width, spec.crop.height);
    }
    if (spec.rotation) {
      page.setRotation(degrees(spec.rotation));
    }

    const crop = page.getCropBox();
    const rotation = normalizeRotation(page.getRotation().angle);
    const display = displayedSize(crop, rotation);
    pages.push({ index, width: display.width, height: display.height, crop, rotation });
  });

  const bytes = await doc.save();
  return { bytes, pages };
}
