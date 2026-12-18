// Application shell: toolbar, pages, inspector, open/export wiring.

import { useCallback, useEffect, useLayoutEffect, useRef, useState, type DragEvent } from "react";
 import { useEditorStore } from "../editor/store";
 import { createBlankPdf, createBlankPdfForPages } from "../pdf/blank";
 import { exportFilledPdf, exportPdf, outputPdfName } from "../pdf/export";
 import { parseProject, projectFileName, serializeProject } from "../editor/project";
 import {
   onBatchEvent,
   pickImageFile,
   pickOpenFile,
   pickProjectFile,
   printPdf,
   savePdf,
   saveProjectFile,
   type BatchEvent,
 } from "../platform/bridge";
 import { wireToolBridge } from "../platform/toolBridge";
 import { registerAppHandlers, ok, err, type CommandResult } from "../editor/commands";
 import { BatchModal } from "./BatchModal";
 import { ChatPanel } from "./ChatPanel";
 import { DirtyPrompt } from "./DirtyPrompt";
 import { DocumentView } from "./DocumentView";
 import { PropertyPanel } from "./PropertyPanel";
 import { Toolbar } from "./Toolbar";
 import { useDirtyPrompt } from "./useDirtyPrompt";

function isTextInput(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  return (
    target.tagName === "INPUT" ||
    target.tagName === "TEXTAREA" ||
    target.tagName === "SELECT" ||
    target.isContentEditable
  );
}

/** Arrow key → unit direction for keyboard nudging. */
const NUDGE_DIRECTIONS: Record<string, { x: number; y: number }> = {
  ArrowLeft: { x: -1, y: 0 },
  ArrowRight: { x: 1, y: 0 },
  ArrowUp: { x: 0, y: -1 },
  ArrowDown: { x: 0, y: 1 },
};

/** Arrow keys move the selected field by 1pt, or 10pt with Shift. */
const NUDGE_STEP = 1;
const NUDGE_STEP_SHIFT = 10;

/** Consecutive nudges inside this window collapse into one undo step. */
const NUDGE_GESTURE_MS = 400;

export function App() {
  const source = useEditorStore((state) => state.source);
  const doc = useEditorStore((state) => state.doc);
  const pages = useEditorStore((state) => state.pages);
  const fields = useEditorStore((state) => state.fields);
  const pageStyles = useEditorStore((state) => state.pageStyles);
  const loading = useEditorStore((state) => state.loading);
  const storeError = useEditorStore((state) => state.error);
  const mode = useEditorStore((state) => state.mode);
  const dirty = useEditorStore((state) => state.dirty);
  const previewValues = useEditorStore((state) => state.previewValues);
  const openPdf = useEditorStore((state) => state.openPdf);
  const setZoom = useEditorStore((state) => state.setZoom);

   const [busy, setBusy] = useState(false);
   const [message, setMessage] = useState<string | null>(null);
   const [error, setError] = useState<string | null>(null);
   const [chatOpen, setChatOpen] = useState(false);
   const [batch, setBatch] = useState<BatchEvent | null>(null);
   const [batchOpen, setBatchOpen] = useState(false);
   const {
     open: dirtyPromptOpen,
     confirm: confirmDirty,
     decide: decideDirty,
   } = useDirtyPrompt();
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const nudgeTimer = useRef<number | null>(null);

  const handleSaveProject = useCallback(async (): Promise<boolean> => {
    const state = useEditorStore.getState();
    if (!state.source) return false;
    const project = serializeProject(
      { name: state.source.name, size: state.source.bytes.byteLength },
      state.fields,
      state.pageStyles,
      state.pages,
    );
    const name = projectFileName(state.source.name);
    const saved = await saveProjectFile(JSON.stringify(project, null, 2), name);
    if (saved) {
      useEditorStore.getState().markSaved();
      setMessage(`Project saved as ${name}.`);
    }
    return saved;
  }, []);

  const ensureCanDiscard = useCallback(async (): Promise<boolean> => {
    if (!useEditorStore.getState().dirty) return true;
    const decision = await confirmDirty();
    if (decision === "cancel") return false;
    if (decision === "discard") return true;
    return handleSaveProject();
  }, [confirmDirty, handleSaveProject]);

  const handleNew = useCallback(async () => {
    if (!(await ensureCanDiscard())) return;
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
  }, [ensureCanDiscard, openPdf]);

  const openProjectText = useCallback(
    async (text: string) => {
      const project = parseProject(text);
      const state = useEditorStore.getState();
      const sourceMatches =
        state.source &&
        state.source.name === project.source.name &&
        state.source.bytes.byteLength === project.source.size;

      if (sourceMatches && state.source) {
        if (!state.doc) {
          await openPdf({ name: state.source.name, bytes: state.source.bytes });
        }
        useEditorStore.getState().applyProjectState(project.fields, project.pageStyles);
        setMessage(`Project loaded: ${project.source.name}`);
        return;
      }

      const bytes = await createBlankPdfForPages(project.pages);
      await useEditorStore.getState().openProjectDocument(
        { name: project.source.name, bytes },
        project.fields,
        project.pageStyles,
      );
      setMessage(`Project loaded: ${project.source.name}`);
    },
    [openPdf],
  );

  const handleOpen = useCallback(async () => {
    if (!(await ensureCanDiscard())) return;
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      const picked = await pickOpenFile();
      if (!picked) return;
      if (picked.kind === "project") {
        await openProjectText(picked.text);
      } else {
        await openPdf(picked.source);
      }
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      setBusy(false);
    }
  }, [ensureCanDiscard, openPdf, openProjectText]);

  const handleOpenProject = useCallback(async () => {
    if (!(await ensureCanDiscard())) return;
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      const picked = await pickProjectFile();
      if (!picked) return;
      await openProjectText(picked.text);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      setBusy(false);
    }
  }, [ensureCanDiscard, openProjectText]);

  const fitToWidth = useCallback(() => {
    const element = scrollRef.current;
    if (!element || pages.length === 0) return;
    const widest = Math.max(...pages.map((page) => page.width));
    const available = element.clientWidth - 96;
    if (widest > 0 && available > 0) {
      setZoom(available / widest);
    }
  }, [pages, setZoom]);

  const handleExportFilledBytes = useCallback(async (name?: string): Promise<CommandResult<{ name: string; bytesBase64: string }>> => {
    const s = useEditorStore.getState();
    if (!s.source) return err("No PDF open");
    try {
      const bytes = await exportFilledPdf(s.source.bytes, s.pages, s.fields, s.pageStyles, s.previewValues);
      const outName = name || `${s.source.name.replace(/\.pdf$/i, "") || "document"}-filled.pdf`;
      let binary = "";
      const chunk = 0x8000;
      for (let i = 0; i < bytes.length; i += chunk) binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
      return ok({ name: outName, bytesBase64: btoa(binary) });
    } catch (cause) {
      return err(cause instanceof Error ? cause.message : String(cause));
    }
  }, []);

   useEffect(() => {
     wireToolBridge();
   }, []);
 
   useEffect(() => {
     return onBatchEvent((ev) => {
       setBatch(ev);
       if (ev.kind === "done") {
         setMessage(`Batch done: ${ev.okCount}/${ev.total} PDFs saved.`);
       }
     });
   }, []);

  useEffect(() => {
    registerAppHandlers({
      openPdf: async () => { await handleOpen(); return ok({ opened: true }); },
      openProject: async () => { await handleOpenProject(); return ok({ opened: true }); },
      saveProject: async () => { const saved = await handleSaveProject(); return ok({ saved }); },
      exportPdf: async () => { await handleExport(); return ok({ exported: true }); },
      exportFilledPdf: async (name?: string) => { await handleSaveFilled(name); return ok({ exported: true }); },
      exportFilledPdfBytes: handleExportFilledBytes,
      print: async () => { await handlePrint(); return ok({ printed: true }); },
      newBlank: async () => { await handleNew(); return ok({ created: true }); },
      fitWidth: async () => { fitToWidth(); return ok({ zoom: useEditorStore.getState().zoom }); },
      pickBackgroundImage: async () => pickImageFile(),
    });
  });

  useLayoutEffect(() => {
    fitToWidth();
  }, [fitToWidth]);

  useEffect(() => {
    function onBeforeUnload(event: BeforeUnloadEvent) {
      if (!useEditorStore.getState().dirty) return;
      event.preventDefault();
      event.returnValue = "";
    }
    window.addEventListener("beforeunload", onBeforeUnload);
    return () => window.removeEventListener("beforeunload", onBeforeUnload);
  }, []);

  useEffect(() => {
    function endNudgeGestureSoon() {
      if (nudgeTimer.current !== null) window.clearTimeout(nudgeTimer.current);
      nudgeTimer.current = window.setTimeout(() => {
        nudgeTimer.current = null;
        useEditorStore.getState().endHistoryGesture();
      }, NUDGE_GESTURE_MS);
    }

    function onKeyDown(event: KeyboardEvent) {
      if (isTextInput(event.target)) return;
      const store = useEditorStore.getState();
      const mod = event.metaKey || event.ctrlKey;
      const key = event.key.toLowerCase();
      const selected = store.selectedId
        ? store.fields.find((field) => field.id === store.selectedId)
        : undefined;
      const selectedEditor = selected?.origin === "editor";
      const design = store.mode === "design";

      if (mod && !event.altKey && key === "z") {
        if (!design) return;
        event.preventDefault();
        if (event.shiftKey) store.redo();
        else store.undo();
      } else if (mod && !event.altKey && key === "y") {
        if (!design) return;
        event.preventDefault();
        store.redo();
      } else if (mod && !event.altKey && key === "c" && selectedEditor && design) {
        event.preventDefault();
        store.copyField();
      } else if (mod && !event.altKey && key === "v" && store.clipboard && design) {
        event.preventDefault();
        store.pasteField();
      } else if (mod && !event.altKey && key === "d" && selectedEditor && design) {
        event.preventDefault();
        store.duplicateField();
      } else if (event.key === "Escape") {
        store.setTool("select");
        store.select(null);
      } else if ((event.key === "Delete" || event.key === "Backspace") && store.selectedId && design) {
        event.preventDefault();
        store.removeField(store.selectedId);
      } else if (key === "t" && !mod && !event.altKey && design) {
        store.setTool("text");
      } else if (key === "b" && !mod && !event.altKey && design) {
        store.setTool("barcode");
      } else if (design && selected && selectedEditor && !mod && !event.altKey && NUDGE_DIRECTIONS[event.key]) {
        const page = store.pages.find((meta) => meta.index === selected.page);
        if (!page) return;
        const direction = NUDGE_DIRECTIONS[event.key];
        if (!direction) return;
        event.preventDefault();
        const step = event.shiftKey ? NUDGE_STEP_SHIFT : NUDGE_STEP;
        store.beginHistoryGesture();
        store.nudgeField(
          selected.id,
          (direction.x * step) / page.width,
          (direction.y * step) / page.height,
        );
        endNudgeGestureSoon();
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      if (nudgeTimer.current !== null) {
        window.clearTimeout(nudgeTimer.current);
        nudgeTimer.current = null;
      }
      useEditorStore.getState().endHistoryGesture();
    };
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

  async function handleSaveFilled(nameArg?: string) {
    const s = useEditorStore.getState();
    if (!s.source) return;
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      const bytes = await exportFilledPdf(s.source.bytes, s.pages, s.fields, s.pageStyles, s.previewValues);
      const name = nameArg || `${s.source.name.replace(/\.pdf$/i, "") || "document"}-filled.pdf`;
      await savePdf(bytes, name);
      setMessage("Filled PDF saved.");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      setBusy(false);
    }
  }

  async function handlePrint() {
    if (!source) return;
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      const bytes = await exportFilledPdf(source.bytes, pages, fields, pageStyles, previewValues);
      const name = `${source.name.replace(/\.pdf$/i, "") || "document"}-filled.pdf`;
      await printPdf(bytes, name);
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
    const lower = file.name.toLowerCase();
    setBusy(true);
    setError(null);
    setMessage(null);
    void (async () => {
      if (!(await ensureCanDiscard())) return;
      if (lower.endsWith(".pdfproj.json") || lower.endsWith(".json")) {
        const text = await file.text();
        await openProjectText(text);
        return;
      }
      if (!lower.endsWith(".pdf") && file.type !== "application/pdf") {
        throw new Error("Drop a PDF or .pdfproj.json file.");
      }
      const buffer = await file.arrayBuffer();
      await openPdf({ name: file.name, bytes: new Uint8Array(buffer) });
    })()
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
         chatOpen={chatOpen}
         onNew={() => void handleNew()}
         onOpen={() => void handleOpen()}
         onOpenProject={() => void handleOpenProject()}
         onSaveProject={() => void handleSaveProject()}
         onFit={fitToWidth}
         onExport={handleExport}
         onSaveFilled={() => void handleSaveFilled()}
         onPrint={() => void handlePrint()}
         onToggleChat={() => setChatOpen((v) => !v)}
         onOpenBatch={() => setBatchOpen(true)}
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
 
       {batch && batch.kind !== "done" ? (
         <div className="banner batch" data-testid="batch-status" role="status">
           Batch: {batch.done}/{batch.total} rows{batch.row ? ` · row ${batch.row.row} ${batch.row.ok ? "ok" : "failed"}` : ""}
         </div>
       ) : null}
 
       {dirtyPromptOpen ? (
        <DirtyPrompt
          onSave={() => decideDirty("save")}
          onDiscard={() => decideDirty("discard")}
          onCancel={() => decideDirty("cancel")}
        />
      ) : null}

      <div className="workspace">
        {source && doc ? (
          <DocumentView scrollRef={scrollRef} />
        ) : (
          <section className="empty-state">
            <div className="empty-card">
              <h1>Design fillable PDF forms</h1>
              <p>
                Open a PDF, place text and QR barcode fields by dragging on the page, then export a real AcroForm
                or a filled flattened PDF.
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
              <p className="muted small">or drop a PDF or project anywhere in this window</p>
            </div>
          </section>
        )}
        {source && doc ? <PropertyPanel /> : null}
      </div>

       <ChatPanel open={chatOpen} onClose={() => setChatOpen(false)} />
       <BatchModal open={batchOpen} onClose={() => setBatchOpen(false)} />
 
       {busy || loading ? (
        <div className="busy-indicator">{loading ? "Parsing PDF…" : "Working…"}</div>
      ) : null}

      <footer className="status">
        Local only · PDFs never leave this device · mode: {mode} · select: Esc · text: T · barcode: B{dirty ? " · unsaved changes" : ""}
      </footer>
    </div>
  );
}
