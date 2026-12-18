// Command registry: GUI and AI tools call the same command ids.

import { useEditorStore } from "./store";
import type { AppMode, Field, PageBackgroundImage, Rect, Tool } from "./types";

export type CommandResult<T = unknown> =
  | { ok: true; data: T; changed?: string }
  | { ok: false; error: string };

type OkData<T> = Extract<CommandResult<T>, { ok: true }>;

export function ok<T>(data: T, changed?: string): OkData<T> {
  return changed ? { ok: true, data, changed } : { ok: true, data };
}

export function err(error: string): CommandResult<never> {
  return { ok: false, error };
}

export interface AppHandlers {
  openPdf: () => Promise<CommandResult>;
  openProject: () => Promise<CommandResult>;
  saveProject: () => Promise<CommandResult>;
  exportPdf: () => Promise<CommandResult>;
  exportFilledPdf: (name?: string) => Promise<CommandResult>;
  exportFilledPdfBytes: (name?: string) => Promise<CommandResult<{ name: string; bytesBase64: string }>>;
  print: () => Promise<CommandResult>;
  newBlank: () => Promise<CommandResult>;
  fitWidth: () => Promise<CommandResult>;
  pickBackgroundImage: () => Promise<PageBackgroundImage | null>;
}

let handlers: AppHandlers | null = null;

export function registerAppHandlers(next: AppHandlers): void {
  handlers = next;
}

function getHandlers(): AppHandlers {
  if (!handlers) throw new Error("App command handlers are not ready");
  return handlers;
}

function asRecord(value: unknown): Record<string, unknown> {
  return typeof value === "object" && value !== null ? (value as Record<string, unknown>) : {};
}

function asString(value: unknown): string | undefined {
  return typeof value === "string" ? value : undefined;
}

function asNumber(value: unknown): number | undefined {
  return typeof value === "number" && Number.isFinite(value) ? value : undefined;
}


function requireString(args: Record<string, unknown>, key: string): string {
  const value = asString(args[key]);
  if (!value) throw new Error(`${key} is required`);
  return value;
}

function fieldSummary(field: Field) {
  return {
    id: field.id,
    name: field.name,
    type: field.type,
    origin: field.origin,
    page: field.page,
    rect: field.rect,
    required: field.required,
    readOnly: field.readOnly,
    fontFamily: field.fontFamily,
    fontSize: field.fontSize,
    bold: field.bold,
    italic: field.italic,
    borderWidth: field.borderWidth,
    borderColor: field.borderColor,
    backgroundColor: field.backgroundColor,
    textColor: field.textColor,
    defaultValue: field.defaultValue ?? "",
    sourceFieldId: field.sourceFieldId,
    barcodeFormat: field.barcodeFormat,
    sourceDirty: field.sourceDirty ?? false,
  };
}

function snapshotData() {
  const s = useEditorStore.getState();
  return {
    open: Boolean(s.source && s.doc),
    source: s.source ? { name: s.source.name, size: s.source.bytes.byteLength } : null,
    pages: s.pages.map((p) => ({
      index: p.index,
      width: p.width,
      height: p.height,
      rotation: p.rotation,
      crop: p.crop,
    })),
    fields: s.fields.map(fieldSummary),
    selectedId: s.selectedId,
    selectedPage: s.selectedPage,
    mode: s.mode,
    tool: s.tool,
    zoom: s.zoom,
    dirty: s.dirty,
    loading: s.loading,
    error: s.error,
    pageStyles: Object.fromEntries(
      Object.entries(s.pageStyles).map(([k, v]) => [
        k,
        {
          backgroundColor: v.backgroundColor,
          hasImage: Boolean(v.backgroundImage),
          imageName: v.backgroundImage?.name ?? null,
        },
      ]),
    ),
    previewValues: s.previewValues,
  };
}

function findField(args: Record<string, unknown>): Field | undefined {
  const s = useEditorStore.getState();
  const id = asString(args.id);
  if (id) return s.fields.find((f) => f.id === id);
  const name = asString(args.name);
  if (name) return s.fields.find((f) => f.name === name);
  return undefined;
}

function requireField(args: Record<string, unknown>): Field {
  const field = findField(args);
  if (!field) throw new Error("Field not found (provide id or name)");
  return field;
}

 async function renderPagePngBase64(pageIndex: number, maxWidth: number): Promise<{
   bytesBase64: string;
   mimeType: string;
   width: number;
   height: number;
   bytes: number;
 }> {
   const s = useEditorStore.getState();
   if (!s.doc) throw new Error("No PDF open");
   const meta = s.pages.find((p) => p.index === pageIndex);
   if (!meta) throw new Error(`Page ${pageIndex} not found`);
   const page = await s.doc.getPage(pageIndex + 1);
   const baseScale = maxWidth > 0 ? Math.min(2, maxWidth / Math.max(1, meta.width)) : 1.5;
   const viewport = page.getViewport({ scale: baseScale });
   const canvas = document.createElement("canvas");
   canvas.width = Math.max(1, Math.floor(viewport.width));
   canvas.height = Math.max(1, Math.floor(viewport.height));
   const ctx = canvas.getContext("2d");
   if (!ctx) throw new Error("Canvas 2D unavailable");
   await page.render({ canvas, viewport, background: "rgba(255,255,255,1)" }).promise;
   const width = canvas.width;
   const height = canvas.height;
   const dataUrl = canvas.toDataURL("image/png");
   const prefix = "data:image/png;base64,";
   const bytesBase64 = dataUrl.startsWith(prefix) ? dataUrl.slice(prefix.length) : dataUrl;
   // Approx decoded bytes.
   const bytes = Math.floor((bytesBase64.length * 3) / 4);
   canvas.width = 0;
   canvas.height = 0;
   return { bytesBase64, mimeType: "image/png", width, height, bytes };
 }
 
 export async function executeCommand(name: string, rawArgs?: unknown): Promise<CommandResult> {
   const args = asRecord(rawArgs);
   try {
     switch (name) {
       case "document_status":
         return ok(snapshotData());
       case "document_snapshot":
         return ok(snapshotData());
       case "document_see_screen": {
         const s = useEditorStore.getState();
         if (!s.doc || !s.source) return err("No PDF open");
         const pageIndex = asNumber(args.page) ?? s.selectedPage ?? 0;
         const maxWidth = Math.min(2400, Math.max(320, asNumber(args.maxWidth) ?? 1200));
         const maxBytes = Math.min(8 * 1024 * 1024, Math.max(64 * 1024, asNumber(args.maxBytes) ?? 2 * 1024 * 1024));
         const snapshot = snapshotData();
         const image = await renderPagePngBase64(pageIndex, maxWidth);
         if (image.bytes > maxBytes) {
           // Retry smaller once.
           const smaller = await renderPagePngBase64(pageIndex, Math.max(320, Math.floor(maxWidth * 0.6)));
           if (smaller.bytes > maxBytes) {
             return ok({
               ...snapshot,
               image: null,
               imageError: `Rendered image too large (${smaller.bytes} bytes > ${maxBytes})`,
             });
           }
           return ok({ ...snapshot, image: { ...smaller, page: pageIndex } });
         }
         return ok({ ...snapshot, image: { ...image, page: pageIndex } });
       }
      case "document_open_pdf":
        return await getHandlers().openPdf();
      case "document_open_pdf_bytes": {
        const name = asString(args.name) ?? "document.pdf";
        const bytesBase64 = requireString(args, "bytesBase64");
        const binary = atob(bytesBase64);
        const bytes = new Uint8Array(binary.length);
        for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
        await useEditorStore.getState().openPdf({ name, bytes });
        const errMsg = useEditorStore.getState().error;
        if (errMsg) return err(errMsg);
        return ok({ name, pages: useEditorStore.getState().pages.length }, "document:open");
      }
      case "document_new_blank":
        return await getHandlers().newBlank();
      case "document_open_project":
        return await getHandlers().openProject();
      case "document_save_project":
        return await getHandlers().saveProject();
      case "document_export_pdf":
        return await getHandlers().exportPdf();
      case "document_export_filled_pdf":
        return await getHandlers().exportFilledPdf(asString(args.name));
      case "document_export_filled_pdf_bytes":
        return await getHandlers().exportFilledPdfBytes(asString(args.name));
      case "document_print":
        return await getHandlers().print();
      case "mode_set": {
        const mode = requireString(args, "mode") as AppMode;
        if (mode !== "design" && mode !== "preview") throw new Error("mode must be design or preview");
        useEditorStore.getState().setMode(mode);
        return ok({ mode }, "mode");
      }
      case "zoom_set": {
        const zoom = asNumber(args.zoom);
        if (zoom === undefined) throw new Error("zoom number required");
        useEditorStore.getState().setZoom(zoom);
        return ok({ zoom: useEditorStore.getState().zoom }, "zoom");
      }
      case "zoom_fit":
        return await getHandlers().fitWidth();
      case "page_list": {
        const s = useEditorStore.getState();
        return ok(
          s.pages.map((p) => ({ index: p.index, width: p.width, height: p.height, rotation: p.rotation, crop: p.crop })),
        );
      }
      case "page_select": {
        const page = asNumber(args.page);
        if (page === undefined || !Number.isInteger(page) || page < 0) throw new Error("page index required");
        useEditorStore.getState().selectPage(page);
        return ok({ page }, "selection");
      }
      case "page_set_background_color": {
        const page = asNumber(args.page);
        const color = requireString(args, "color");
        if (page === undefined || !Number.isInteger(page) || page < 0) throw new Error("page index required");
        useEditorStore.getState().setPageBackgroundColor(page, color);
        return ok({ page, color }, "pageStyle");
      }
      case "page_reset_background": {
        const page = asNumber(args.page);
        if (page === undefined || !Number.isInteger(page) || page < 0) throw new Error("page index required");
        useEditorStore.getState().resetPageBackground(page);
        return ok({ page }, "pageStyle");
      }
      case "page_set_background_image": {
        const page = asNumber(args.page);
        if (page === undefined || !Number.isInteger(page) || page < 0) throw new Error("page index required");
        const dataBase64 = asString(args.dataBase64);
        const mimeType = asString(args.mimeType) ?? "image/png";
        const imageName = asString(args.name) ?? "image";
        if (dataBase64) {
          const binary = atob(dataBase64);
          const bytes = new Uint8Array(binary.length);
          for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
          useEditorStore.getState().setPageBackgroundImage(page, { name: imageName, mimeType, bytes });
          return ok({ page, imageName }, "pageStyle");
        }
        const picked = await getHandlers().pickBackgroundImage();
        if (!picked) return ok({ canceled: true });
        useEditorStore.getState().setPageBackgroundImage(page, picked);
        return ok({ page, imageName: picked.name }, "pageStyle");
      }
      case "field_list": {
        const s = useEditorStore.getState();
        return ok(s.fields.map(fieldSummary));
      }
      case "field_select": {
        const field = findField(args);
        if (!field && (args.id !== null && args.name !== undefined)) throw new Error("Field not found");
        useEditorStore.getState().select(field?.id ?? null);
        return ok({ selectedId: field?.id ?? null }, "selection");
      }
      case "field_add_text":
      case "field_add_barcode": {
        const page = asNumber(args.page);
        const rectRaw = asRecord(args.rect);
        const rect: Rect = {
          x: asNumber(rectRaw.x) ?? 0,
          y: asNumber(rectRaw.y) ?? 0,
          w: asNumber(rectRaw.w) ?? 0.2,
          h: asNumber(rectRaw.h) ?? 0.03,
        };
        if (page === undefined || !Number.isInteger(page) || page < 0) throw new Error("page index required");
        if (name === "field_add_barcode") useEditorStore.getState().addBarcodeField(page, rect);
        else useEditorStore.getState().addTextField(page, rect);
        const created = useEditorStore.getState().fields.at(-1);
        return ok(created ? fieldSummary(created) : null, "field:add");
      }
      case "field_update": {
        const field = requireField(args);
        const patch = asRecord(args.patch);
        useEditorStore.getState().updateField(field.id, patch as Partial<Field>);
        const updated = useEditorStore.getState().fields.find((f) => f.id === field.id);
        return ok(updated ? fieldSummary(updated) : null, "field:update");
      }
      case "field_rename": {
        const field = requireField(args);
        const newName = requireString(args, "newName");
        useEditorStore.getState().renameField(field.id, newName);
        const updated = useEditorStore.getState().fields.find((f) => f.id === field.id);
        return ok(updated ? fieldSummary(updated) : null, "field:rename");
      }
      case "field_delete": {
        const field = requireField(args);
        useEditorStore.getState().removeField(field.id);
        return ok({ id: field.id }, "field:delete");
      }
      case "field_copy": {
        useEditorStore.getState().copyField(asString(args.id));
        return ok({ copied: true });
      }
      case "field_paste": {
        useEditorStore.getState().pasteField();
        const selectedId = useEditorStore.getState().selectedId;
        const created = useEditorStore.getState().fields.find((f) => f.id === selectedId);
        return ok(created ? fieldSummary(created) : null, "field:paste");
      }
      case "field_duplicate": {
        useEditorStore.getState().duplicateField(asString(args.id));
        const selectedId = useEditorStore.getState().selectedId;
        const created = useEditorStore.getState().fields.find((f) => f.id === selectedId);
        return ok(created ? fieldSummary(created) : null, "field:duplicate");
      }
      case "field_nudge": {
        const field = requireField(args);
        const dx = asNumber(args.dx) ?? 0;
        const dy = asNumber(args.dy) ?? 0;
        useEditorStore.getState().nudgeField(field.id, dx, dy);
        const updated = useEditorStore.getState().fields.find((f) => f.id === field.id);
        return ok(updated ? fieldSummary(updated) : null, "field:nudge");
      }
      case "field_set_preview_value": {
        const field = requireField(args);
        const value = asString(args.value) ?? "";
        useEditorStore.getState().setPreviewValue(field.id, value);
        return ok({ id: field.id, value }, "preview");
      }
      case "field_fill_many": {
        const values = asRecord(args.values);
        const s = useEditorStore.getState();
        const missing: string[] = [];
        const filled: Array<{ id: string; name: string; value: string }> = [];
        for (const [key, raw] of Object.entries(values)) {
          const value = typeof raw === "string" ? raw : raw == null ? "" : String(raw);
          const field = s.fields.find((f) => f.id === key || f.name === key);
          if (!field) {
            missing.push(key);
            continue;
          }
          useEditorStore.getState().setPreviewValue(field.id, value);
          filled.push({ id: field.id, name: field.name, value });
        }
        return ok({ filled, missing, filledCount: filled.length }, "preview");
      }
      case "tool_set": {
        const tool = requireString(args, "tool") as Tool;
        if (tool !== "select" && tool !== "text" && tool !== "barcode") {
          throw new Error("tool must be select, text, or barcode");
        }
        useEditorStore.getState().setTool(tool);
        return ok({ tool }, "tool");
      }
      case "undo":
        useEditorStore.getState().undo();
        return ok({ undone: true }, "history");
      case "redo":
        useEditorStore.getState().redo();
        return ok({ redone: true }, "history");
      default:
        return err(`Unknown command: ${name}`);
    }
  } catch (cause) {
    return err(cause instanceof Error ? cause.message : String(cause));
  }
}

 export const COMMAND_NAMES = [
   "document_status",
   "document_snapshot",
   "document_see_screen",
   "document_open_pdf",
  "document_open_pdf_bytes",
  "document_new_blank",
  "document_open_project",
  "document_save_project",
  "document_export_pdf",
  "document_export_filled_pdf",
  "document_export_filled_pdf_bytes",
  "document_print",
  "mode_set",
  "zoom_set",
  "zoom_fit",
  "page_list",
  "page_select",
  "page_set_background_color",
  "page_set_background_image",
  "page_reset_background",
  "field_list",
  "field_select",
  "field_add_text",
  "field_add_barcode",
  "field_update",
  "field_rename",
  "field_delete",
  "field_copy",
  "field_paste",
  "field_duplicate",
  "field_nudge",
  "field_set_preview_value",
  "field_fill_many",
  "tool_set",
  "undo",
  "redo",
] as const;
