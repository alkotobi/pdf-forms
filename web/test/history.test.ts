import { describe, expect, it } from "vitest";
import type { Field, PageStyle } from "../src/editor/types";
import {
  captureSnapshot,
  emptyHistory,
  HISTORY_LIMIT,
  recordSnapshot,
  redoSnapshot,
  sameDocument,
  undoSnapshot,
  type EditorSnapshot,
} from "../src/editor/history";

function snapshot(overrides: Partial<EditorSnapshot> = {}): EditorSnapshot {
  return {
    fields: [],
    pageStyles: {},
    selectedId: null,
    selectedPage: null,
    ...overrides,
  };
}

describe("captureSnapshot", () => {
  it("keeps document references and copies selection", () => {
    const fields: Field[] = [];
    const pageStyles: Record<number, PageStyle> = {};
    const state = snapshot({ fields, pageStyles, selectedId: "a", selectedPage: 1 });
    const captured = captureSnapshot(state);

    expect(captured.fields).toBe(fields);
    expect(captured.pageStyles).toBe(pageStyles);
    expect(captured).toMatchObject({ selectedId: "a", selectedPage: 1 });
  });
});

describe("sameDocument", () => {
  it("ignores selection-only differences", () => {
    const fields: Field[] = [];
    const pageStyles: Record<number, PageStyle> = {};
    const before = snapshot({ fields, pageStyles, selectedId: "a" });
    const after = snapshot({ fields, pageStyles, selectedId: "b", selectedPage: 2 });
    expect(sameDocument(before, after)).toBe(true);
  });

  it("detects field and page style changes", () => {
    expect(sameDocument(snapshot(), snapshot({ fields: [] }))).toBe(false);
    expect(sameDocument(snapshot(), snapshot({ pageStyles: {} }))).toBe(false);
  });
});

describe("recordSnapshot", () => {
  it("appends a snapshot and clears the redo stack", () => {
    const first = snapshot({ selectedId: "a" });
    const second = snapshot({ selectedId: "b" });
    const history = recordSnapshot({ past: [first], future: [second] }, second);

    expect(history.past).toEqual([first, second]);
    expect(history.future).toEqual([]);
  });

  it("caps the history length", () => {
    let history = emptyHistory;
    for (let index = 0; index < HISTORY_LIMIT + 5; index += 1) {
      history = recordSnapshot(history, snapshot({ selectedPage: index }), 10);
    }

    expect(history.past).toHaveLength(10);
    expect(history.past[0]?.selectedPage).toBe(HISTORY_LIMIT - 5);
  });
});

describe("undoSnapshot", () => {
  it("returns null when there is nothing to undo", () => {
    expect(undoSnapshot(emptyHistory, snapshot())).toBeNull();
  });

  it("moves the current snapshot to the future stack", () => {
    const previous = snapshot({ selectedPage: 0 });
    const current = snapshot({ selectedPage: 1 });
    const result = undoSnapshot({ past: [previous], future: [] }, current);

    if (!result) throw new Error("expected an undo result");
    expect(result.snapshot).toBe(previous);
    expect(result.history.past).toEqual([]);
    expect(result.history.future).toEqual([current]);
  });
});

describe("redoSnapshot", () => {
  it("returns null when there is nothing to redo", () => {
    expect(redoSnapshot(emptyHistory, snapshot())).toBeNull();
  });

  it("moves the first future snapshot back into the past", () => {
    const current = snapshot({ selectedPage: 0 });
    const next = snapshot({ selectedPage: 1 });
    const result = redoSnapshot({ past: [], future: [next] }, current);

    if (!result) throw new Error("expected a redo result");
    expect(result.snapshot).toBe(next);
    expect(result.history.past).toEqual([current]);
    expect(result.history.future).toEqual([]);
  });
});
