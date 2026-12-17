import { describe, expect, it } from "vitest";
import { barcodeSvg, code128Svg, makeQrMatrix, qrSvg } from "../src/pdf/barcode";

describe("barcode", () => {
  it("returns null for empty values", () => {
    expect(makeQrMatrix("")).toBeNull();
    expect(qrSvg("", 4)).toBeNull();
    expect(code128Svg("", 2)).toBeNull();
    expect(barcodeSvg("", "qr", 4)).toBeNull();
    expect(barcodeSvg("", "code128", 2)).toBeNull();
  });

  it("builds a deterministic QR matrix and SVG", () => {
    const matrix = makeQrMatrix("HELLO");
    expect(matrix).not.toBeNull();
    expect(matrix?.size).toBeGreaterThan(0);

    const svg = qrSvg("HELLO", 4);
    expect(svg).toContain("<svg");
    expect(svg).toContain("shape-rendering=\"crispEdges\"");
    expect(svg).toContain("<path");
    expect(qrSvg("HELLO", 4)).toBe(svg);
  });

  it("builds a Code 128 SVG", () => {
    const svg = code128Svg("ABC-123", 2);
    expect(svg).toContain("<svg");
    expect(svg).toContain("Code 128");
    expect(svg).toContain("<path");
    expect(code128Svg("ABC-123", 2)).toBe(svg);
  });

  it("dispatches by format", () => {
    expect(barcodeSvg("HELLO", "qr", 4)).toContain("QR code");
    expect(barcodeSvg("HELLO", "code128", 2)).toContain("Code 128 barcode");
  });

  it("rejects non-ASCII for Code 128", () => {
    expect(code128Svg("café", 2)).toBeNull();
  });
});
