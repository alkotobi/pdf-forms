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
