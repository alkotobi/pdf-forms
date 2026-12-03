// Editor state: loaded document, fields, selection, tool, and zoom.

import { create } from "zustand";
import type { PDFDocumentProxy } from "pdfjs-dist";
import { loadPdfDocument } from "../pdf/document";
import { readSourceFields } from "../pdf/sourceFields";
import { defaultTextField } from "./fields";
import { uniqueFieldName } from "./naming";
import type {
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
  tool: Tool;
  zoom: number;
  loading: boolean;
  error: string | null;

  openPdf(source: PdfSource): Promise<void>;
  closePdf(): void;
  addTextField(page: number, rect: Rect): void;
  updateField(id: string, patch: Partial<Field>): void;
  renameField(id: string, name: string): void;
  removeField(id: string): void;
  select(id: string | null): void;
  selectPage(page: number | null): void;
  setPageBackgroundColor(page: number, color: string): void;
  setPageBackgroundImage(page: number, image: PageBackgroundImage | null): void;
  resetPageBackground(page: number): void;
  setTool(tool: Tool): void;
  setZoom(zoom: number): void;
}

export const useEditorStore = create<EditorState>((set, get) => ({
  source: null,
  doc: null,
  pages: [],
  fields: [],
  sourceFieldNames: [],
  selectedId: null,
  selectedPage: null,
  pageStyles: {},
  tool: "select",
  zoom: 1,
  loading: false,
  error: null,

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
        tool: "select",
        loading: false,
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
      error: null,
    });
  },

  addTextField(page, rect) {
    const field = defaultTextField(page, rect, get().fields, get().sourceFieldNames);
    set((state) => ({
      fields: [...state.fields, field],
      selectedId: field.id,
      tool: "select",
    }));
  },

  updateField(id, patch) {
    const target = get().fields.find((field) => field.id === id);
    if (!target) return;
    if (target.origin === "source") {
      const allowed: Partial<Field> = {};
      if (patch.type === "text" || patch.type === "multiline") allowed.type = patch.type;
      if (patch.fontSize !== undefined && Number.isFinite(patch.fontSize)) {
        allowed.fontSize = Math.max(0, patch.fontSize);
      }
      if (patch.borderWidth !== undefined && Number.isFinite(patch.borderWidth)) {
        allowed.borderWidth = Math.min(8, Math.max(0, patch.borderWidth));
      }
      if (patch.borderColor !== undefined) allowed.borderColor = patch.borderColor;
      if (patch.backgroundColor !== undefined) allowed.backgroundColor = patch.backgroundColor;
      if (patch.textColor !== undefined) allowed.textColor = patch.textColor;
      if (patch.required !== undefined) allowed.required = patch.required;
      if (patch.readOnly !== undefined) allowed.readOnly = patch.readOnly;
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
      return;
    }

    set((state) => ({
      fields: state.fields.map((field) => (field.id === id ? { ...field, ...patch } : field)),
    }));
  },

  renameField(id, name) {
    const target = get().fields.find((field) => field.id === id);
    if (!target) return;
    const trimmed = name.trim();
    if (!trimmed) return;

    if (target.origin === "source") {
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
    set((state) => ({
      fields: state.fields.filter((field) => field.id !== id),
      selectedId: state.selectedId === id ? null : state.selectedId,
    }));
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
    set((state) => ({
      pageStyles: {
        ...state.pageStyles,
        [page]: {
          ...(state.pageStyles[page] ?? { backgroundColor: DEFAULT_PAGE_BACKGROUND }),
          backgroundColor: normalized,
        },
      },
    }));
  },

  setPageBackgroundImage(page, image) {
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
      const next = { ...state.pageStyles };
      if (current.backgroundColor === DEFAULT_PAGE_BACKGROUND) {
        delete next[page];
      } else {
        next[page] = { backgroundColor: current.backgroundColor };
      }
      return { pageStyles: next };
    });
  },

  resetPageBackground(page) {
    set((state) => {
      const next = { ...state.pageStyles };
      delete next[page];
      return { pageStyles: next };
    });
  },

  setTool(tool) {
    set({ tool });
  },

  setZoom(zoom) {
    set({ zoom: Math.min(4, Math.max(0.25, zoom)) });
  },
}));
