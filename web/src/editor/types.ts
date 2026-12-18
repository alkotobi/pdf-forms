// Core editor types shared by the PDF, store, and UI layers.

export type Rotation = 0 | 90 | 180 | 270;
export type AppMode = "design" | "preview";
export type Tool = "select" | "text" | "barcode";
export type FieldType = "text" | "multiline" | "checkbox" | "radio" | "dropdown" | "list" | "barcode";
export type FontFamily = "Helvetica" | "Times" | "Courier";
export type BarcodeFormat = "qr" | "code128";

export interface Point {
  x: number;
  y: number;
}

export interface Size {
  width: number;
  height: number;
}

/** A rectangle in PDF points (unrotated page space). */
export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** A PDF box (CropBox or MediaBox) in PDF points. */
export interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** Display metadata for one page, matching what pdf.js renders. */
export interface PageMeta {
  index: number;
  /** Displayed width in points with page rotation applied. */
  width: number;
  /** Displayed height in points with page rotation applied. */
  height: number;
  /** Unrotated CropBox in PDF points. */
  crop: Box;
  rotation: Rotation;
}

/**
 * A form field. `rect` is normalized to the displayed page in
 * [0..1] top-left coordinates, so zoom and DPR never affect it.
 */
export interface Field {
  id: string;
  name: string;
  type: FieldType;
  /** "editor" fields are exported; "source" fields come from the original PDF. */
  origin: "editor" | "source";
  /** Original AcroForm name for source fields; used to find the field on export. */
  sourceName?: string;
  /** Index in the source form's field list; disambiguates duplicate names. */
  sourceFieldIndex?: number;
  /** True after a source field's properties were edited in the inspector. */
  sourceDirty?: boolean;
  page: number;
  rect: Rect;
  required: boolean;
  readOnly: boolean;
  fontSize: number;
  /** Standard PDF font family. */
  fontFamily: FontFamily;
  /** Render the field text in the family's bold face. */
  bold: boolean;
  /** Render the field text in the family's italic/oblique face. */
  italic: boolean;
  /** Border width in PDF points; 0 draws no border. */
  borderWidth: number;
  /** Border color as `#rrggbb`; only visible when `borderWidth > 0`. */
  borderColor: string;
  /** Widget fill color as `#rrggbb`, or `transparent` for no fill. */
  backgroundColor: string;
  /** Field text color as `#rrggbb`. */
  textColor: string;
  defaultValue?: string;
  options?: string[];
  /** For barcode fields: editor field id whose preview value is encoded. */
  sourceFieldId?: string;
  /** Barcode encoding format. Defaults to QR for legacy/unspecified fields. */
  barcodeFormat?: BarcodeFormat;
}

export interface PageBackgroundImage {
  name: string;
  mimeType: string;
  bytes: Uint8Array;
}

/** User-applied page style. Entries exist only after a page is edited. */
export interface PageStyle {
  backgroundColor: string;
  backgroundImage?: PageBackgroundImage;
}

export interface PdfSource {
  name: string;
  bytes: Uint8Array;
}
