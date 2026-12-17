// Font family, size, weight, and style controls for the field inspector.

import { FONT_FAMILIES, isFontFamily } from "../editor/fonts";
import { useEditorStore } from "../editor/store";
import type { Field } from "../editor/types";

export function FontControls({ field, source }: { field: Field; source: boolean }) {
  const updateField = useEditorStore((state) => state.updateField);

  return (
    <fieldset className="field-group">
      <legend>Font</legend>

      <label className="field">
        <span>Family</span>
        <select
          value={field.fontFamily}
          data-testid="field-font-family"
          onChange={(event) => {
            const family = event.target.value;
            if (isFontFamily(family)) updateField(field.id, { fontFamily: family });
          }}
        >
          {FONT_FAMILIES.map((family) => (
            <option key={family} value={family}>
              {family}
            </option>
          ))}
        </select>
      </label>

      <label className="field">
        <span>Size (pt)</span>
        <input
          type="number"
          min={source ? 0 : 4}
          max={72}
          value={field.fontSize}
          data-testid="field-font-size"
          onChange={(event) => {
            const fontSize = Number(event.target.value);
            if (Number.isFinite(fontSize)) updateField(field.id, { fontSize });
          }}
        />
        {source && <span className="field-hint">0 = auto</span>}
      </label>

      <div className="field-row">
        <label className="checkbox">
          <input
            type="checkbox"
            checked={field.bold}
            data-testid="field-font-bold"
            onChange={(event) => updateField(field.id, { bold: event.target.checked })}
          />
          <span>Bold</span>
        </label>

        <label className="checkbox">
          <input
            type="checkbox"
            checked={field.italic}
            data-testid="field-font-italic"
            onChange={(event) => updateField(field.id, { italic: event.target.checked })}
          />
          <span>Italic</span>
        </label>
      </div>
    </fieldset>
  );
}
