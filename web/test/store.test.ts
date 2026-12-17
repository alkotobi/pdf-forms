import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Field } from "../src/editor/types";

vi.mock("../src/pdf/document", () => ({
  loadPdfDocument: vi.fn(),
}));

import { useEditorStore } from "../src/editor/store";

function field(overrides: Partial<Field> & Pick<Field, "id" | "name" | "origin">): Field {
  return {
    type: "text",
    page: 0,
    rect: { x: 0.1, y: 0.1, w: 0.2, h: 0.05 },
    required: false,
    readOnly: false,
    fontSize: 12,
    fontFamily: "Helvetica",
    bold: false,
    italic: false,
    borderWidth: 0,
    borderColor: "#808080",
    backgroundColor: "#ffffff",
    textColor: "#000000",
    ...overrides,
  };
}

beforeEach(() => {
  useEditorStore.setState({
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
  });
});

describe("page properties", () => {
  it("selects pages separately from fields", () => {
    const editor = field({ id: "field-1", name: "text_1", origin: "editor", page: 2 });
    useEditorStore.setState({ fields: [editor], selectedId: editor.id, selectedPage: 0 });

    useEditorStore.getState().selectPage(3);
    expect(useEditorStore.getState().selectedPage).toBe(3);
    expect(useEditorStore.getState().selectedId).toBeNull();

    useEditorStore.getState().select(editor.id);
    expect(useEditorStore.getState().selectedPage).toBe(2);
    expect(useEditorStore.getState().selectedId).toBe(editor.id);
  });

  it("stores background colors and ignores invalid values", () => {
    const store = useEditorStore.getState();
    store.setPageBackgroundColor(1, "#00FF00");
    expect(useEditorStore.getState().pageStyles[1]?.backgroundColor).toBe("#00FF00");

    store.setPageBackgroundColor(1, "red");
    expect(useEditorStore.getState().pageStyles[1]?.backgroundColor).toBe("#00FF00");
  });

  it("stores and removes background images", () => {
    const image = { name: "bg.png", mimeType: "image/png", bytes: new Uint8Array([1, 2]) };
    const store = useEditorStore.getState();
    store.setPageBackgroundImage(1, image);
    expect(useEditorStore.getState().pageStyles[1]).toEqual({
      backgroundColor: "#ffffff",
      backgroundImage: image,
    });

    store.setPageBackgroundColor(1, "#112233");
    store.setPageBackgroundImage(1, null);
    expect(useEditorStore.getState().pageStyles[1]).toEqual({ backgroundColor: "#112233" });

    store.setPageBackgroundImage(2, image);
    store.setPageBackgroundImage(2, null);
    expect(useEditorStore.getState().pageStyles[2]).toBeUndefined();

    store.setPageBackgroundColor(3, "#445566");
    store.resetPageBackground(3);
    expect(useEditorStore.getState().pageStyles[3]).toBeUndefined();
  });
});

describe("source field editing", () => {
  it("edits properties and renames without changing geometry or identity", () => {
    const source = field({
      id: "source_0",
      name: "existing",
      origin: "source",
      sourceName: "existing",
      sourceFieldIndex: 0,
    });
    const editor = field({ id: "field-1", name: "text_1", origin: "editor" });
    useEditorStore.setState({ fields: [source, editor], selectedId: source.id });

    const store = useEditorStore.getState();
    store.updateField(source.id, {
      type: "multiline",
      fontSize: 10,
      fontFamily: "Times",
      bold: true,
      italic: true,
      borderWidth: 2,
      borderColor: "#ff0000",
      backgroundColor: "#00ff00",
      textColor: "#0000ff",
      required: true,
      readOnly: true,
      rect: { x: 0.5, y: 0.5, w: 0.2, h: 0.2 },
      page: 1,
      name: "ignored",
      origin: "editor",
      sourceName: "hacked",
      sourceFieldIndex: 9,
      id: "hacked",
    });
    store.renameField(source.id, "renamed");
    store.removeField(source.id);

    const after = useEditorStore.getState();
    expect(after.fields).toHaveLength(2);
    expect(after.fields[0]).toEqual({
      ...source,
      name: "renamed",
      type: "multiline",
      fontSize: 10,
      fontFamily: "Times",
      bold: true,
      italic: true,
      borderWidth: 2,
      borderColor: "#ff0000",
      backgroundColor: "#00ff00",
      textColor: "#0000ff",
      required: true,
      readOnly: true,
      sourceDirty: true,
    });
    expect(after.selectedId).toBe(source.id);
  });

  it("applies edits to every widget of the same source field", () => {
    const first = field({
      id: "source_0",
      name: "existing",
      origin: "source",
      sourceName: "existing",
      sourceFieldIndex: 0,
    });
    const second = field({
      id: "source_1",
      name: "existing",
      origin: "source",
      sourceName: "existing",
      sourceFieldIndex: 0,
      rect: { x: 0.7, y: 0.7, w: 0.1, h: 0.05 },
    });
    useEditorStore.setState({ fields: [first, second], selectedId: first.id });

    const store = useEditorStore.getState();
    store.updateField(first.id, { borderWidth: 3 });
    store.renameField(first.id, "renamed");

    const after = useEditorStore.getState().fields;
    expect(after.map((field) => field.name)).toEqual(["renamed", "renamed"]);
    expect(after.map((field) => field.borderWidth)).toEqual([3, 3]);
    expect(after.map((field) => field.sourceDirty)).toEqual([true, true]);
    expect(after[1]?.rect).toEqual(second.rect);
  });

  it("keeps renamed source fields unique against other names", () => {
    const source = field({
      id: "source_0",
      name: "existing",
      origin: "source",
      sourceName: "existing",
      sourceFieldIndex: 0,
    });
    const editor = field({ id: "field-1", name: "taken", origin: "editor" });
    useEditorStore.setState({
      fields: [source, editor],
      sourceFieldNames: ["existing", "checkbox_field"],
      selectedId: source.id,
    });

    useEditorStore.getState().renameField(source.id, "taken");
    expect(useEditorStore.getState().fields[0]?.name).toBe("taken_2");

    useEditorStore.getState().renameField(source.id, "checkbox_field");
    expect(useEditorStore.getState().fields[0]?.name).toBe("checkbox_field_2");

    useEditorStore.getState().renameField(source.id, "existing");
    expect(useEditorStore.getState().fields[0]?.name).toBe("existing");
  });

  it("still removes editor fields", () => {
    const editor = field({ id: "field-1", name: "text_1", origin: "editor" });
    useEditorStore.setState({ fields: [editor], selectedId: editor.id });

    useEditorStore.getState().removeField(editor.id);

    expect(useEditorStore.getState().fields).toEqual([]);
    expect(useEditorStore.getState().selectedId).toBeNull();
  });
});

describe("undo and redo", () => {
  it("restores field property and geometry changes", () => {
    const editor = field({ id: "field-1", name: "text_1", origin: "editor" });
    useEditorStore.setState({ fields: [editor], selectedId: editor.id });

    const store = useEditorStore.getState();
    store.updateField(editor.id, {
      fontSize: 20,
      rect: { x: 0.4, y: 0.5, w: 0.3, h: 0.2 },
    });

    expect(useEditorStore.getState().fields[0]).toMatchObject({
      fontSize: 20,
      rect: { x: 0.4, y: 0.5, w: 0.3, h: 0.2 },
    });
    expect(useEditorStore.getState().past).toHaveLength(1);

    store.undo();
    expect(useEditorStore.getState().fields[0]).toEqual(editor);
    expect(useEditorStore.getState().past).toHaveLength(0);
    expect(useEditorStore.getState().future).toHaveLength(1);

    store.redo();
    expect(useEditorStore.getState().fields[0]).toMatchObject({
      fontSize: 20,
      rect: { x: 0.4, y: 0.5, w: 0.3, h: 0.2 },
    });
    expect(useEditorStore.getState().past).toHaveLength(1);
    expect(useEditorStore.getState().future).toHaveLength(0);
  });

  it("undoes and redoes adding and removing a field", () => {
    const store = useEditorStore.getState();
    store.addTextField(0, { x: 0.1, y: 0.1, w: 0.2, h: 0.05 });

    expect(useEditorStore.getState().fields).toHaveLength(1);
    const added = useEditorStore.getState().fields[0];
    if (!added) throw new Error("missing added field");

    store.undo();
    expect(useEditorStore.getState().fields).toHaveLength(0);
    store.redo();
    expect(useEditorStore.getState().fields.map((entry) => entry.id)).toEqual([added.id]);

    store.removeField(added.id);
    expect(useEditorStore.getState().fields).toHaveLength(0);
    store.undo();
    expect(useEditorStore.getState().fields.map((entry) => entry.id)).toEqual([added.id]);
  });

  it("coalesces continuous gestures into one undo step", () => {
    const editor = field({ id: "field-1", name: "text_1", origin: "editor" });
    useEditorStore.setState({ fields: [editor], selectedId: editor.id });

    const store = useEditorStore.getState();
    store.beginHistoryGesture();
    store.updateField(editor.id, { rect: { x: 0.2, y: 0.2, w: 0.2, h: 0.05 } });
    store.updateField(editor.id, { rect: { x: 0.3, y: 0.3, w: 0.2, h: 0.05 } });

    expect(useEditorStore.getState().past).toHaveLength(0);
    store.endHistoryGesture();
    expect(useEditorStore.getState().past).toHaveLength(1);

    store.undo();
    expect(useEditorStore.getState().fields[0]?.rect).toEqual(editor.rect);
  });

  it("does not record an empty gesture or selection changes", () => {
    const first = field({ id: "field-1", name: "text_1", origin: "editor" });
    const second = field({ id: "field-2", name: "text_2", origin: "editor" });
    useEditorStore.setState({ fields: [first, second], selectedId: first.id });

    const store = useEditorStore.getState();
    store.beginHistoryGesture();
    store.endHistoryGesture();
    store.select(second.id);

    expect(useEditorStore.getState().past).toHaveLength(0);
    expect(useEditorStore.getState().selectedId).toBe(second.id);
  });

  it("undoes and redoes page background changes", () => {
    const image = { name: "bg.png", mimeType: "image/png", bytes: new Uint8Array([1, 2]) };
    const store = useEditorStore.getState();

    store.setPageBackgroundColor(1, "#00FF00");
    store.setPageBackgroundImage(1, image);
    store.resetPageBackground(1);
    expect(useEditorStore.getState().pageStyles[1]).toBeUndefined();
    expect(useEditorStore.getState().past).toHaveLength(3);

    store.undo();
    expect(useEditorStore.getState().pageStyles[1]).toEqual({
      backgroundColor: "#00FF00",
      backgroundImage: image,
    });
    store.undo();
    expect(useEditorStore.getState().pageStyles[1]).toEqual({ backgroundColor: "#00FF00" });
    store.undo();
    expect(useEditorStore.getState().pageStyles[1]).toBeUndefined();

    store.redo();
    store.redo();
    store.redo();
    expect(useEditorStore.getState().pageStyles[1]).toBeUndefined();
    expect(useEditorStore.getState().past).toHaveLength(3);
  });

  it("clears redo history after a new change", () => {
    const editor = field({ id: "field-1", name: "text_1", origin: "editor" });
    useEditorStore.setState({ fields: [editor], selectedId: editor.id });

    const store = useEditorStore.getState();
    store.updateField(editor.id, { fontSize: 16 });
    store.undo();
    expect(useEditorStore.getState().future).toHaveLength(1);

    store.updateField(editor.id, { fontSize: 18 });
    expect(useEditorStore.getState().future).toHaveLength(0);
  });
});

describe("copy, paste, and duplicate", () => {
  it("copies an editor field and pastes a uniquely named offset clone", () => {
    const editor = field({
      id: "field-1",
      name: "text_1",
      origin: "editor",
      rect: { x: 0.1, y: 0.1, w: 0.2, h: 0.05 },
    });
    useEditorStore.setState({
      fields: [editor],
      selectedId: editor.id,
      selectedPage: 0,
    });

    const store = useEditorStore.getState();
    store.copyField();
    expect(useEditorStore.getState().clipboard?.name).toBe("text_1");

    store.pasteField();
    const fields = useEditorStore.getState().fields;
    expect(fields).toHaveLength(2);
    const pasted = fields[1];
    if (!pasted) throw new Error("missing pasted field");
    expect(pasted.id).not.toBe(editor.id);
    expect(pasted.name).toBe("text_1_2");
    expect(pasted.origin).toBe("editor");
    expect(pasted.page).toBe(0);
    expect(pasted.rect.x).toBeCloseTo(0.112);
    expect(pasted.rect.y).toBeCloseTo(0.112);
    expect(useEditorStore.getState().selectedId).toBe(pasted.id);
    expect(useEditorStore.getState().past).toHaveLength(1);

    store.undo();
    expect(useEditorStore.getState().fields).toHaveLength(1);
    store.redo();
    expect(useEditorStore.getState().fields).toHaveLength(2);
  });

  it("does not copy source fields", () => {
    const source = field({
      id: "source_0",
      name: "existing",
      origin: "source",
      sourceName: "existing",
      sourceFieldIndex: 0,
    });
    useEditorStore.setState({ fields: [source], selectedId: source.id });

    const store = useEditorStore.getState();
    store.copyField();
    expect(useEditorStore.getState().clipboard).toBeNull();

    store.pasteField();
    expect(useEditorStore.getState().fields).toHaveLength(1);
    expect(useEditorStore.getState().past).toHaveLength(0);
  });

  it("duplicates the selected field in place with a new name", () => {
    const editor = field({ id: "field-1", name: "text_1", origin: "editor" });
    useEditorStore.setState({ fields: [editor], selectedId: editor.id });

    useEditorStore.getState().duplicateField();

    const fields = useEditorStore.getState().fields;
    expect(fields).toHaveLength(2);
    expect(fields[1]?.name).toBe("text_1_2");
    expect(fields[1]?.page).toBe(editor.page);
    expect(useEditorStore.getState().selectedId).toBe(fields[1]?.id);
  });
});

describe("mode and preview", () => {
  it("switches modes and preserves preview values", () => {
    useEditorStore.setState({
      source: { name: "a.pdf", bytes: new Uint8Array([1]) },
      fields: [field({ id: "t1", name: "Text1", origin: "editor", type: "text" })],
      previewValues: { t1: "hello" },
      mode: "design",
    });

    useEditorStore.getState().setMode("preview");
    expect(useEditorStore.getState().mode).toBe("preview");
    expect(useEditorStore.getState().tool).toBe("select");

    useEditorStore.getState().setPreviewValue("t1", "world");
    expect(useEditorStore.getState().previewValues.t1).toBe("world");

    useEditorStore.getState().setMode("design");
    expect(useEditorStore.getState().previewValues.t1).toBe("world");
  });

  it("preview edits do not mark design dirty", () => {
    useEditorStore.setState({ dirty: false });
    useEditorStore.getState().setPreviewValue("t1", "x");
    expect(useEditorStore.getState().dirty).toBe(false);
  });

  it("clears barcode source when linked field is removed", () => {
    const text = field({ id: "t1", name: "Text1", origin: "editor", type: "text" });
    const qr = field({ id: "b1", name: "Barcode1", origin: "editor", type: "barcode", sourceFieldId: "t1" });
    useEditorStore.setState({ fields: [text, qr], previewValues: { t1: "abc" } });

    useEditorStore.getState().removeField("t1");
    const after = useEditorStore.getState();
    expect(after.fields.find((f) => f.id === "b1")?.sourceFieldId).toBeUndefined();
    expect(after.previewValues.t1).toBeUndefined();
  });

  it("marks dirty on design mutations and clears on markSaved", () => {
    useEditorStore.getState().addTextField(0, { x: 0.1, y: 0.1, w: 0.2, h: 0.05 });
    expect(useEditorStore.getState().dirty).toBe(true);
    useEditorStore.getState().markSaved();
    expect(useEditorStore.getState().dirty).toBe(false);
  });
});

describe("barcode and preview/project state", () => {
  it("adds barcode field and clears link when source removed", () => {
    const store = useEditorStore.getState();
    store.addTextField(0, { x: 0.1, y: 0.1, w: 0.2, h: 0.05 });
    const text = useEditorStore.getState().fields[0]!;
    store.addBarcodeField(0, { x: 0.2, y: 0.2, w: 0.2, h: 0.2 });
    const barcode = useEditorStore.getState().fields.find((f) => f.type === "barcode")!;
    expect(barcode.barcodeFormat).toBe("qr");
    store.updateField(barcode.id, { sourceFieldId: text.id, barcodeFormat: "code128" });
    expect(useEditorStore.getState().fields.find((f) => f.id === barcode.id)?.sourceFieldId).toBe(text.id);
    expect(useEditorStore.getState().fields.find((f) => f.id === barcode.id)?.barcodeFormat).toBe("code128");

    store.removeField(text.id);
    expect(useEditorStore.getState().fields.find((f) => f.id === barcode.id)?.sourceFieldId).toBeUndefined();
    expect(useEditorStore.getState().previewValues[text.id]).toBeUndefined();
  });

  it("tracks preview values and mode", () => {
    const store = useEditorStore.getState();
    store.addTextField(0, { x: 0.1, y: 0.1, w: 0.2, h: 0.05 });
    const text = useEditorStore.getState().fields[0]!;
    store.setMode("preview");
    expect(useEditorStore.getState().mode).toBe("preview");
    expect(useEditorStore.getState().tool).toBe("select");
    store.setPreviewValue(text.id, "hello");
    expect(useEditorStore.getState().previewValues[text.id]).toBe("hello");
    store.setMode("design");
    expect(useEditorStore.getState().mode).toBe("design");
  });

  it("applies project state and marks clean", () => {
    const store = useEditorStore.getState();
    store.addTextField(0, { x: 0.1, y: 0.1, w: 0.2, h: 0.05 });
    expect(useEditorStore.getState().dirty).toBe(true);
    const loaded: Field[] = [
      field({ id: "x", name: "Name", origin: "editor", defaultValue: "v" }),
      field({ id: "q", name: "QR", origin: "editor", type: "barcode", sourceFieldId: "x" }),
    ];
    store.applyProjectState(loaded, { 0: { backgroundColor: "#abcdef" } });
    const state = useEditorStore.getState();
    expect(state.fields).toEqual(loaded);
    expect(state.pageStyles[0]?.backgroundColor).toBe("#abcdef");
    expect(state.dirty).toBe(false);
    expect(state.past).toEqual([]);
    expect(state.previewValues.x).toBe("v");
    expect(state.previewValues.q).toBeUndefined();
  });
});

describe("keyboard nudging", () => {
  const page = {
    index: 0,
    width: 612,
    height: 792,
    crop: { x: 0, y: 0, width: 612, height: 792 },
    rotation: 0 as const,
  };

  it("moves an editor field by the normalized delta", () => {
    const editor = field({ id: "field-1", name: "text_1", origin: "editor" });
    useEditorStore.setState({ fields: [editor], pages: [page], selectedId: editor.id });

    useEditorStore.getState().nudgeField(editor.id, 1 / page.width, -2 / page.height);

    const updated = useEditorStore.getState().fields[0]!;
    expect(updated.rect.x).toBeCloseTo(editor.rect.x + 1 / page.width, 6);
    expect(updated.rect.y).toBeCloseTo(editor.rect.y - 2 / page.height, 6);
    expect(updated.rect.w).toBeCloseTo(editor.rect.w, 6);
    expect(updated.rect.h).toBeCloseTo(editor.rect.h, 6);
    expect(useEditorStore.getState().dirty).toBe(true);
    expect(useEditorStore.getState().past).toHaveLength(1);
  });

  it("clamps nudges inside the page", () => {
    const editor = field({
      id: "field-1",
      name: "text_1",
      origin: "editor",
      rect: { x: 0.85, y: 0.1, w: 0.1, h: 0.05 },
    });
    useEditorStore.setState({ fields: [editor], pages: [page] });

    useEditorStore.getState().nudgeField(editor.id, 0.5, -5);

    const rect = useEditorStore.getState().fields[0]!.rect;
    expect(rect.x).toBeCloseTo(1 - rect.w, 6);
    expect(rect.y).toBeCloseTo(0, 6);
  });

  it("ignores source fields, unknown ids, and zero deltas", () => {
    const source = field({
      id: "src-1",
      name: "Existing",
      origin: "source",
      sourceName: "Existing",
      sourceFieldIndex: 0,
    });
    useEditorStore.setState({ fields: [source], pages: [page], dirty: false });

    const store = useEditorStore.getState();
    store.nudgeField(source.id, 0.1, 0.1);
    store.nudgeField("missing", 0.1, 0.1);
    store.nudgeField("src-1", 0, 0);

    const state = useEditorStore.getState();
    expect(state.fields[0]!.rect).toEqual(source.rect);
    expect(state.dirty).toBe(false);
    expect(state.past).toEqual([]);
  });

  it("collapses consecutive nudges inside one history gesture", () => {
    const editor = field({ id: "field-1", name: "text_1", origin: "editor" });
    useEditorStore.setState({ fields: [editor], pages: [page], selectedId: editor.id });
    const store = useEditorStore.getState();

    store.beginHistoryGesture();
    store.nudgeField(editor.id, 0.01, 0);
    store.nudgeField(editor.id, 0.01, 0);
    store.nudgeField(editor.id, 0, 0.01);
    store.endHistoryGesture();

    expect(useEditorStore.getState().past).toHaveLength(1);
    expect(useEditorStore.getState().fields[0]!.rect.x).toBeCloseTo(0.12, 6);

    useEditorStore.getState().undo();
    expect(useEditorStore.getState().fields[0]!.rect).toEqual(editor.rect);
  });

  it("flushes a pending nudge gesture before undoing", () => {
    const editor = field({ id: "field-1", name: "text_1", origin: "editor" });
    useEditorStore.setState({ fields: [editor], pages: [page], selectedId: editor.id });
    const store = useEditorStore.getState();

    store.beginHistoryGesture();
    store.nudgeField(editor.id, 0.02, 0);
    // The coalescing timer has not fired yet.
    expect(useEditorStore.getState().past).toEqual([]);

    useEditorStore.getState().undo();

    const state = useEditorStore.getState();
    expect(state.gestureSnapshot).toBeNull();
    expect(state.fields[0]!.rect).toEqual(editor.rect);
    expect(state.past).toEqual([]);
    expect(state.future).toHaveLength(1);
  });
});
