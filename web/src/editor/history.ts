// Undo/redo snapshots for document state (fields and page backgrounds).

import type { Field, PageStyle } from "./types";

/** The part of the editor state that undo/redo restores. */
export interface EditorSnapshot {
  fields: Field[];
  pageStyles: Record<number, PageStyle>;
  selectedId: string | null;
  selectedPage: number | null;
}

export interface EditorHistory {
  past: EditorSnapshot[];
  future: EditorSnapshot[];
}

export const HISTORY_LIMIT = 100;

export const emptyHistory: EditorHistory = { past: [], future: [] };

/** Snapshot the document plus selection, keeping references for cheap history. */
export function captureSnapshot(state: EditorSnapshot): EditorSnapshot {
  return {
    fields: state.fields,
    pageStyles: state.pageStyles,
    selectedId: state.selectedId,
    selectedPage: state.selectedPage,
  };
}

/** Selection changes alone should not create undo steps. */
export function sameDocument(a: EditorSnapshot, b: EditorSnapshot): boolean {
  return a.fields === b.fields && a.pageStyles === b.pageStyles;
}

export function recordSnapshot(
  history: EditorHistory,
  snapshot: EditorSnapshot,
  limit = HISTORY_LIMIT,
): EditorHistory {
  return {
    past: [...history.past, snapshot].slice(-limit),
    future: [],
  };
}

export function undoSnapshot(
  history: EditorHistory,
  current: EditorSnapshot,
  limit = HISTORY_LIMIT,
): { history: EditorHistory; snapshot: EditorSnapshot } | null {
  const previous = history.past[history.past.length - 1];
  if (!previous) return null;
  return {
    snapshot: previous,
    history: {
      past: history.past.slice(0, -1),
      future: [current, ...history.future].slice(0, limit),
    },
  };
}

export function redoSnapshot(
  history: EditorHistory,
  current: EditorSnapshot,
  limit = HISTORY_LIMIT,
): { history: EditorHistory; snapshot: EditorSnapshot } | null {
  const next = history.future[0];
  if (!next) return null;
  return {
    snapshot: next,
    history: {
      past: [...history.past, current].slice(-limit),
      future: history.future.slice(1),
    },
  };
}
