# Testing

## Prerequisites

- Node 20+ and `npm ci` in `web/`.
- Go 1.21+ with cgo.
- nativeView shared library:

```bash
cd ../nativeView
cmake -S . -B build-go-shared -DNV_BUILD_SHARED=ON -DNV_BUILD_TESTS=OFF \
  -DCMAKE_BUILD_TYPE=Release
cmake --build build-go-shared --target nativeview_shared -j8
```

The Makefile points `CGO_LDFLAGS` at `../nativeView/build-go-shared` and bakes an
rpath, so `bin/pdf-forms` finds the dylib after build.

## Commands

```bash
make test       # Vitest + Go tests
make web-check  # tsc --noEmit, eslint, Vitest
make go-check   # go vet + go test ./cmd/... ./internal/...
make e2e        # Playwright, starts Vite on :5181
make check      # web-check + go-check + file-size check
```

Use `go test ./cmd/... ./internal/...`, not `go test ./...`: `web/node_modules`
contains unrelated Go packages.

## Web unit tests (`web/test`)

- `coords.test.ts` — normalized ↔ PDF for 0/90/180/270, CropBox offsets, both
  directions, clamping.
- `geometry.test.ts` — normalized rectangle create/move/resize/clamp. Uses
  `toBeCloseTo`.
- `history.test.ts` — snapshot capture, selection-only no-ops, stack capping,
  and undo/redo transitions.
- `naming.test.ts` — unique `text_1`, `text_2`, … names and collision handling.
- `fonts.test.ts` — family/bold/italic → standard font matrix, descriptor
  round-trips, and default-appearance parsing for aliases and fallbacks.
- `export.test.ts` — builds a PDF in memory with pdf-lib (including a rotated,
  offset-CropBox page), exports fields, reloads the bytes, and asserts the
  AcroForm field name, page, rectangle, flags, and font family/style. Also
  verifies imported source fields are not recreated, dirty source fields are
  edited in place (name, type, flags, colors, font, fixed rectangle/value), and
  separate page annotations receive the updated metadata.
- `sourceFields.test.ts` — reads existing text widgets from an in-memory PDF,
  including rotation, CropBox, flags, colors, value, page mapping, separate
  field/page-widget objects, and reversed `/Rect` corners.
- `blank.test.ts` — generates a new US Letter PDF, clamps the page count, and
  honors a custom page size.
- `pageBackground.test.ts` — applies a background color and a PNG image behind
  existing content, including on a rotated page, and rejects non-PNG/JPEG bytes.
- `store.test.ts` — verifies source property updates/renames mark fields dirty
  and propagate to shared widgets, names stay unique, geometry stays fixed,
  deletion is rejected, and page selection/background styles are stored and
  cleared. Also covers undo/redo for field edits, add/remove, background
  changes, gesture coalescing, redo-stack clearing, and copy/paste/duplicate
  naming and offsets.
- `fixtures.ts` — in-memory PDF fixtures. No binary fixtures committed.

Tests are hermetic: no network, no clock dependence, no filesystem writes.

## Browser e2e (`web/e2e`)

`editor.spec.ts` generates a one-page PDF, opens it through the file chooser,
drags a text field, exports, reads the download, and verifies the exported form
contains the field with a non-trivial rectangle. A second test opens a PDF with
an existing text widget, renames and restyles it, exports, and verifies the
renamed field plus the separate page annotation. It also confirms Delete does
not remove it. A third test places and exports a text field. A fourth creates a
blank US Letter PDF, sets a page background color and image, and verifies the
exported page size and background content stream; it also undoes/redoes the
color change. A fifth test creates a field, copies and pastes it, then walks
the undo and redo stacks. Playwright owns its Vite server; do not reuse a port
already in use.

## Go tests (`internal/webassets`)

Use `testing/fstest` to avoid real files. Current coverage:

- `/` serves `index.html` with `no-cache`.
- Hashed assets get `immutable` cache headers.
- Unknown extensionless routes fall back to `index.html`; missing assets 404.
- `/healthz`, method rejection, security headers, and a missing-index error.

## Manual smoke test

1. `make run`.
2. Open a PDF with a rotation and a non-zero CropBox, or start with a new blank
   PDF.
3. Drag a text field; move/resize it. Click a page to set a background color or
   a PNG/JPEG image; confirm it appears behind existing content.
4. Undo/redo a drag, a property edit, and a background change. Copy the field
   and paste it; confirm the clone gets a unique name and a small offset.
5. Set required/read-only, rename, change font family/size/bold/italic.
6. Export and open the result in Preview/Acrobat; confirm the field and flags.
7. Repeat with an existing form: select an old field, edit its name, type,
   flags, and colors, attempt Delete (must not remove it), then export; the
   field and value must be present with the edits applied.

## macOS app bundle

`make build` (or `make app`) writes `dist/PDF Forms.app` and links the embedded
`libnativeview.dylib` from `Contents/Frameworks`. The build fails if the
executable or dylib references anything outside the bundle or macOS system
paths. Verify with:

```bash
otool -L "dist/PDF Forms.app/Contents/MacOS/pdf-forms"
otool -L "dist/PDF Forms.app/Contents/Frameworks/libnativeview.dylib"
codesign --verify --deep --strict "dist/PDF Forms.app"
open "dist/PDF Forms.app"
```

The bundle is ad-hoc signed by default. For distribution, pass a Developer ID
with `make app CODESIGN_ID="Developer ID Application: ..."`.

## What to add with changes

- New field type: export round-trip test + e2e path.
- New rotation/CropBox case: paired coordinate tests in both directions.
- New endpoint/header: `internal/webassets` test.
- UI behavior: at least one e2e assertion if it affects open/drag/export.
- Bug fix: a regression test that fails before the fix.

## CI expectations

`make check` must pass; `make e2e` must pass for UI/export changes. Do not
weaken lint rules, CSP, or tests to get green.
