// Top toolbar: open, tool selection, zoom, and export.

import { useEditorStore } from "../editor/store";

interface ToolbarProps {
  busy: boolean;
  onNew: () => void;
  onOpen: () => void;
  onFit: () => void;
  onExport: () => void;
}

export function Toolbar({ busy, onNew, onOpen, onFit, onExport }: ToolbarProps) {
  const source = useEditorStore((state) => state.source);
  const pages = useEditorStore((state) => state.pages);
  const fields = useEditorStore((state) => state.fields);
  const tool = useEditorStore((state) => state.tool);
  const zoom = useEditorStore((state) => state.zoom);
  const selectedId = useEditorStore((state) => state.selectedId);
  const clipboard = useEditorStore((state) => state.clipboard);
  const canUndo = useEditorStore((state) => state.past.length > 0);
  const canRedo = useEditorStore((state) => state.future.length > 0);
  const setTool = useEditorStore((state) => state.setTool);
  const setZoom = useEditorStore((state) => state.setZoom);
  const undo = useEditorStore((state) => state.undo);
  const redo = useEditorStore((state) => state.redo);
  const copyField = useEditorStore((state) => state.copyField);
  const pasteField = useEditorStore((state) => state.pasteField);

  const selected = fields.find((field) => field.id === selectedId);
  const canCopy = selected?.origin === "editor";
  const canExport = source !== null && !busy;

  return (
    <header className="toolbar">
      <div className="brand">
        <span className="brand-mark">PDF</span>
        <span className="brand-name">Forms</span>
      </div>

      <button
        type="button"
        className="button"
        onClick={onNew}
        disabled={busy}
        data-testid="new-pdf"
      >
        New PDF
      </button>

      <button
        type="button"
        className="button"
        onClick={onOpen}
        disabled={busy}
        data-testid="open-pdf"
      >
        Open PDF
      </button>

      <div className="tool-group" role="group" aria-label="Editing tool">
        <button
          type="button"
          className={`button tool${tool === "select" ? " is-active" : ""}`}
          onClick={() => setTool("select")}
          data-testid="tool-select"
        >
          Select
        </button>
        <button
          type="button"
          className={`button tool${tool === "text" ? " is-active" : ""}`}
          onClick={() => setTool("text")}
          data-testid="tool-text"
        >
          Text
        </button>
      </div>

      <div className="tool-group" role="group" aria-label="History">
        <button
          type="button"
          className="button"
          onClick={undo}
          disabled={!source || !canUndo}
          data-testid="undo"
        >
          Undo
        </button>
        <button
          type="button"
          className="button"
          onClick={redo}
          disabled={!source || !canRedo}
          data-testid="redo"
        >
          Redo
        </button>
      </div>

      <div className="tool-group" role="group" aria-label="Clipboard">
        <button
          type="button"
          className="button"
          onClick={() => copyField()}
          disabled={!canCopy}
          data-testid="copy-field"
        >
          Copy
        </button>
        <button
          type="button"
          className="button"
          onClick={pasteField}
          disabled={!source || clipboard === null}
          data-testid="paste-field"
        >
          Paste
        </button>
      </div>

      <div className="tool-group" role="group" aria-label="Zoom">
        <button
          type="button"
          className="button icon"
          onClick={() => setZoom(zoom - 0.1)}
          disabled={!source}
          aria-label="Zoom out"
        >
          −
        </button>
        <span className="zoom-label" data-testid="zoom-label">
          {Math.round(zoom * 100)}%
        </span>
        <button
          type="button"
          className="button icon"
          onClick={() => setZoom(zoom + 0.1)}
          disabled={!source}
          aria-label="Zoom in"
        >
          +
        </button>
        <button type="button" className="button" onClick={onFit} disabled={!source}>
          Fit
        </button>
      </div>

      <div className="toolbar-spacer" />

      <span className="doc-stats">
        {pages.length > 0 ? `${pages.length} page${pages.length === 1 ? "" : "s"}` : "No document"}
        {pages.length > 0 ? ` · ${fields.length} field${fields.length === 1 ? "" : "s"}` : ""}
      </span>

      <button
        type="button"
        className="button primary"
        onClick={onExport}
        disabled={!canExport}
        data-testid="export-pdf"
      >
        {busy ? "Working…" : "Export PDF"}
      </button>
    </header>
  );
}
