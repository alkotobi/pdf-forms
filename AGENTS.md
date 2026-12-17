# AGENTS.md — pdf-forms

Project rules for AI agents and humans. Read this before editing.

`pdf-forms` is a desktop PDF form designer: open any PDF, drag form controls onto
pages, and export a real fillable AcroForm PDF. It is a React + TypeScript UI in
`web/`, wrapped by a Go + [nativeView](../nativeView) desktop shell.

Keywords MUST, MUST NOT, SHOULD, MAY follow RFC 2119. Items marked **[HARD]**
must pass before a change is considered done.

---

## 1. Current scope (v1)

Supported:
- Arbitrary PDFs, any page size, CropBox, and page rotation 0/90/180/270.
- Create a new blank US Letter PDF, or open an existing PDF.
- Add **text** and **multiline** fields, name/required/read-only, and font
  family/size/bold/italic.
- Inspect and edit existing text/multiline field properties in place (name,
  type, required/read-only, font family/size/bold/italic, and
  border/background/text colors).
- Inspect a page and set its background color and/or PNG/JPEG background image.
- Export AcroForm widgets that open and fill in Acrobat, Preview, Chrome.
- Preserve source PDF content and existing fields; untouched widgets are never
  recreated.
- `.pdfproj.json` project sidecar (fields + source metadata) is planned; do not
  invent the schema before `docs/ROADMAP.md` says so.

Explicitly out of scope for v1 (do not add without an approved plan):
- Moving, resizing, recreating, or deleting pre-existing source fields; only
  their supported text/multiline properties are edited in place.
- Checkbox/radio/dropdown/list widgets (M4), XFA, AcroForm JavaScript,
  calculations, signatures, PDF/A, encryption/DRM.
- Arabic/RTL text and complex-script shaping (M8).
- Background image positioning, cropping, opacity, SVG/WebP, or remote URLs.
- Network sync, cloud storage, telemetry.

Never implement DRM circumvention. Never add a dependency that changes the
license model (no GPL/AGPL) without human approval.

---

## 2. Commands

```bash
make deps       # npm ci
make web        # typecheck + Vite build, copy dist into the Go embed dir
make build      # web + Go binary (bin/pdf-forms) + dist/PDF Forms.app
make app        # same as make build
make run        # build + launch the dev binary
make run-app    # build + open dist/PDF Forms.app
make test       # vitest + Go tests
make web-check  # typecheck + eslint + vitest
make e2e        # Playwright (starts Vite on 5181)
make check      # web-check + go-check + size
```

NativeView must be built first:
`../nativeView/build-go-shared/libnativeview.dylib` (see `docs/TESTING.md`).
Go builds use `CGO_LDFLAGS` from the Makefile; do not hardcode paths in source.

`go test ./...` from the repo root also walks `web/node_modules` (some packages
ship Go files). Use the Makefile, or `go test ./cmd/... ./internal/...`.

---

## 3. Layout

```
cmd/pdf-forms/          Go entry point (native window + local asset server)
internal/webassets/     embedded UI server, security headers, tests
web/src/editor/         types, store (zustand), geometry, naming
web/src/pdf/            coords, pdf.js loader, pdf-lib exporter, blank PDFs,
                        page backgrounds, fonts, shared colors
web/src/platform/       nativeView bridge with browser fallback
web/src/ui/             React components
web/test/               vitest unit + PDF round-trip tests
web/e2e/                Playwright end-to-end test
web/dist/               build output (gitignored)
internal/webassets/dist embedded copy of web/dist (gitignored except .gitkeep)
dist/                   macOS app bundle output (gitignored)
packaging/              macOS app Info.plist template
scripts/                size check and app-bundle helper
docs/                   architecture, coordinates, testing, roadmap
```

Keep one responsibility per file. Aim ≤ 400 lines; 1000 is a hard cap
(`make size`). File names describe the domain, not the framework.

---

## 4. Hard rules

1. **[HARD] All coordinate math goes through `web/src/pdf/coords.ts`.**
   Never duplicate rotation, CropBox, or axis-flip logic in components, tests,
   or the exporter.
2. **[HARD] Field rectangles are stored normalized** to the **displayed**
   (post-rotation) page: `x, y, w, h` in `[0..1]`, origin top-left. Convert only
   at export/import boundaries.
3. **[HARD] No behavior change without a test.** A bug fix starts with a failing
   regression test. Export changes need a PDF round-trip test.
4. **[HARD] Keep pdf.js and pdf-lib out of React components.** Components call
   `pdf/document.ts`, `pdf/export.ts`, and the store.
5. **[HARD] Untrusted PDFs stay untrusted.** Bound work, do not evaluate PDF
   JavaScript, keep `enableXfa: false`, and never string-concatenate paths.
6. **[HARD] No `eval`, no remote code, no network fetches from the UI.** The
   app is local-first; CSP is set in both `index.html` and the Go server.
7. **[HARD] Export must not silently drop data.** If a field type cannot be
   exported, fail with a clear error; do not skip it.
8. **[HARD] Unit tests are hermetic.** No network, no real clock, no reliance on
   `~/Downloads`, no fixed ports. Playwright owns browser testing.
9. **[HARD] Never weaken a test, lint rule, or CSP to make a build pass.**
10. **[HARD] No secrets, no user PDFs, and no personal data in the repo.**
    Fixtures are generated in memory or scrubbed.

---

## 5. Coordinate invariant (why this matters)

pdf.js renders the **rotated** page with a top-left origin. pdf-lib writes in
**unrotated PDF user space** with a bottom-left origin and a CropBox offset.

- Overlay boxes: `left = rect.x * page.width`, `top = rect.y * page.height`.
- Export: `normalizedToPdfRect(field.rect, crop, rotation)`.
- Import/inspection: `pdfRectToNormalized(...)`, its exact inverse.

If a field is off by a rotation or half a point, fix `coords.ts` plus its tests —
never patch an individual view. See `docs/COORDINATES.md`.

pdf-lib grows a widget rectangle by `borderWidth` and shifts it by half the
border. `export.ts` compensates so the **outer** widget rect equals the editor
rect. Keep that compensation covered by `web/test/export.test.ts`.

---

## 6. UI conventions

- State lives in `editor/store.ts` (zustand). Components read via selectors and
  dispatch actions; no derived state duplicated in `useState`.
- Tools are explicit (`select`, `text`). Drag-to-create uses one pointer path;
  selection uses another. Keep hit targets separate from rendering.
- CSS is plain CSS in `web/src/styles.css` with BEM-ish class names; no CSS
  framework. Colors/spacing come from the variables at the top of the file.
- Every interactive control has a stable `data-testid` used by Playwright.
- Accessibility: real `<button>`, labels for inputs, keyboard focus visible.
- Text is English in v1 and centralized where practical for future i18n.

---

## 7. PDF export rules

- Load the source with pdf-lib, add widgets, then save. Do not rasterize pages.
- Preserve source fields. Apply edits only to source fields marked `sourceDirty`;
  update both the AcroForm field and matching page annotations when producers
  keep them as separate objects. New field names must be unique
  (`editor/naming.ts`).
- Map each field's family/bold/italic to a standard PDF font through
  `pdf/fonts.ts`; keep the default appearance and the embedded font in sync.
- Required/read-only/multiline flags must map to AcroForm flags.
- Apply page backgrounds before fields so they render behind existing page
  content; rotate image placement through `pageImagePlacement`, never ad hoc.
- Export at the page's CropBox; verify `assertSameGeometry` still guards stale
  page metadata.
- Round-trip tests must load the exported bytes with pdf-lib **and** assert the
  widget name, page, and rectangle.

---

## 8. Testing

- Unit: `web/test/*.test.ts` (Vitest, jsdom-free). Table-driven; assert
  behavior, not implementation. Use `toBeCloseTo` for geometry.
- Blank PDFs and page backgrounds: test `blank.test.ts`, `pageBackground.test.ts`,
  `coords.test.ts`, and `store.test.ts`; e2e covers new blank → background →
  export.
- PDF round-trip: build a fixture PDF in memory with pdf-lib, export, reload,
  inspect the form. No committed binary fixtures unless necessary.
- E2E: `web/e2e/editor.spec.ts` opens generated PDFs, drags a text field and
  edits an existing source field, exports, and inspects the downloaded PDF.
- Go: `internal/webassets` tests use `testing/fstest`; no real filesystem.
- A new rotation case requires a matching `coords.test.ts` case in both
  directions (normalized → PDF → normalized).

Coverage targets: `coords.ts`, `export.ts`, `geometry.ts`, `naming.ts` ≥ 90%;
other modules ≥ 70%, including `blank.ts` and `pageBackground.ts`. Do not chase
coverage with no-op tests.

---

## 9. Workflow for agents

1. Read this file, `docs/ARCHITECTURE.md`, and the files you will touch.
2. Write a short plan (files, tests, risks).
3. Add/modify a failing test.
4. Implement the smallest change.
5. Run `make check`; run `make e2e` when UI/export changes.
6. Update docs in the same change.
7. Report with the template below.

Do not commit unless asked. Do not reformat unrelated files. Do not add TODOs
without an issue reference.

### Report template

```
## Summary
<what and why>

## Changes
- path — what changed

## Tests
- <added/updated>; make check: PASS|FAIL (details)

## Docs
- <updated>

## Risks / Follow-ups
- <gaps or questions>

## Verification
- <commands actually run>
```

---

## 10. Git

- Conventional Commits: `feat(editor): ...`, `fix(pdf): ...`, `test(coords): ...`.
- One logical change per commit. Keep generated `dist/`, `bin/` and test output
  out of git.
- Branch names: `feat/<scope>-<short>`, `fix/<scope>-<short>`, `docs/<topic>`.
- A human approves public API/schema changes and dependency additions.
