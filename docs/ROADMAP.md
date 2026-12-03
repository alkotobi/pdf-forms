# Roadmap

Tentative. A milestone is done only when its tests and docs land and
`make check` (+ `make e2e` for UI/export) passes.

## M0 — Scaffold (done)

- React/TypeScript/Vite app, Go + nativeView shell, embedded asset server.
- pdf.js rendering and pdf-lib export boundaries.
- CSP, local-only server, unit test baseline.

## M1 — Text fields end to end (done)

- Open arbitrary PDFs; honor CropBox and 0/90/180/270 rotation.
- Drag to create text/multiline fields; move/resize; select; delete.
- Name, required, read-only, font size, default value.
- Export real AcroForm widgets; preserve source fields and page content.
- Round-trip and Playwright tests.

## M2 — Page properties (done)

- Create a new blank US Letter PDF, or open an existing PDF.
- Per-page background color and a stretched PNG/JPEG image, painted behind
  existing page content.
- Rotation-aware image placement through `coords.pageImagePlacement`.
- `blank.test.ts`, `pageBackground.test.ts`, and a blank/background e2e.

## M3 — Editing UX (in progress)

- Undo/redo for fields and page backgrounds shipped. Continuous drag/resize
  gestures are coalesced into one step.
- Copy/paste and duplicate of editor fields shipped, with unique names and a
  small offset; source fields are read-only and cannot be copied.
- Remaining: keyboard nudging, multi-select, resize modifiers/aspect lock,
  z-order for overlap, page navigation, persisted zoom/scroll, dirty-state
  guard on close/open.

## M4 — More widgets

- Checkbox, radio group, dropdown, list box; option editing.
- Field appearance parity across Acrobat, Preview, Chrome.
- Export round-trip tests per type; e2e for at least one new type.

## M5 — Project file

- `.pdfproj.json` sidecar with source fingerprint + fields + app version.
- Save/open/restore; reject mismatched source with a clear error.
- Schema versioning (`zod`) and migration strategy; only then invent the schema.

## M6 — Existing fields (in progress)

- Read-only inspection of existing text/multiline widgets shipped in v1.
- Property editing shipped: name, type, required/read-only, font size, and
  border/background/text colors, applied in place while preserving value,
  rectangle, and non-editor properties. Separate page annotations are updated
  too.
- Import through `pdfRectToNormalized`; reuse the same coordinate tests.
- Remaining: moving/resizing existing widgets, deletion, and non-text types.

## M7 — Import/templates

- CSV field-name lists, reusable field sets, batch placement helpers.
- No network; templates are local files.

## M8 — Internationalization

- Arabic/RTL and complex-script shaping for field text and appearances.
- Centralized strings; locale-aware UI. Requires a shaping-capable font path.

## Explicit non-goals for v1

XFA, AcroForm JavaScript, calculations, digital signatures, PDF/A, encryption
or DRM bypass, cloud sync, telemetry.
