// Barcode helpers. QR uses qrcode-generator; Code 128 is a small built-in encoder.
// UI renders SVG; PDF export draws vector rectangles for crisp, dependency-free output.

import qrcode from "qrcode-generator";
import type { PDFPage } from "pdf-lib";
import { rgb } from "pdf-lib";
import type { BarcodeFormat } from "../editor/types";

export interface QrMatrix {
  size: number;
  dark: (row: number, col: number) => boolean;
}

const QUIET_ZONE = 4;

export function makeQrMatrix(value: string): QrMatrix | null {
  if (!value) return null;
  const qr = qrcode(0, "M");
  qr.addData(value, "Byte");
  qr.make();
  const size = qr.getModuleCount();
  return { size, dark: (row, col) => qr.isDark(row, col) };
}

export function qrSvg(value: string, pixelSize: number): string | null {
  const matrix = makeQrMatrix(value);
  if (!matrix) return null;
  const total = matrix.size + QUIET_ZONE * 2;
  const dim = total * pixelSize;
  let path = "";
  for (let row = 0; row < matrix.size; row += 1) {
    for (let col = 0; col < matrix.size; col += 1) {
      if (!matrix.dark(row, col)) continue;
      const x = (col + QUIET_ZONE) * pixelSize;
      const y = (row + QUIET_ZONE) * pixelSize;
      path += `M${x},${y}h${pixelSize}v${pixelSize}h-${pixelSize}z `;
    }
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${dim} ${dim}" width="${dim}" height="${dim}" shape-rendering="crispEdges" role="img" aria-label="QR code"><rect width="${dim}" height="${dim}" fill="#ffffff"/><path d="${path}" fill="#000000"/></svg>`;
}

/** Draw a QR code into a PDF page rectangle (PDF points, bottom-left origin). */
export function drawQrOnPage(
  page: PDFPage,
  rect: { x: number; y: number; w: number; h: number },
  value: string,
): void {
  const matrix = makeQrMatrix(value);
  // Always draw white background for the field area.
  page.drawRectangle({ x: rect.x, y: rect.y, width: rect.w, height: rect.h, color: rgb(1, 1, 1) });
  if (!matrix) return;

  const total = matrix.size + QUIET_ZONE * 2;
  const module = Math.min(rect.w, rect.h) / total;
  if (module <= 0) return;
  const qrSize = module * total;
  const offsetX = rect.x + (rect.w - qrSize) / 2;
  const offsetY = rect.y + (rect.h - qrSize) / 2;

  for (let row = 0; row < matrix.size; row += 1) {
    for (let col = 0; col < matrix.size; col += 1) {
      if (!matrix.dark(row, col)) continue;
      // PDF y grows up; QR row 0 is top.
      const x = offsetX + (col + QUIET_ZONE) * module;
      const y = offsetY + (total - (row + QUIET_ZONE) - 1) * module;
      page.drawRectangle({ x, y, width: module, height: module, color: rgb(0, 0, 0) });
    }
  }
}

const CODE128_PATTERNS = [
  "212222","222122","222221","121223","121322","131222","122213","122312","132212","221213",
  "221312","231212","112232","122132","122231","113222","123122","123221","223211","221132",
  "221231","213212","223112","312131","311222","321122","321221","312212","322112","322211",
  "212123","212321","232121","111323","131123","131321","112313","132113","132311","211313",
  "231113","231311","112133","112331","132131","113123","113321","133121","313121","211331",
  "231131","213113","213311","213131","311123","311321","331121","312113","312311","332111",
  "314111","221411","431111","111224","111422","121124","121421","141122","141221","112214",
  "112412","122114","122411","142112","142211","241211","221114","413111","241112","134111",
  "111242","121142","121241","114212","124112","124211","411212","421112","421211","212141",
  "214121","412121","111143","111341","131141","114113","114311","411113","411311","113141",
  "114131","311141","411131","211412","211214","211232","2331112",
] as const;

const START_B = 104;
const START_C = 105;
const STOP = 106;
const CODE_C = 99;
const CODE_B = 100;

function code128Widths(value: string): number[] | null {
  if (!value) return null;
  for (let i = 0; i < value.length; i += 1) {
    const code = value.charCodeAt(i);
    if (code < 32 || code > 126) return null;
  }

  const codes: number[] = [];
  let i = 0;
  let mode: "B" | "C" | null = null;

  const digitRun = (index: number): number => {
    let n = 0;
    while (index + n < value.length && /[0-9]/.test(value[index + n]!)) n += 1;
    return n;
  };

  while (i < value.length) {
    const digits = digitRun(i);
    const canUseC = mode === "C" ? digits >= 2 : digits >= 4;
    if (canUseC && digits % 2 === 0) {
      if (mode !== "C") {
        codes.push(mode === null ? START_C : CODE_C);
        mode = "C";
      }
      codes.push(Number(value.slice(i, i + 2)));
      i += 2;
      continue;
    }
    if (mode !== "B") {
      codes.push(mode === null ? START_B : CODE_B);
      mode = "B";
    }
    codes.push(value.charCodeAt(i) - 32);
    i += 1;
  }

  if (codes.length === 0 || mode === null) return null;
  let checksum = codes[0]!;
  for (let idx = 1; idx < codes.length; idx += 1) {
    checksum += codes[idx]! * idx;
  }
  codes.push(checksum % 103);
  codes.push(STOP);

  const widths: number[] = [];
  for (const code of codes) {
    const pattern = CODE128_PATTERNS[code];
    if (!pattern) return null;
    for (const ch of pattern) widths.push(Number(ch));
  }
  return widths;
}

export function code128Svg(value: string, px: number): string | null {
  const widths = code128Widths(value);
  if (!widths) return null;
  const quiet = 10;
  const barHeight = Math.max(40, px * 10);
  const totalWidth = widths.reduce((a, b) => a + b, 0) + quiet * 2;
  const width = totalWidth * px;
  const height = barHeight;
  let x = quiet * px;
  let path = "";
  for (let i = 0; i < widths.length; i += 1) {
    const w = widths[i]! * px;
    if (i % 2 === 0) path += `M${x},0h${w}v${height}h-${w}z `;
    x += w;
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}" preserveAspectRatio="none" shape-rendering="crispEdges" role="img" aria-label="Code 128 barcode"><rect width="${width}" height="${height}" fill="#ffffff"/><path d="${path}" fill="#000000"/></svg>`;
}

export function drawCode128OnPage(
  page: PDFPage,
  rect: { x: number; y: number; w: number; h: number },
  value: string,
): void {
  page.drawRectangle({ x: rect.x, y: rect.y, width: rect.w, height: rect.h, color: rgb(1, 1, 1) });
  const widths = code128Widths(value);
  if (!widths || rect.w <= 0 || rect.h <= 0) return;
  const quiet = 10;
  const total = widths.reduce((a, b) => a + b, 0) + quiet * 2;
  const module = rect.w / total;
  if (module <= 0) return;
  const barHeight = rect.h * 0.82;
  const barY = rect.y + (rect.h - barHeight) / 2;
  let x = rect.x + quiet * module;
  for (let i = 0; i < widths.length; i += 1) {
    const w = widths[i]! * module;
    if (i % 2 === 0) {
      page.drawRectangle({ x, y: barY, width: w, height: barHeight, color: rgb(0, 0, 0) });
    }
    x += w;
  }
}

export function barcodeSvg(value: string, format: BarcodeFormat, pixelSize: number): string | null {
  return format === "code128" ? code128Svg(value, pixelSize) : qrSvg(value, pixelSize);
}

export function drawBarcodeOnPage(
  page: PDFPage,
  rect: { x: number; y: number; w: number; h: number },
  value: string,
  format: BarcodeFormat,
): void {
  if (format === "code128") {
    drawCode128OnPage(page, rect, value);
    return;
  }
  drawQrOnPage(page, rect, value);
}
