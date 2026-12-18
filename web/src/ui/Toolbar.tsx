// Top toolbar: open, tool selection, zoom, and export.

import { executeCommand } from "../editor/commands";
import { useEditorStore } from "../editor/store";

 interface ToolbarProps {
   busy: boolean;
   chatOpen: boolean;
   onNew: () => void;
   onOpen: () => void;
   onOpenProject: () => void;
   onSaveProject: () => void;
   onFit: () => void;
   onExport: () => void;
   onSaveFilled: () => void;
   onPrint: () => void;
   onToggleChat: () => void;
   onOpenBatch: () => void;
 }
 
 export function Toolbar({
   busy,
   chatOpen,
   onNew,
   onOpen,
   onOpenProject,
   onSaveProject,
   onFit,
   onExport,
   onSaveFilled,
   onPrint,
   onToggleChat,
   onOpenBatch,
 }: ToolbarProps) {
  const source = useEditorStore((state) => state.source);
  const pages = useEditorStore((state) => state.pages);
  const fields = useEditorStore((state) => state.fields);
  const tool = useEditorStore((state) => state.tool);
  const zoom = useEditorStore((state) => state.zoom);
  const selectedId = useEditorStore((state) => state.selectedId);
  const clipboard = useEditorStore((state) => state.clipboard);
  const canUndo = useEditorStore((state) => state.past.length > 0);
  const canRedo = useEditorStore((state) => state.future.length > 0);
  const mode = useEditorStore((state) => state.mode);
  const dirty = useEditorStore((state) => state.dirty);
  const run = (name: string, args?: unknown) => { void executeCommand(name, args); };

  const selected = fields.find((field) => field.id === selectedId);
  const canCopy = mode === "design" && selected?.origin === "editor";
  const hasDoc = source !== null;
  const canExport = hasDoc && !busy;
  const design = mode === "design";

  return (
    <header className="toolbar">
      <div className="brand">
        <span className="brand-mark">PDF</span>
        <span className="brand-name">Forms</span>
      </div>

      <button type="button" className="button" onClick={onNew} disabled={busy} data-testid="new-pdf">
        New PDF
      </button>

      <button type="button" className="button" onClick={onOpen} disabled={busy} data-testid="open-pdf">
        Open PDF
      </button>

      <button
        type="button"
        className="button"
        onClick={onOpenProject}
        disabled={busy}
        data-testid="open-project"
      >
        Open Project
      </button>

      <button
        type="button"
        className="button"
        onClick={onSaveProject}
        disabled={busy || !hasDoc}
        data-testid="save-project"
      >
        {dirty ? "Save Project*" : "Save Project"}
      </button>

      {hasDoc ? (
        <div className="tool-group" role="group" aria-label="Mode">
          <button
            type="button"
            className={`button tool${mode === "design" ? " is-active" : ""}`}
            onClick={() => run("mode_set", { mode: "design" })}
            data-testid="mode-design"
          >
            Design
          </button>
          <button
            type="button"
            className={`button tool${mode === "preview" ? " is-active" : ""}`}
            onClick={() => run("mode_set", { mode: "preview" })}
            data-testid="mode-preview"
          >
            Preview
          </button>
        </div>
      ) : null}

      <div className="tool-group" role="group" aria-label="Editing tool">
        <button
          type="button"
          className={`button tool${tool === "select" ? " is-active" : ""}`}
          onClick={() => run("tool_set", { tool: "select" })}
          disabled={!design}
          data-testid="tool-select"
        >
          Select
        </button>
        <button
          type="button"
          className={`button tool${tool === "text" ? " is-active" : ""}`}
          onClick={() => run("tool_set", { tool: "text" })}
          disabled={!design}
          data-testid="tool-text"
        >
          Text
        </button>
        <button
          type="button"
          className={`button tool${tool === "barcode" ? " is-active" : ""}`}
          onClick={() => run("tool_set", { tool: "barcode" })}
          disabled={!design}
          data-testid="tool-barcode"
        >
          Barcode
        </button>
      </div>

      <div className="tool-group" role="group" aria-label="History">
        <button type="button" className="button" onClick={() => run("undo")} disabled={!hasDoc || !canUndo || !design} data-testid="undo">
          Undo
        </button>
        <button type="button" className="button" onClick={() => run("redo")} disabled={!hasDoc || !canRedo || !design} data-testid="redo">
          Redo
        </button>
      </div>

      <div className="tool-group" role="group" aria-label="Clipboard">
        <button type="button" className="button" onClick={() => run("field_copy")} disabled={!canCopy} data-testid="copy-field">
          Copy
        </button>
        <button type="button" className="button" onClick={() => run("field_paste")} disabled={!hasDoc || clipboard === null || !design} data-testid="paste-field">
          Paste
        </button>
      </div>

      <div className="tool-group" role="group" aria-label="Zoom">
        <button type="button" className="button icon" onClick={() => run("zoom_set", { zoom: zoom - 0.1 })} disabled={!hasDoc} aria-label="Zoom out">
          −
        </button>
        <span className="zoom-label" data-testid="zoom-label">{Math.round(zoom * 100)}%</span>
        <button type="button" className="button icon" onClick={() => run("zoom_set", { zoom: zoom + 0.1 })} disabled={!hasDoc} aria-label="Zoom in">
          +
        </button>
        <button type="button" className="button" onClick={onFit} disabled={!hasDoc}>
          Fit
        </button>
      </div>

      <div className="toolbar-spacer" />

      <span className="doc-stats">
        {pages.length > 0 ? `${pages.length} page${pages.length === 1 ? "" : "s"}` : "No document"}
        {pages.length > 0 ? ` · ${fields.length} field${fields.length === 1 ? "" : "s"}` : ""}
        {hasDoc ? ` · ${mode}` : ""}
      </span>

       <button type="button" className="button" onClick={onOpenBatch} disabled={!hasDoc || busy} data-testid="open-batch">
         Batch Fill
       </button>
 
       <button
         type="button"
         className={`button${chatOpen ? " is-active" : ""}`}
         onClick={onToggleChat}
         data-testid="toggle-chat"
         aria-pressed={chatOpen}
       >
         AI Chat
       </button>

      {mode === "preview" ? (
        <>
          <button type="button" className="button" onClick={onPrint} disabled={!canExport} data-testid="print-pdf">
            Print
          </button>
          <button type="button" className="button primary" onClick={onSaveFilled} disabled={!canExport} data-testid="save-filled-pdf">
            {busy ? "Working…" : "Save PDF"}
          </button>
        </>
      ) : (
        <button type="button" className="button primary" onClick={onExport} disabled={!canExport} data-testid="export-pdf">
          {busy ? "Working…" : "Export PDF"}
        </button>
      )}
    </header>
  );
}
