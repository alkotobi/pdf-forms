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
- Name, required, read-only, font family/size/bold/italic, default value.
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
- Design/Preview mode shipped: Preview fills text values, renders linked QR
  barcodes live, and exports/prints a flattened filled PDF.
- Keyboard nudging shipped: arrow keys move the selected editor field by 1pt
  (10pt with Shift), clamped to the page, coalesced into one undo step.
- Dirty-state guard on close/open and on unload shipped, with save/discard/cancel.
- Remaining: multi-select, resize modifiers/aspect lock, z-order for overlap,
  page navigation, persisted zoom/scroll.

## M4 — More widgets

- Checkbox, radio group, dropdown, list box; option editing.
- Field appearance parity across Acrobat, Preview, Chrome.
- Export round-trip tests per type; e2e for at least one new type.

## M5 — Project file (in progress)

- `.pdfproj.json` sidecar shipped (v1): source metadata (name/size), fields,
  page styles (including embedded background image bytes), app marker.
- Save/open/restore shipped; opening a project prompts for the source PDF when
  name/size do not match the loaded document.
- Remaining: stronger source fingerprint (hash), schema versioning (`zod`) and
  migration strategy, richer mismatch UX, and include preview/default values policy.

## M6 — Existing fields (in progress)

- Read-only inspection of existing text/multiline widgets shipped in v1.
- Property editing shipped: name, type, required/read-only, font
  family/size/bold/italic, and border/background/text colors, applied in place while preserving value,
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
