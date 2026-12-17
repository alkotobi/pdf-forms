# pdf-forms

A desktop PDF form designer. Create a blank PDF or open any PDF, drag text
fields onto the page, set page backgrounds, and export a fillable AcroForm PDF
that works in Acrobat, Preview, and browsers.

The UI is React + TypeScript + pdf.js; export uses pdf-lib. A small Go binary
hosts the built UI locally and opens it in a native window via
[nativeView](../nativeView).

## Status

Current build: create a blank US Letter PDF or open any PDF, place/resize/move
text, multiline, and QR barcode fields, edit name/flags and font family/size/bold/italic,
style field border/background/text colors, and export a fillable PDF. Preview mode
fills test values, updates linked QR barcodes, and can save/print a flattened filled PDF.
Projects can be saved/loaded as a `.pdfproj.json` sidecar (fields + page styles + source metadata).
Click a page to set a background color or a PNG/JPEG background image; backgrounds
render behind existing page content. Rotation and CropBox are handled. Existing
source text and multiline fields are visible and selectable; their supported properties
can be edited and are applied in place on export. Their position, size, and value stay unchanged, and deletion is
not available. Checkboxes, radio groups, dropdowns, and list boxes remain next (M4).

## Quick start

```bash
# 1. Build the nativeView shared library once (if not already built)
cd ../nativeView
cmake -S . -B build-go-shared -DNV_BUILD_SHARED=ON -DNV_BUILD_TESTS=OFF \
  -DCMAKE_BUILD_TYPE=Release
cmake --build build-go-shared --target nativeview_shared -j8
# produces build-go-shared/libnativeview.dylib

# 2. Install web deps, build the UI, build and run the app
cd ../pdf_forms
make deps
make run
```

The app serves its embedded assets on a random `127.0.0.1` port and opens a
native window. There is no external network access.

## Development

```bash
make web          # typecheck + production build into web/dist
make build        # web + Go binary + self-contained app bundle
make app          # same as make build
make test         # Vitest unit/round-trip tests + Go tests
make e2e          # Playwright: open, drag, export, inspect the PDF
make check        # everything above plus lint and file-size limits
```

`make build` produces `dist/PDF Forms.app`. The UI is embedded in the Go binary;
`libnativeview.dylib` is copied into `Contents/Frameworks` and the executable is
repointed at it, so the bundle has no dependency on this checkout or the
nativeView build directory. The bundle is ad-hoc signed by default; set
`CODESIGN_ID="Developer ID Application: ..."` to sign with a real identity.
`make run-app` opens the built bundle and `make run` runs the development
binary from `bin/`.

Run the UI alone in a browser with `cd web && npm run dev`. In the desktop app,
Open/Save use native macOS panels through the Go shell; the browser fallback
uses `<input type="file">` and a download link.

## How it works

1. `pdf/blank.ts` creates a new US Letter PDF; otherwise `pdf/document.ts`
   loads the source with pdf.js and records each page's displayed size, CropBox,
   and rotation. `pdf/sourceFields.ts` imports existing text widgets with
   pdf-lib as editable source entries.
2. The UI stores field rectangles normalized to the displayed page (`0..1`,
   top-left), so zoom, device pixel ratio, and scrolling never affect geometry.
   Page backgrounds live in the same store as per-page `PageStyle` entries.
   `editor/project.ts` serializes/deserializes the `.pdfproj.json` sidecar.
3. `pdf/export.ts` converts each editor rectangle back to unrotated PDF points
   through `pdf/coords.ts` and writes AcroForm widgets with pdf-lib. Edited
   source fields are updated in place; untouched source fields are left
   untouched. `pdf/pageBackground.ts` paints colors and stretched PNG/JPEG
   images behind existing content before widgets are added. `pdf/barcode.ts`
   renders linked QR codes; filled export flattens preview values.

See `docs/COORDINATES.md` for the transform and `docs/ARCHITECTURE.md` for the
module boundaries.

## Limitations

- Only text/multiline AcroForm fields and QR barcode visuals export today.
- Page background images are PNG/JPEG only (max 20 MB) and are stretched to
  fill the page; positioning, cropping, and opacity are not available.
- Existing source text/multiline fields can have their supported properties
  edited, but cannot be moved, resized, or deleted.
- Project sidecars store source metadata (name/size) but not the PDF bytes; the
  source PDF must be available when opening a project.
- No AcroForm JavaScript, calculations, XFA, digital signatures, or encryption.
- Arabic/RTL shaping is planned for M8.

## Layout

```
cmd/pdf-forms/       native shell + local asset server
internal/webassets/  embedded dist, CSP headers, HTTP handler tests
web/src/             React app, editor state, PDF boundaries
web/test/            Vitest unit + PDF round-trip tests
web/e2e/             Playwright test
packaging/           macOS app Info.plist template
scripts/             size check and app-bundle helper
docs/                architecture, coordinates, testing, roadmap
```

## License

Private project. Third-party licenses follow the dependencies in
`web/package.json` (pdf.js Apache-2.0, pdf-lib MIT, React MIT).
