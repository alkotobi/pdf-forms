// Platform abstraction: nativeView file dialogs/fs when hosted, browser
// file input/download otherwise.

import type { PageBackgroundImage, PdfSource } from "../editor/types";

interface NativeWireBridge {
  send(event: string, json: string): void;
  on(event: string, handler: (data: unknown) => void): void;
  off?(event: string): void;
}

interface NativeResult {
  id: string;
  ok: boolean;
  canceled?: boolean;
  name?: string;
  bytes?: string;
  mimeType?: string;
  error?: string;
}

declare global {
  interface Window {
    __nv?: NativeWireBridge;
  }
}

 const RESULT_EVENT = "pdfForms.result";
 const REQUEST_EVENT = "pdfForms.request";
 const CHAT_EVENT = "pdfForms.chat";
 const BATCH_EVENT = "pdfForms.batch";
 // Dialogs wait on the user, so only fail if something is genuinely stuck.
 const REQUEST_TIMEOUT_MS = 10 * 60 * 1000;
 
 export interface ChatEvent {
   runId: string;
   type: "busy" | "text" | "done" | "error" | "aborted";
   text?: string;
   message?: string;
   sessionId?: string;
 }
 
 export interface BatchEvent {
   kind: "start" | "row" | "done";
   total: number;
   done: number;
   okCount: number;
   row?: { row: number; output?: string; ok: boolean; error?: string };
 }
 
 const pending = new Map<
   string,
   {
     resolve: (result: NativeResult) => void;
     reject: (error: Error) => void;
     timer: number;
   }
 >();
 
 const chatListeners = new Set<(event: ChatEvent) => void>();
 const batchListeners = new Set<(event: BatchEvent) => void>();

let wired = false;
let requestCounter = 0;

function nativeBridge(): NativeWireBridge | null {
  if (typeof window === "undefined") return null;
  const bridge = window.__nv;
  if (!bridge || typeof bridge.send !== "function" || typeof bridge.on !== "function") {
    return null;
  }
  return bridge;
}

 function wireNative(bridge: NativeWireBridge): void {
   if (wired) return;
   wired = true;
   bridge.on(RESULT_EVENT, (data: unknown) => {
     if (!data || typeof data !== "object") return;
     const result = data as NativeResult;
     if (typeof result.id !== "string") return;
     const entry = pending.get(result.id);
     if (!entry) return;
     pending.delete(result.id);
     clearTimeout(entry.timer);
     if (result.ok) {
       entry.resolve(result);
     } else {
       entry.reject(new Error(result.error ?? "Native request failed"));
     }
   });
   bridge.on(CHAT_EVENT, (data: unknown) => {
     if (!data || typeof data !== "object") return;
     const ev = data as ChatEvent;
     if (typeof ev.runId !== "string" || typeof ev.type !== "string") return;
     for (const fn of chatListeners) fn(ev);
   });
   bridge.on(BATCH_EVENT, (data: unknown) => {
     if (!data || typeof data !== "object") return;
     const ev = data as BatchEvent;
     if (typeof ev.kind !== "string") return;
     for (const fn of batchListeners) fn(ev);
   });
 }

function nativeRequest(payload: Record<string, unknown>): Promise<NativeResult> {
  const bridge = nativeBridge();
  if (!bridge) return Promise.reject(new Error("Native bridge unavailable"));
  wireNative(bridge);
  requestCounter += 1;
  const id = `${Date.now().toString(36)}-${requestCounter.toString(36)}`;
  return new Promise((resolve, reject) => {
    const timer = window.setTimeout(() => {
      pending.delete(id);
      reject(new Error("Native request timed out"));
    }, REQUEST_TIMEOUT_MS);
    pending.set(id, { resolve, reject, timer });
    bridge.send(REQUEST_EVENT, JSON.stringify({ id, ...payload }));
  });
}

export function isNativeView(): boolean {
  return nativeBridge() !== null;
}

 export function onChatEvent(handler: (event: ChatEvent) => void): () => void {
   const bridge = nativeBridge();
   if (bridge) wireNative(bridge);
   chatListeners.add(handler);
   return () => {
     chatListeners.delete(handler);
   };
 }
 
 export function onBatchEvent(handler: (event: BatchEvent) => void): () => void {
   const bridge = nativeBridge();
   if (bridge) wireNative(bridge);
   batchListeners.add(handler);
   return () => {
     batchListeners.delete(handler);
   };
 }

export async function sendChat(prompt: string, model: string): Promise<string> {
  const result = (await nativeRequest({ op: "chatSend", prompt, model })) as NativeResult & {
    runId?: string;
  };
  if (!result.runId) throw new Error("Chat did not return a run id");
  return result.runId;
}

export async function abortChat(runId: string): Promise<void> {
  await nativeRequest({ op: "chatAbort", runId });
}

export async function listChatModels(): Promise<Array<{ providerID: string; id: string; name: string }>> {
  const result = (await nativeRequest({ op: "chatModels" })) as NativeResult & {
    models?: Array<{ providerID: string; id: string; name: string }>;
  };
  return Array.isArray(result.models) ? result.models : [];
}

function base64ToBytes(base64: string): Uint8Array {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) {
    bytes[index] = binary.charCodeAt(index);
  }
  return bytes;
}

function bytesToBase64(bytes: Uint8Array): string {
  let binary = "";
  const chunk = 0x8000;
  for (let offset = 0; offset < bytes.length; offset += chunk) {
    binary += String.fromCharCode(...bytes.subarray(offset, offset + chunk));
  }
  return btoa(binary);
}

function imageMimeForName(name: string): string {
  const lower = name.toLowerCase();
  if (lower.endsWith(".png")) return "image/png";
  if (lower.endsWith(".jpg") || lower.endsWith(".jpeg")) return "image/jpeg";
  return "";
}

function pickPdfInBrowser(): Promise<PdfSource | null> {
  return new Promise((resolve) => {
    const input = document.createElement("input");
    input.type = "file";
    input.accept = "application/pdf,.pdf";
    input.addEventListener("change", () => {
      const file = input.files?.[0];
      if (!file) {
        resolve(null);
        return;
      }
      void file.arrayBuffer().then((buffer) => {
        resolve({ name: file.name, bytes: new Uint8Array(buffer) });
      });
    });
    input.addEventListener("cancel", () => resolve(null));
    input.click();
  });
}

function pickImageInBrowser(): Promise<PageBackgroundImage | null> {
  return new Promise((resolve) => {
    const input = document.createElement("input");
    input.type = "file";
    input.accept = "image/png,image/jpeg";
    input.addEventListener("change", () => {
      const file = input.files?.[0];
      if (!file) {
        resolve(null);
        return;
      }
      void file.arrayBuffer().then((buffer) => {
        resolve({
          name: file.name,
          mimeType: imageMimeForName(file.name),
          bytes: new Uint8Array(buffer),
        });
      });
    });
    input.addEventListener("cancel", () => resolve(null));
    input.click();
  });
}

/** Ask the user for a PDF, using the native dialog in nativeView. */
export async function pickPdfFile(): Promise<PdfSource | null> {
  if (!isNativeView()) {
    return pickPdfInBrowser();
  }

  const result = await nativeRequest({ op: "openPdf" });
  if (result.canceled) return null;
  if (!result.name || !result.bytes) {
    throw new Error("Native file picker returned no PDF data");
  }
  return { name: result.name, bytes: base64ToBytes(result.bytes) };
}

/** Ask the user for a background image, using the native dialog in nativeView. */
export async function pickImageFile(): Promise<PageBackgroundImage | null> {
  if (!isNativeView()) {
    return pickImageInBrowser();
  }

  const result = await nativeRequest({ op: "openImage" });
  if (result.canceled) return null;
  if (!result.name || !result.bytes) {
    throw new Error("Native file picker returned no image data");
  }
  return {
    name: result.name,
    mimeType: imageMimeForName(result.name),
    bytes: base64ToBytes(result.bytes),
  };
}

function downloadBytes(bytes: Uint8Array, name: string, mimeType: string): void {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  const blob = new Blob([copy], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = name;
  anchor.click();
  URL.revokeObjectURL(url);
}

function downloadPdf(bytes: Uint8Array, name: string): void {
  downloadBytes(bytes, name, "application/pdf");
}

/** Save PDF bytes, using the native save dialog in nativeView. */
export async function savePdf(bytes: Uint8Array, name: string): Promise<void> {
  if (!isNativeView()) {
    downloadPdf(bytes, name);
    return;
  }

  const result = await nativeRequest({
    op: "savePdf",
    name,
    bytes: bytesToBase64(bytes),
  });
  if (result.canceled) return;
}

export async function saveProjectFile(text: string, name: string): Promise<boolean> {
  const bytes = new TextEncoder().encode(text);
  if (!isNativeView()) {
    downloadBytes(bytes, name, "application/json");
    return true;
  }
  const result = await nativeRequest({
    op: "saveProject",
    name,
    bytes: bytesToBase64(bytes),
  });
  return !result.canceled;
}

export async function pickProjectFile(): Promise<{ name: string; text: string } | null> {
  if (!isNativeView()) {
    return new Promise((resolve) => {
      const input = document.createElement("input");
      input.type = "file";
      input.accept = ".json,.pdfproj.json,application/json";
      input.addEventListener("change", () => {
        const file = input.files?.[0];
        if (!file) {
          resolve(null);
          return;
        }
        void file.text().then((text) => resolve({ name: file.name, text }));
      });
      input.addEventListener("cancel", () => resolve(null));
      input.click();
    });
  }
  const result = await nativeRequest({ op: "openProject" });
  if (result.canceled) return null;
  if (!result.name || !result.bytes) throw new Error("Native file picker returned no project data");
  return { name: result.name, text: new TextDecoder().decode(base64ToBytes(result.bytes)) };
}

export async function pickOpenFile(): Promise<
  | { kind: "pdf"; source: PdfSource }
  | { kind: "project"; name: string; text: string }
  | null
> {
  if (!isNativeView()) {
    return new Promise((resolve) => {
      const input = document.createElement("input");
      input.type = "file";
      input.accept = "application/pdf,.pdf,.json,.pdfproj.json";
      input.addEventListener("change", () => {
        const file = input.files?.[0];
        if (!file) {
          resolve(null);
          return;
        }
        const lower = file.name.toLowerCase();
        if (lower.endsWith(".json")) {
          void file.text().then((text) => resolve({ kind: "project", name: file.name, text }));
          return;
        }
        void file.arrayBuffer().then((buffer) => {
          resolve({ kind: "pdf", source: { name: file.name, bytes: new Uint8Array(buffer) } });
        });
      });
      input.addEventListener("cancel", () => resolve(null));
      input.click();
    });
  }
  // Native: try openPdf dialog; users can use Open Project separately.
  const picked = await pickPdfFile();
  return picked ? { kind: "pdf", source: picked } : null;
}

export async function printPdf(bytes: Uint8Array, name: string): Promise<void> {
  if (isNativeView()) {
    const result = await nativeRequest({
      op: "printPdf",
      name,
      bytes: bytesToBase64(bytes),
    });
    if (result.canceled) return;
    return;
  }
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  const blob = new Blob([copy], { type: "application/pdf" });
  const url = URL.createObjectURL(blob);
  const iframe = document.createElement("iframe");
  iframe.style.position = "fixed";
  iframe.style.right = "0";
  iframe.style.bottom = "0";
  iframe.style.width = "0";
  iframe.style.height = "0";
  iframe.style.border = "0";
  iframe.src = url;
  const cleanup = () => {
    iframe.remove();
    URL.revokeObjectURL(url);
  };
  await new Promise<void>((resolve, reject) => {
    iframe.onload = () => {
      try {
        iframe.contentWindow?.focus();
        iframe.contentWindow?.print();
        // Give the print dialog time to capture the document before cleanup.
        window.setTimeout(() => {
          cleanup();
          resolve();
        }, 1000);
      } catch (error) {
        cleanup();
        reject(error instanceof Error ? error : new Error(String(error)));
      }
    };
    iframe.onerror = () => {
      cleanup();
      reject(new Error("Could not load PDF for printing."));
    };
    document.body.append(iframe);
  });
}

export async function pickXlsxPath(): Promise<{ path: string; name: string } | null> {
  const result = (await nativeRequest({ op: "batchPickXlsx" })) as NativeResult & { path?: string; name?: string };
  if (result.canceled) return null;
  if (!result.path) throw new Error("No Excel path returned");
  return { path: result.path, name: result.name ?? result.path };
}

export async function pickOutputFolder(): Promise<{ path: string } | null> {
  const result = (await nativeRequest({ op: "batchPickOutputDir" })) as NativeResult & { path?: string };
  if (result.canceled) return null;
  if (!result.path) throw new Error("No folder path returned");
  return { path: result.path };
}

export async function batchExcelRead(args: Record<string, unknown>): Promise<unknown> {
  const result = (await nativeRequest({ op: "batchExcelRead", args })) as NativeResult & { data?: unknown };
  return result.data;
}

export async function batchMappingSuggest(args: Record<string, unknown>): Promise<unknown> {
  const result = (await nativeRequest({ op: "batchMappingSuggest", args })) as NativeResult & { data?: unknown };
  return result.data;
}

export async function batchPreviewRun(args: Record<string, unknown>): Promise<unknown> {
  const result = (await nativeRequest({ op: "batchPreview", args })) as NativeResult & { data?: unknown };
  return result.data;
}

export async function batchFillSaveRun(args: Record<string, unknown>): Promise<unknown> {
  const result = (await nativeRequest({ op: "batchFillSave", args })) as NativeResult & { data?: unknown };
  return result.data;
}
