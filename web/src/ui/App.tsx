// Application shell: toolbar, pages, inspector, open/export wiring.

import { useCallback, useEffect, useLayoutEffect, useRef, useState, type DragEvent } from "react";
import { useEditorStore } from "../editor/store";
import { createBlankPdf } from "../pdf/blank";
import { exportPdf, outputPdfName } from "../pdf/export";
import { pickPdfFile, savePdf } from "../platform/bridge";
import { DocumentView } from "./DocumentView";
import { PropertyPanel } from "./PropertyPanel";
import { Toolbar } from "./Toolbar";

function isTextInput(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  return (
    target.tagName === "INPUT" ||
    target.tagName === "TEXTAREA" ||
    target.tagName === "SELECT" ||
    target.isContentEditable
  );
}

export function App() {
  const source = useEditorStore((state) => state.source);
  const doc = useEditorStore((state) => state.doc);
  const pages = useEditorStore((state) => state.pages);
  const fields = useEditorStore((state) => state.fields);
  const pageStyles = useEditorStore((state) => state.pageStyles);
  const loading = useEditorStore((state) => state.loading);
  const storeError = useEditorStore((state) => state.error);
  const openPdf = useEditorStore((state) => state.openPdf);
  const setZoom = useEditorStore((state) => state.setZoom);

  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const scrollRef = useRef<HTMLDivElement | null>(null);

  const handleNew = useCallback(async () => {
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      const bytes = await createBlankPdf();
      await openPdf({ name: "untitled.pdf", bytes });
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      setBusy(false);
    }
  }, [openPdf]);

  const handleOpen = useCallback(async () => {
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      const picked = await pickPdfFile();
      if (picked) await openPdf(picked);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      setBusy(false);
    }
  }, [openPdf]);

  const fitToWidth = useCallback(() => {
    const element = scrollRef.current;
    if (!element || pages.length === 0) return;
    const widest = Math.max(...pages.map((page) => page.width));
    const available = element.clientWidth - 96;
    if (widest > 0 && available > 0) {
      setZoom(available / widest);
    }
  }, [pages, setZoom]);

  useLayoutEffect(() => {
    fitToWidth();
  }, [fitToWidth]);

  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if (isTextInput(event.target)) return;
      const store = useEditorStore.getState();
      const mod = event.metaKey || event.ctrlKey;
      const key = event.key.toLowerCase();
      const selected = store.selectedId
        ? store.fields.find((field) => field.id === store.selectedId)
        : undefined;
      const selectedEditor = selected?.origin === "editor";

      if (mod && !event.altKey && key === "z") {
        event.preventDefault();
        if (event.shiftKey) store.redo();
        else store.undo();
      } else if (mod && !event.altKey && key === "y") {
        event.preventDefault();
        store.redo();
      } else if (mod && !event.altKey && key === "c" && selectedEditor) {
        event.preventDefault();
        store.copyField();
      } else if (mod && !event.altKey && key === "v" && store.clipboard) {
        event.preventDefault();
        store.pasteField();
      } else if (mod && !event.altKey && key === "d" && selectedEditor) {
        event.preventDefault();
        store.duplicateField();
      } else if (event.key === "Escape") {
        store.setTool("select");
        store.select(null);
      } else if ((event.key === "Delete" || event.key === "Backspace") && store.selectedId) {
        event.preventDefault();
        store.removeField(store.selectedId);
      } else if (key === "t" && !mod && !event.altKey) {
        store.setTool("text");
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  async function handleExport() {
    if (!source) return;
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      const bytes = await exportPdf(source.bytes, pages, fields, pageStyles);
      await savePdf(bytes, outputPdfName(source.name));
      setMessage("PDF saved.");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      setBusy(false);
    }
  }

  function onDrop(event: DragEvent<HTMLDivElement>) {
    event.preventDefault();
    const file = event.dataTransfer.files[0];
    if (!file) return;
    if (!file.name.toLowerCase().endsWith(".pdf") && file.type !== "application/pdf") {
      setError("Drop a PDF file.");
      return;
    }
    setBusy(true);
    setError(null);
    setMessage(null);
    void file
      .arrayBuffer()
      .then((buffer) => openPdf({ name: file.name, bytes: new Uint8Array(buffer) }))
      .catch((cause: unknown) => setError(cause instanceof Error ? cause.message : String(cause)))
      .finally(() => setBusy(false));
  }

  const visibleError = error ?? storeError;

  return (
    <div
      className="app"
      data-testid="app"
      onDragOver={(event) => event.preventDefault()}
      onDrop={onDrop}
    >
      <Toolbar
        busy={busy}
        onNew={() => void handleNew()}
        onOpen={() => void handleOpen()}
        onFit={fitToWidth}
        onExport={handleExport}
      />

      {visibleError ? (
        <div className="banner error" role="alert">
          <span>{visibleError}</span>
          <button type="button" className="banner-close" onClick={() => setError(null)}>
            ×
          </button>
        </div>
      ) : null}
      {message ? <div className="banner success">{message}</div> : null}

      <div className="workspace">
        {source && doc ? (
          <DocumentView scrollRef={scrollRef} />
        ) : (
          <section className="empty-state">
            <div className="empty-card">
              <h1>Design fillable PDF forms</h1>
              <p>
                Open a PDF, place text fields by dragging on the page, then export a real AcroForm
                that works in Acrobat, Preview, and browsers.
              </p>
              <div className="empty-actions">
                <button
                  type="button"
                  className="button primary large"
                  onClick={() => void handleOpen()}
                  disabled={busy || loading}
                >
                  {loading ? "Parsing PDF…" : "Open PDF"}
                </button>
                <button
                  type="button"
                  className="button large"
                  onClick={() => void handleNew()}
                  disabled={busy || loading}
                  data-testid="new-blank-pdf"
                >
                  New blank PDF
                </button>
              </div>
              <p className="muted small">or drop a PDF anywhere in this window</p>
            </div>
          </section>
        )}
        {source && doc ? <PropertyPanel /> : null}
      </div>

      {busy || loading ? (
        <div className="busy-indicator">{loading ? "Parsing PDF…" : "Working…"}</div>
      ) : null}

      <footer className="status">
        Local only · PDFs never leave this device · select tool: Esc · place text: T
      </footer>
    </div>
  );
}
