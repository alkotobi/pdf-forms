// Right-hand inspector for the selected field or page.

import { useRef, useState } from "react";
import { useEditorStore } from "../editor/store";
import type { Field, PageMeta } from "../editor/types";
import { isNativeView, pickImageFile } from "../platform/bridge";
import { TRANSPARENT_BACKGROUND } from "../pdf/colors";
import { FontControls } from "./FontControls";

const MAX_PAGE_IMAGE_BYTES = 20 * 1024 * 1024;

function imageMimeType(file: File): string {
  if (file.type === "image/png" || file.type === "image/jpeg") return file.type;
  const name = file.name.toLowerCase();
  if (name.endsWith(".png")) return "image/png";
  if (name.endsWith(".jpg") || name.endsWith(".jpeg")) return "image/jpeg";
  return "";
}

function isSupportedImage(mimeType: string): boolean {
  return mimeType === "image/png" || mimeType === "image/jpeg";
}

function FieldControls({ field, source }: { field: Field; source: boolean }) {
  const updateField = useEditorStore((state) => state.updateField);
  const renameField = useEditorStore((state) => state.renameField);
  const fields = useEditorStore((state) => state.fields);
  const isBarcode = field.type === "barcode";
  const transparentBackground = field.backgroundColor === TRANSPARENT_BACKGROUND;
  const sourceCandidates = fields.filter(
    (candidate) => candidate.origin === "editor" && (candidate.type === "text" || candidate.type === "multiline"),
  );
  const linkedMissing = Boolean(
    isBarcode && field.sourceFieldId && !sourceCandidates.some((candidate) => candidate.id === field.sourceFieldId),
  );

  return (
    <>
      <label className="field">
        <span>Name</span>
        <input
          key={field.id}
          type="text"
          defaultValue={field.name}
          data-testid={source ? "source-field-name" : "field-name"}
          onBlur={(event) => renameField(field.id, event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Enter") event.currentTarget.blur();
          }}
        />
      </label>

      {isBarcode ? (
        <>
          <label className="field">
            <span>Format</span>
            <select
              value={field.barcodeFormat ?? "qr"}
              data-testid="barcode-format"
              onChange={(event) =>
                updateField(field.id, {
                  barcodeFormat: event.target.value === "code128" ? "code128" : "qr",
                })
              }
            >
              <option value="qr">2D (QR)</option>
              <option value="code128">1D (Code 128)</option>
            </select>
          </label>
          <label className="field">
            <span>Source field</span>
            <select
              value={field.sourceFieldId ?? ""}
              data-testid="barcode-source-field"
              onChange={(event) =>
                updateField(field.id, { sourceFieldId: event.target.value || undefined })
              }
            >
              <option value="">No source field</option>
              {sourceCandidates.map((candidate) => (
                <option key={candidate.id} value={candidate.id}>
                  {candidate.name} (page {candidate.page + 1})
                </option>
              ))}
            </select>
            {linkedMissing ? <span className="field-hint">Linked source field is missing.</span> : null}
          </label>
        </>
      ) : (
        <label className="field">
          <span>Type</span>
          <select
            value={field.type}
            data-testid="field-type"
            onChange={(event) =>
              updateField(field.id, {
                type: event.target.value === "multiline" ? "multiline" : "text",
              })
            }
          >
            <option value="text">Single line text</option>
            <option value="multiline">Multi-line text</option>
          </select>
        </label>
      )}

      {!isBarcode ? <FontControls field={field} source={source} /> : null}

      <fieldset className="field-group">
        <legend>Border</legend>

        <label className="field">
          <span>Width (pt)</span>
          <input
            type="number"
            min={0}
            max={8}
            step={0.5}
            value={field.borderWidth}
            data-testid="field-border-width"
            onChange={(event) => {
              const borderWidth = Number(event.target.value);
              if (Number.isFinite(borderWidth)) {
                updateField(field.id, { borderWidth: Math.min(8, Math.max(0, borderWidth)) });
              }
            }}
          />
          <span className="field-hint">0 = no border</span>
        </label>

        <label className="field">
          <span>Color</span>
          <input
            type="color"
            value={field.borderColor}
            data-testid="field-border-color"
            onChange={(event) => updateField(field.id, { borderColor: event.target.value })}
          />
        </label>
      </fieldset>

      <fieldset className="field-group">
        <legend>Colors</legend>

        <label className="field">
          <span>Background</span>
          <input
            type="color"
            value={transparentBackground ? "#ffffff" : field.backgroundColor}
            disabled={transparentBackground}
            data-testid="field-background-color"
            onChange={(event) => updateField(field.id, { backgroundColor: event.target.value })}
          />
        </label>

        {!isBarcode ? (
          <label className="checkbox">
            <input
              type="checkbox"
              checked={transparentBackground}
              data-testid="field-background-transparent"
              onChange={(event) =>
                updateField(field.id, {
                  backgroundColor: event.target.checked
                    ? TRANSPARENT_BACKGROUND
                    : "#ffffff",
                })
              }
            />
            <span>Transparent background</span>
          </label>
        ) : null}

        {!isBarcode ? (
          <label className="field">
            <span>Text</span>
            <input
              type="color"
              value={field.textColor}
              data-testid="field-text-color"
              onChange={(event) => updateField(field.id, { textColor: event.target.value })}
            />
          </label>
        ) : null}
      </fieldset>

      <label className="checkbox">
        <input
          type="checkbox"
          checked={field.required}
          data-testid="field-required"
          onChange={(event) => updateField(field.id, { required: event.target.checked })}
        />
        <span>Required</span>
      </label>

      <label className="checkbox">
        <input
          type="checkbox"
          checked={field.readOnly}
          data-testid="field-read-only"
          onChange={(event) => updateField(field.id, { readOnly: event.target.checked })}
        />
        <span>Read only</span>
      </label>
    </>
  );
}

function FieldInspector({ field }: { field: Field }) {
  const removeField = useEditorStore((state) => state.removeField);
  const source = field.origin === "source";

  return (
    <aside className="inspector" data-testid="inspector">
      <h2>{source ? "Existing field" : "Field"}</h2>
      {source && (
        <p className="muted" data-testid="source-field-note">
          Changes update this field on export. Position and size stay unchanged; deletion is not
          available.
        </p>
      )}

      <FieldControls field={field} source={source} />

      <dl className="metrics">
        <div>
          <dt>Page</dt>
          <dd>{field.page + 1}</dd>
        </div>
        <div>
          <dt>Size</dt>
          <dd>
            {(field.rect.w * 100).toFixed(1)}% × {(field.rect.h * 100).toFixed(1)}%
          </dd>
        </div>
        {source && (
          <div>
            <dt>Value</dt>
            <dd data-testid="source-field-value">{field.defaultValue || "—"}</dd>
          </div>
        )}
      </dl>

      {!source && (
        <button
          type="button"
          className="button danger"
          onClick={() => removeField(field.id)}
          data-testid="delete-field"
        >
          Delete field
        </button>
      )}
    </aside>
  );
}

function PageInspector({ page }: { page: PageMeta }) {
  const style = useEditorStore((state) => state.pageStyles[page.index]);
  const setPageBackgroundColor = useEditorStore((state) => state.setPageBackgroundColor);
  const setPageBackgroundImage = useEditorStore((state) => state.setPageBackgroundImage);
  const resetPageBackground = useEditorStore((state) => state.resetPageBackground);
  const inputRef = useRef<HTMLInputElement>(null);
  const [error, setError] = useState<string | null>(null);
  const image = style?.backgroundImage;

  async function handleImage(file: File | undefined): Promise<void> {
    if (!file) return;
    const mimeType = imageMimeType(file);
    if (!mimeType) {
      setError("Choose a PNG or JPEG image.");
      return;
    }
    if (file.size > MAX_PAGE_IMAGE_BYTES) {
      setError("Choose an image smaller than 20 MB.");
      return;
    }
    try {
      const bytes = new Uint8Array(await file.arrayBuffer());
      setPageBackgroundImage(page.index, { name: file.name, mimeType, bytes });
      setError(null);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
    }
  }

  async function handleChoose(): Promise<void> {
    if (!isNativeView()) {
      inputRef.current?.click();
      return;
    }
    try {
      const picked = await pickImageFile();
      if (!picked) return;
      if (!isSupportedImage(picked.mimeType)) {
        setError("Choose a PNG or JPEG image.");
        return;
      }
      if (picked.bytes.byteLength > MAX_PAGE_IMAGE_BYTES) {
        setError("Choose an image smaller than 20 MB.");
        return;
      }
      setPageBackgroundImage(page.index, picked);
      setError(null);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
    }
  }

  return (
    <aside className="inspector" data-testid="page-inspector">
      <h2>Page {page.index + 1}</h2>
      <p className="muted">
        Background is drawn behind existing page content when you export the PDF.
      </p>

      <label className="field">
        <span>Background color</span>
        <input
          type="color"
          value={style?.backgroundColor ?? "#ffffff"}
          data-testid="page-background-color"
          onChange={(event) => setPageBackgroundColor(page.index, event.target.value)}
        />
      </label>

      <fieldset className="field-group">
        <legend>Background image</legend>
        <p className="muted small">PNG or JPEG. The image is stretched to fill the page.</p>
        <button
          type="button"
          className="button"
          onClick={() => {
            void handleChoose();
          }}
          data-testid="choose-page-image"
        >
          Choose image
        </button>
        <input
          ref={inputRef}
          type="file"
          accept="image/png,image/jpeg"
          hidden
          data-testid="page-image-input"
          onChange={(event) => {
            const file = event.target.files?.[0];
            event.target.value = "";
            void handleImage(file);
          }}
        />
        {image ? (
          <div className="page-image-row">
            <span className="page-image-name" title={image.name}>
              {image.name}
            </span>
            <button
              type="button"
              className="button danger"
              onClick={() => setPageBackgroundImage(page.index, null)}
              data-testid="remove-page-image"
            >
              Remove
            </button>
          </div>
        ) : null}
        {error ? (
          <p className="field-error" role="alert">
            {error}
          </p>
        ) : null}
      </fieldset>

      <button
        type="button"
        className="button"
        onClick={() => resetPageBackground(page.index)}
        data-testid="reset-page-background"
      >
        Reset background
      </button>

      <dl className="metrics">
        <div>
          <dt>Size</dt>
          <dd>
            {Math.round(page.width)} × {Math.round(page.height)} pt
          </dd>
        </div>
        <div>
          <dt>Rotation</dt>
          <dd>{page.rotation}°</dd>
        </div>
      </dl>
    </aside>
  );
}

export function PropertyPanel() {
  const fields = useEditorStore((state) => state.fields);
  const pages = useEditorStore((state) => state.pages);
  const selectedId = useEditorStore((state) => state.selectedId);
  const selectedPage = useEditorStore((state) => state.selectedPage);
  const mode = useEditorStore((state) => state.mode);

  if (mode === "preview") {
    return (
      <aside className="inspector" data-testid="inspector">
        <h2>Preview</h2>
        <p className="muted">Fill text fields on the page to test values. Linked barcodes (QR or Code 128) update live.</p>
        <p className="muted small">Use Save PDF to export a flattened copy, or Print.</p>
      </aside>
    );
  }

  const field = fields.find((candidate) => candidate.id === selectedId);
  if (field) {
    return <FieldInspector key={field.id} field={field} />;
  }

  const page = selectedPage !== null ? pages[selectedPage] : undefined;
  if (page) {
    return <PageInspector key={page.index} page={page} />;
  }

  return (
    <aside className="inspector">
      <h2>Inspector</h2>
      <p className="muted">
        Select the <strong>Text</strong> or <strong>Barcode</strong> tool, then drag on a page to place a field. Press Esc to
        return to the select tool.
      </p>
      <ul className="hint-list">
        <li>Click a page background to edit its color or image.</li>
        <li>Drag a field to move it.</li>
        <li>Drag a handle to resize it.</li>
        <li>Delete removes the selected field.</li>
        <li>Existing source fields can be selected and their properties edited.</li>
        <li>Use Preview mode to fill values and test barcodes (QR / Code 128).</li>
      </ul>
    </aside>
  );
}
