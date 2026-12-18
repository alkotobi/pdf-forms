# Architecture

## Runtime picture

```
┌──────────────────────────── native window (nativeView) ───────────────────────────┐
│  http://127.0.0.1:<random>/                                                       │
│  ┌─────────────────────────── React UI (web/src) ───────────────────────────────┐  │
│  │ Toolbar ─ DocumentView ─ PageView (canvas + overlay) ─ Inspector            │  │
│  │                    │                                                        │  │
│  │             editor/store.ts (zustand)                                       │  │
│  │              │             │                                                │  │
│  │      pdf/document.ts   pdf/export.ts                                        │  │
│  │        (pdf.js)         (pdf-lib)                                           │  │
│  │              │             │                                                │  │
│  │      platform/bridge.ts (native dialogs/fs, browser fallback)               │  │
│  └─────────────────────────────────────────────────────────────────────────────┘  │
└────────────────────────────────────────────────────────────────────────────────────┘
                                     ▲
                    Go shell embeds web/dist and serves it
```

- `cmd/pdf-forms` creates the nativeView app/window, starts an
  `http.Server` on `127.0.0.1:0`, and loads that URL.
- `cmd/pdf-forms/native_files.go` handles `pdfForms.request` messages from the
  UI: it shows native open/save panels on the main thread, reads/writes the
  chosen file, and replies with `pdfForms.result`.
- `internal/webassets` embeds `dist` at compile time, applies CSP/security
  headers, serves hashed assets with immutable caching, and falls back to
  `index.html` for extensionless routes.
- `make web` copies `web/dist` into `internal/webassets/dist` before the Go
  build. The binary refuses to start with a clear error if the UI is missing.

## Frontend layers

- `editor/types.ts` — shared types (`Field`, `PageMeta`, `PageStyle`,
  `PageBackgroundImage`, `Rect`, `Box`).
- `editor/geometry.ts` — pure normalized-rect helpers (create, move, resize,
  clamp).
- `editor/naming.ts` — unique AcroForm names.
- `editor/history.ts` — pure undo/redo snapshot stack for fields, page styles,
  and selection. Document changes are compared by reference; selection-only
  changes never create a step.
- `editor/store.ts` — single zustand store: source bytes, page metadata, fields,
  selected page, per-page background styles, tool, selection, zoom, clipboard,
  undo/redo stacks, and actions. PDF proxies live here, never in components.
  Continuous drag/resize uses `beginHistoryGesture` / `endHistoryGesture` so a
  whole gesture becomes one undo step.
- `pdf/blank.ts` — creates a new blank US Letter PDF with pdf-lib.
- `pdf/colors.ts` — shared `#rrggbb` to RGB conversion for fields and pages.
- `pdf/fonts.ts` — maps the editor's font family/bold/italic choice to a
  standard PDF font (`StandardFonts`), and parses the same properties from an
  existing default appearance. Shared by the importer and exporter.
- `pdf/coords.ts` — the only normalized ↔ PDF-point transform. Handles CropBox
  offsets and 0/90/180/270 rotation. `pageImagePlacement` covers a full-page
  background image under page rotation.
- `pdf/document.ts` — pdf.js loading and page metadata extraction. Sets
  `enableXfa: false`; no PDF JavaScript is evaluated.
- `pdf/sourceFields.ts` — pdf-lib import of existing text/multiline widgets;
  resolves their page through `/P`, page-annotation identity, or
  field-name/rectangle matching, then converts rectangles with
  `pdfRectToNormalized`. Imported fields stay editable for supported properties
  and are applied in place at export.
- `pdf/pageBackground.ts` — embeds PNG/JPEG backgrounds, paints the background
  color rectangle and image, and moves the new content stream to the front so
  existing page content stays on top.
- `pdf/export.ts` — pdf-lib AcroForm writer. Re-checks page geometry, rejects
  unsupported field types, applies page backgrounds before widgets, and
  compensates for pdf-lib's border expansion.
- `platform/bridge.ts` — sends `pdfForms.request` over the nativeView message
  channel when hosted by the desktop shell; falls back to file input and
  download in a plain browser. Supported ops: `openPdf`, `openImage`,
  `openProject`, `savePdf`, `saveProject`, and `printPdf`.
- `ui/*` — rendering and pointer interaction only. Overlay geometry is computed
  directly from normalized rects and displayed page size.

## Data model

```ts
interface Field {
  id: string; // stable client id
  name: string; // unique AcroForm name
  type: FieldType; // text | multiline | checkbox | radio | dropdown | list
  origin: "editor" | "source"; // source fields are preserved and edited in place on export
  page: number; // 0-based page index
  rect: Rect; // normalized to displayed page, top-left origin
  required: boolean;
  readOnly: boolean;
  fontSize: number;
  fontFamily: "Helvetica" | "Times" | "Courier";
  bold: boolean;
  italic: boolean;
  borderWidth: number; // PDF points; 0 = no border (default)
  borderColor: string; // #rrggbb
  backgroundColor: string; // #rrggbb, or "transparent" for no fill
  textColor: string; // #rrggbb
  defaultValue?: string;
  sourceName?: string; // original AcroForm name
  sourceFieldIndex?: number; // AcroForm field index for in-place export edits
  sourceDirty?: boolean; // apply edited properties on export
  options?: string[];
}
```

`PageMeta` stores displayed width/height (after rotation), the unrotated
CropBox, and the rotation. It is the contract used by both the overlay and the
exporter.

```ts
interface PageStyle {
  backgroundColor: string; // #rrggbb, default white
  backgroundImage?: { name: string; mimeType: string; bytes: Uint8Array };
}
```

`pageStyles` is keyed by 0-based page index and only holds edited pages; a
missing entry means a default white background. Images are local PNG/JPEG bytes,
limited to 20 MB, and stretched to the CropBox. The page inspector shows the
selected page's size and rotation.

## Editing history

`editor/history.ts` stores immutable `EditorSnapshot`s (`fields`, `pageStyles`,
`selectedId`, `selectedPage`). Document actions capture the state before a
change and record it only when `fields` or `pageStyles` actually changed;
selection alone is ignored. Undo moves the current snapshot onto the redo stack
and restores the previous one, so the selection follows the edit being undone.
The stack is capped at 100 entries and cleared when a PDF opens or closes.

Drag and resize are continuous: `FieldBox` calls `beginHistoryGesture` on
pointer down and `endHistoryGesture` on pointer up/cancel. Intermediate
`updateField` calls do not record history while a gesture is active, so one
drag is one undo step. Copy keeps an editor field in `clipboard`; paste and
duplicate create a new editor field with a fresh id, a unique name, and a small
offset. Source fields cannot be copied, moved, or deleted.

Keyboard nudging uses the same mechanism: the arrow keys move the selected
editor field by 1pt (10pt with Shift), converted to a normalized delta with the
page's displayed width/height. `App` opens a history gesture on the first nudge
and closes it 400 ms after the last one, so a burst of arrow presses is one undo
step. `undo`/`redo` flush an open gesture first, so an immediate undo still sees
the nudge. `nudgeField` ignores source fields, unknown ids, and deltas that
would not move the field (for example, already pinned to a page edge).

## Existing fields

On open, pdf-lib reads existing AcroForm text/multiline widgets into
`origin: "source"` entries. The importer resolves a widget's page from `/P`
when present; otherwise it looks for the page annotation by object identity or
by field name and rectangle, because some producers keep the field and page
widget as separate objects. Rectangles are normalized to positive width/height
and converted through `pdfRectToNormalized` using the same `PageMeta`. Source
fields render on the page, can be selected, and expose an editable inspector for
name, type, required/read-only, font family/size/bold/italic, and
border/background/text colors.
Position, size, and deletion remain fixed. Edits set `sourceDirty` and
propagate to all widgets that share the same `sourceFieldIndex`; deleting a
source field is still rejected. On export, dirty source fields are located by
`sourceFieldIndex` (falling back to `sourceName`) and updated in place. When a
producer keeps the AcroForm field and page annotation as separate objects, the
same name, flags, default appearance, border/background, and appearance stream
are copied to the matching page annotation. Other widget types remain out of
scope in v1.

## Export flow

1. User picks **Export**. `bridge.savePdf` asks for a destination (native
   dialog or download).
2. `exportPdf(sourceBytes, pages, fields, pageStyles)` loads the source with
   pdf-lib.
3. `applyPageBackgrounds` draws each edited background color/PNG/JPEG before any
   widgets. New background streams are moved ahead of the source content so
   existing content and source fields remain visible.
4. For each editor field: validate unique name, resolve page, compare live page
   CropBox/rotation with `PageMeta` (`assertSameGeometry`), convert rect via
   `normalizedToPdfRect`, create an AcroForm text field, map flags, embed the
   chosen font family/style, and apply the field's border/background/text
   colors. Text fields default to no border. A `transparent` background writes
   no `/BG` entry, so the widget renders with no fill and the page content
   shows through; source fields imported without `/BG` keep that state on
   re-export instead of inventing white.
   Entries with `origin: "source"` are never recreated.
5. Dirty source fields are located by `sourceFieldIndex`, then updated in place:
   rename, type/multiline, required/read-only, font family/size/bold/italic,
   border, colors, and default appearance. Their existing rectangle and value
   are preserved, and
   `updateAppearances(font)` regenerates the widget appearance. Matching page
   annotations receive the same metadata when they are separate objects.
6. Each new field calls `updateAppearances(font)`. Untouched source fields are
   left exactly as they were. `doc.save` returns the bytes.
7. Source pages and any pre-existing fields are preserved. There is no flatten
   action in v1; flattening would have to preserve source widgets explicitly.

## Security boundaries

- The UI is local-only: no analytics, no remote requests, no `eval`.
- CSP is sent by the Go server and declared in `index.html`.
- PDF bytes are parsed by pdf.js/pdf-lib in the renderer; no PDF-provided
  JavaScript runs. XFA stays disabled.
- Paths are never handled by the UI: the Go shell shows the native dialogs,
  reads/writes the chosen file, and only sends the file bytes (base64, capped at
  64 MB) back over the local bridge.

## Failure modes

- Page changed between load and export → explicit error telling the user to
  reload.
- Unknown/unsupported field type → export aborts; nothing is silently skipped.
- Missing embedded UI → the Go process exits with `run make web`.
- Port bind failure → start is aborted; no window is shown.
