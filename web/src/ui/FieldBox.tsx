// One draggable/resizable field rectangle on a page overlay.

import { useRef, type PointerEvent as ReactPointerEvent } from "react";
import { useEditorStore } from "../editor/store";
import { moveRect, resizeRect, type ResizeHandle } from "../editor/geometry";
import type { Field, Rect } from "../editor/types";

const HANDLES: ResizeHandle[] = ["nw", "n", "ne", "e", "se", "s", "sw", "w"];

interface DragState {
  kind: "move" | "resize";
  handle?: ResizeHandle;
  startX: number;
  startY: number;
  rect: Rect;
  bounds: DOMRect;
}

interface FieldBoxProps {
  field: Field;
  selected: boolean;
}

export function FieldBox({ field, selected }: FieldBoxProps) {
  const tool = useEditorStore((state) => state.tool);
  const mode = useEditorStore((state) => state.mode);
  const select = useEditorStore((state) => state.select);
  const updateField = useEditorStore((state) => state.updateField);
  const beginHistoryGesture = useEditorStore((state) => state.beginHistoryGesture);
  const endHistoryGesture = useEditorStore((state) => state.endHistoryGesture);
  const dragRef = useRef<DragState | null>(null);

  function beginDrag(
    event: ReactPointerEvent<HTMLElement>,
    kind: "move" | "resize",
    handle?: ResizeHandle,
  ) {
    if (mode !== "design") {
      event.stopPropagation();
      select(field.id);
      return;
    }
    if (field.origin === "source") {
      event.stopPropagation();
      select(field.id);
      return;
    }
    if (tool !== "select") return;
    event.stopPropagation();
    select(field.id);

    const overlay = event.currentTarget.closest<HTMLElement>(".page-overlay");
    if (!overlay) return;

    beginHistoryGesture();
    event.currentTarget.setPointerCapture(event.pointerId);
    dragRef.current = {
      kind,
      handle,
      startX: event.clientX,
      startY: event.clientY,
      rect: field.rect,
      bounds: overlay.getBoundingClientRect(),
    };
  }

  function onPointerMove(event: ReactPointerEvent<HTMLElement>) {
    const drag = dragRef.current;
    if (!drag) return;

    const dx = (event.clientX - drag.startX) / drag.bounds.width;
    const dy = (event.clientY - drag.startY) / drag.bounds.height;
    const rect =
      drag.kind === "move"
        ? moveRect(drag.rect, dx, dy)
        : resizeRect(drag.rect, drag.handle ?? "se", dx, dy);
    updateField(field.id, { rect });
  }

  function endDrag() {
    if (!dragRef.current) return;
    dragRef.current = null;
    endHistoryGesture();
  }

  const style = {
    left: `${field.rect.x * 100}%`,
    top: `${field.rect.y * 100}%`,
    width: `${field.rect.w * 100}%`,
    height: `${field.rect.h * 100}%`,
  };

  const isSource = field.origin === "source";
  const isBarcode = field.type === "barcode";

  return (
    <div
      className={`field-box${selected ? " is-selected" : ""}${isSource ? " is-source" : ""}${isBarcode ? " is-barcode" : ""}`}
      style={style}
      data-testid={`field-${field.id}`}
      data-field-name={field.name}
      data-field-type={field.type}
      onPointerDown={(event) => beginDrag(event, "move")}
      onPointerMove={onPointerMove}
      onPointerUp={endDrag}
      onPointerCancel={endDrag}
      title={isSource ? "Existing field (read-only)" : undefined}
    >
      <span className="field-label">
        {field.name}
        {isSource ? <span className="field-origin">existing</span> : null}
        {isBarcode ? <span className="field-origin">{field.barcodeFormat === "code128" ? "128" : "QR"}</span> : null}
      </span>
      {isSource && field.defaultValue ? (
        <span className="field-value" title={field.defaultValue}>
          {field.defaultValue}
        </span>
      ) : null}
      {isBarcode ? <span className="field-value">{field.sourceFieldId ? "Linked" : "No source field"}</span> : null}
      {selected && !isSource && mode === "design"
        ? HANDLES.map((handle) => (
            <span
              key={handle}
              className={`field-handle handle-${handle}`}
              data-handle={handle}
              onPointerDown={(event) => beginDrag(event, "resize", handle)}
            />
          ))
        : null}
    </div>
  );
}
