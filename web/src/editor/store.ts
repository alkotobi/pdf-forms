// Editor state: loaded document, fields, selection, tool, zoom, and history.

import { create } from "zustand";
import type { PDFDocumentProxy } from "pdfjs-dist";
import { loadPdfDocument } from "../pdf/document";
import { readSourceFields } from "../pdf/sourceFields";
import {
  copyEditorField,
  defaultBarcodeField,
  defaultTextField,
  sourcePropertyPatch,
} from "./fields";
import {
  captureSnapshot,
  recordSnapshot,
  redoSnapshot,
  sameDocument,
  undoSnapshot,
  type EditorHistory,
  type EditorSnapshot,
} from "./history";
import { moveRect } from "./geometry";
import { uniqueFieldName } from "./naming";
import type {
  AppMode,
  Field,
  PageBackgroundImage,
  PageMeta,
  PageStyle,
  PdfSource,
  Rect,
  Tool,
} from "./types";

const DEFAULT_PAGE_BACKGROUND = "#ffffff";
interface EditorState {
  source: PdfSource | null;
  doc: PDFDocumentProxy | null;
  pages: PageMeta[];
  fields: Field[];
  sourceFieldNames: string[];
  selectedId: string | null;
  selectedPage: number | null;
  pageStyles: Record<number, PageStyle>;
  clipboard: Field | null;
  past: EditorSnapshot[];
  future: EditorSnapshot[];
  gestureSnapshot: EditorSnapshot | null;
  tool: Tool;
  zoom: number;
  loading: boolean;
  error: string | null;
  mode: AppMode;
  dirty: boolean;
  previewValues: Record<string, string>;

  openPdf(source: PdfSource): Promise<void>;
  openProjectDocument(source: PdfSource, fields: Field[], pageStyles: Record<number, PageStyle>): Promise<void>;
  closePdf(): void;
  addTextField(page: number, rect: Rect): void;
  addBarcodeField(page: number, rect: Rect): void;
  updateField(id: string, patch: Partial<Field>): void;
  nudgeField(id: string, dx: number, dy: number): void;
  renameField(id: string, name: string): void;
  removeField(id: string): void;
  copyField(id?: string): void;
  pasteField(): void;
  duplicateField(id?: string): void;
  select(id: string | null): void;
  selectPage(page: number | null): void;
  setPageBackgroundColor(page: number, color: string): void;
  setPageBackgroundImage(page: number, image: PageBackgroundImage | null): void;
  resetPageBackground(page: number): void;
  beginHistoryGesture(): void;
  endHistoryGesture(): void;
  undo(): void;
  redo(): void;
  setTool(tool: Tool): void;
  setMode(mode: AppMode): void;
  setZoom(zoom: number): void;
  setPreviewValue(fieldId: string, value: string): void;
  markSaved(): void;
  applyProjectState(fields: Field[], pageStyles: Record<number, PageStyle>): void;
}

function initialPreviewValues(fields: Field[]): Record<string, string> {
  const values: Record<string, string> = {};
  for (const field of fields) {
    if (field.type === "text" || field.type === "multiline") {
      values[field.id] = field.defaultValue ?? "";
    }
  }
  return values;
}

export const useEditorStore = create<EditorState>((set, get) => {
  function snapshot(): EditorSnapshot {
    return captureSnapshot(get());
  }

  /** Record the pre-mutation snapshot, except while a drag/resize is active. */
  function record(before: EditorSnapshot): void {
    if (sameDocument(before, snapshot())) return;
    set((state) => {
      if (state.gestureSnapshot) return {};
      const history = recordSnapshot({ past: state.past, future: state.future }, before);
      return { past: history.past, future: history.future, dirty: true };
    });
  }

  function restore(result: { history: EditorHistory; snapshot: EditorSnapshot }): void {
    set({
      fields: result.snapshot.fields,
      pageStyles: result.snapshot.pageStyles,
      selectedId: result.snapshot.selectedId,
      selectedPage: result.snapshot.selectedPage,
      past: result.history.past,
      future: result.history.future,
      gestureSnapshot: null,
      dirty: true,
    });
  }

  return {
    source: null,
    doc: null,
    pages: [],
    fields: [],
    sourceFieldNames: [],
    selectedId: null,
    selectedPage: null,
    pageStyles: {},
    clipboard: null,
    past: [],
    future: [],
    gestureSnapshot: null,
    tool: "select",
    zoom: 1,
    loading: false,
    error: null,
    mode: "design",
    dirty: false,
    previewValues: {},

    async openPdf(source) {
      set({ loading: true, error: null });
      try {
        const { doc, pages } = await loadPdfDocument(source.bytes);
        const imported = await readSourceFields(source.bytes, pages);
        set({
          source,
          doc,
          pages,
          fields: imported.fields,
          sourceFieldNames: imported.names,
          selectedId: null,
          selectedPage: pages.length > 0 ? 0 : null,
          pageStyles: {},
          clipboard: null,
          past: [],
          future: [],
          gestureSnapshot: null,
          tool: "select",
          loading: false,
          mode: "design",
          dirty: false,
          previewValues: initialPreviewValues(imported.fields),
        });
      } catch (error) {
        set({
          loading: false,
          error: error instanceof Error ? error.message : String(error),
        });
      }
    },

    async openProjectDocument(source, fields, pageStyles) {
      set({ loading: true, error: null });
      try {
        const { doc, pages } = await loadPdfDocument(source.bytes);
        set({
          source,
          doc,
          pages,
          fields,
          sourceFieldNames: fields.filter((field) => field.origin === "source").map((field) => field.sourceName ?? field.name),
          selectedId: null,
          selectedPage: pages.length > 0 ? 0 : null,
          pageStyles,
          clipboard: null,
          past: [],
          future: [],
          gestureSnapshot: null,
          tool: "select",
          loading: false,
          mode: "design",
          dirty: false,
          previewValues: initialPreviewValues(fields),
        });
      } catch (error) {
        set({
          loading: false,
          error: error instanceof Error ? error.message : String(error),
        });
      }
    },

    closePdf() {
      void get().doc?.loadingTask.destroy();
      set({
        source: null,
        doc: null,
        pages: [],
        fields: [],
        sourceFieldNames: [],
        selectedId: null,
        selectedPage: null,
        pageStyles: {},
        clipboard: null,
        past: [],
        future: [],
        gestureSnapshot: null,
        error: null,
        mode: "design",
        dirty: false,
        previewValues: {},
      });
    },

    addTextField(page, rect) {
      const field = defaultTextField(page, rect, get().fields, get().sourceFieldNames);
      const before = snapshot();
      set((state) => ({
        fields: [...state.fields, field],
        selectedId: field.id,
        tool: "select",
        previewValues: { ...state.previewValues, [field.id]: field.defaultValue ?? "" },
      }));
      record(before);
    },

    addBarcodeField(page, rect) {
      const field = defaultBarcodeField(page, rect, get().fields, get().sourceFieldNames);
      const before = snapshot();
      set((state) => ({
        fields: [...state.fields, field],
        selectedId: field.id,
        tool: "select",
      }));
      record(before);
    },

    updateField(id, patch) {
      const target = get().fields.find((field) => field.id === id);
      if (!target) return;
      const before = snapshot();

      if (target.origin === "source") {
        const allowed = sourcePropertyPatch(patch);
        if (Object.keys(allowed).length === 0) return;

        const sourceFieldIndex = target.sourceFieldIndex;
        set((state) => ({
          fields: state.fields.map((field) => {
            const sameSource =
              sourceFieldIndex !== undefined &&
              field.origin === "source" &&
              field.sourceFieldIndex === sourceFieldIndex;
            return field.id === id || sameSource
              ? { ...field, ...allowed, sourceDirty: true }
              : field;
          }),
        }));
        record(before);
        return;
      }

      const nextPatch = { ...patch };
      if (target.type === "barcode") {
        delete nextPatch.defaultValue;
      }
      set((state) => ({
        fields: state.fields.map((field) => (field.id === id ? { ...field, ...nextPatch } : field)),
      }));
      record(before);
    },

    nudgeField(id, dx, dy) {
      const target = get().fields.find((field) => field.id === id);
      // Source widgets cannot be moved in v1; only their properties are editable.
      if (!target || target.origin !== "editor") return;
      if (!Number.isFinite(dx) || !Number.isFinite(dy)) return;
      if (dx === 0 && dy === 0) return;
      const rect = moveRect(target.rect, dx, dy);
      if (rect.x === target.rect.x && rect.y === target.rect.y) return;
      const before = snapshot();
      set((state) => ({
        fields: state.fields.map((field) => (field.id === id ? { ...field, rect } : field)),
      }));
      record(before);
    },

    renameField(id, name) {
      const target = get().fields.find((field) => field.id === id);
      if (!target) return;
      const trimmed = name.trim();
      if (!trimmed) return;

      if (target.origin === "source") {
        const before = snapshot();
        const sourceFieldIndex = target.sourceFieldIndex;
        const sameSource = (field: Field) =>
          sourceFieldIndex !== undefined &&
          field.origin === "source" &&
          field.sourceFieldIndex === sourceFieldIndex;
        const others = get().fields.filter((field) => !(field.id === id || sameSource(field)));
        const reservedSourceNames =
          target.sourceName !== undefined
            ? get().sourceFieldNames.filter((fieldName) => fieldName !== target.sourceName)
            : get().sourceFieldNames;
        const unique = uniqueFieldName(trimmed, [
          ...others.map((field) => field.name),
          ...reservedSourceNames,
        ]);
        set((state) => ({
          fields: state.fields.map((field) =>
            field.id === id || sameSource(field)
              ? { ...field, name: unique, sourceDirty: true }
              : field,
          ),
        }));
        record(before);
        return;
      }

      const others = get().fields.filter((field) => field.id !== id);
      const unique = uniqueFieldName(trimmed, [
        ...others.map((field) => field.name),
        ...get().sourceFieldNames,
      ]);
      get().updateField(id, { name: unique });
    },

    removeField(id) {
      const target = get().fields.find((field) => field.id === id);
      if (!target || target.origin === "source") return;
      const before = snapshot();
      set((state) => {
        const fields = state.fields
          .filter((field) => field.id !== id)
          .map((field) =>
            field.type === "barcode" && field.sourceFieldId === id
              ? { ...field, sourceFieldId: undefined }
              : field,
          );
        const previewValues = { ...state.previewValues };
        delete previewValues[id];
        return {
          fields,
          selectedId: state.selectedId === id ? null : state.selectedId,
          previewValues,
        };
      });
      record(before);
    },

    copyField(id) {
      const targetId = id ?? get().selectedId;
      if (!targetId) return;
      const field = get().fields.find((candidate) => candidate.id === targetId);
      if (!field || field.origin !== "editor") return;
      set({ clipboard: { ...field, rect: { ...field.rect } } });
    },

    pasteField() {
      const clipboard = get().clipboard;
      if (!clipboard) return;
      const page = get().selectedPage ?? clipboard.page;
      const field = copyEditorField(clipboard, page, get().fields, get().sourceFieldNames);
      const before = snapshot();
      set((state) => ({
        fields: [...state.fields, field],
        selectedId: field.id,
        selectedPage: page,
        previewValues:
          field.type === "text" || field.type === "multiline"
            ? { ...state.previewValues, [field.id]: field.defaultValue ?? "" }
            : state.previewValues,
      }));
      record(before);
    },

    duplicateField(id) {
      const targetId = id ?? get().selectedId;
      if (!targetId) return;
      const field = get().fields.find((candidate) => candidate.id === targetId);
      if (!field || field.origin !== "editor") return;
      const copy = copyEditorField(field, field.page, get().fields, get().sourceFieldNames);
      const before = snapshot();
      set((state) => ({
        fields: [...state.fields, copy],
        selectedId: copy.id,
        selectedPage: copy.page,
        previewValues:
          copy.type === "text" || copy.type === "multiline"
            ? { ...state.previewValues, [copy.id]: copy.defaultValue ?? "" }
            : state.previewValues,
      }));
      record(before);
    },

    select(id) {
      const field = id ? get().fields.find((candidate) => candidate.id === id) : undefined;
      set({ selectedId: id, selectedPage: field ? field.page : get().selectedPage });
    },

    selectPage(page) {
      set({ selectedPage: page, selectedId: null });
    },

    setPageBackgroundColor(page, color) {
      const normalized = color.trim();
      if (!/^#[0-9a-f]{6}$/i.test(normalized)) return;
      const before = snapshot();
      set((state) => ({
        pageStyles: {
          ...state.pageStyles,
          [page]: {
            ...(state.pageStyles[page] ?? { backgroundColor: DEFAULT_PAGE_BACKGROUND }),
            backgroundColor: normalized,
          },
        },
      }));
      record(before);
    },

    setPageBackgroundImage(page, image) {
      const before = snapshot();
      set((state) => {
        const current = state.pageStyles[page] ?? {
          backgroundColor: DEFAULT_PAGE_BACKGROUND,
        };
        if (image) {
          return {
            pageStyles: {
              ...state.pageStyles,
              [page]: { ...current, backgroundImage: image },
            },
          };
        }
        if (!state.pageStyles[page]) return {};
        const next = { ...state.pageStyles };
        if (current.backgroundColor === DEFAULT_PAGE_BACKGROUND) {
          delete next[page];
        } else {
          next[page] = { backgroundColor: current.backgroundColor };
        }
        return { pageStyles: next };
      });
      record(before);
    },

    resetPageBackground(page) {
      if (!get().pageStyles[page]) return;
      const before = snapshot();
      set((state) => {
        const next = { ...state.pageStyles };
        delete next[page];
        return { pageStyles: next };
      });
      record(before);
    },

    beginHistoryGesture() {
      if (!get().gestureSnapshot) set({ gestureSnapshot: snapshot() });
    },

    endHistoryGesture() {
      const before = get().gestureSnapshot;
      if (!before) return;
      const after = snapshot();
      if (sameDocument(before, after)) {
        set({ gestureSnapshot: null });
        return;
      }
      set((state) => {
        const history = recordSnapshot({ past: state.past, future: state.future }, before);
        return {
          gestureSnapshot: null,
          past: history.past,
          future: history.future,
          dirty: true,
        };
      });
    },

    undo() {
      if (get().gestureSnapshot) get().endHistoryGesture();
      const result = undoSnapshot({ past: get().past, future: get().future }, snapshot());
      if (result) restore(result);
    },

    redo() {
      if (get().gestureSnapshot) get().endHistoryGesture();
      const result = redoSnapshot({ past: get().past, future: get().future }, snapshot());
      if (result) restore(result);
    },

    setTool(tool) {
      set({ tool });
    },

    setMode(mode) {
      set((state) => {
        if (state.mode === mode) return {};
        return {
          mode,
          tool: mode === "preview" ? "select" : state.tool,
          selectedId: mode === "preview" ? null : state.selectedId,
        };
      });
    },

    setZoom(zoom) {
      set({ zoom: Math.min(4, Math.max(0.25, zoom)) });
    },

    setPreviewValue(fieldId, value) {
      set((state) => ({ previewValues: { ...state.previewValues, [fieldId]: value } }));
    },

    markSaved() {
      set({ dirty: false });
    },

    applyProjectState(fields, pageStyles) {
      set((state) => ({
        fields,
        pageStyles,
        selectedId: null,
        selectedPage: state.selectedPage ?? (state.pages.length > 0 ? 0 : null),
        past: [],
        future: [],
        gestureSnapshot: null,
        mode: "design",
        dirty: false,
        tool: "select",
        previewValues: initialPreviewValues(fields),
      }));
    },
  };
});
