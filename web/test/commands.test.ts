import { beforeEach, describe, expect, it } from "vitest";
import { executeCommand } from "../src/editor/commands";
import { useEditorStore } from "../src/editor/store";

describe("commands", () => {
  beforeEach(() => {
    useEditorStore.setState({
      source: { name: "test.pdf", bytes: new Uint8Array([1, 2, 3]) },
      doc: {} as never,
      pages: [
        { index: 0, width: 612, height: 792, rotation: 0, crop: { x: 0, y: 0, width: 612, height: 792 } },
      ],
      fields: [
        {
          id: "f1",
          name: "first_name",
          type: "text",
          origin: "editor",
          page: 0,
          rect: { x: 0.1, y: 0.1, w: 0.2, h: 0.03 },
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
          defaultValue: "",
        },
      ],
      sourceFieldNames: [],
      selectedId: null,
      selectedPage: 0,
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
      previewValues: { f1: "" },
    });
  });

  it("document_status returns snapshot", async () => {
    const res = await executeCommand("document_status");
    expect(res.ok).toBe(true);
    if (res.ok) {
      const data = res.data as { open: boolean; fields: Array<{ name: string }> };
      expect(data.open).toBe(true);
      expect(data.fields[0]?.name).toBe("first_name");
    }
  });

  it("mode_set changes mode", async () => {
    const res = await executeCommand("mode_set", { mode: "preview" });
    expect(res.ok).toBe(true);
    expect(useEditorStore.getState().mode).toBe("preview");
  });

  it("field_fill_many fills by name and reports missing", async () => {
    const res = await executeCommand("field_fill_many", { values: { first_name: "Alice", missing: "x" } });
    expect(res.ok).toBe(true);
    if (res.ok) {
      const data = res.data as { filledCount: number; missing: string[] };
      expect(data.filledCount).toBe(1);
      expect(data.missing).toEqual(["missing"]);
    }
    expect(useEditorStore.getState().previewValues.f1).toBe("Alice");
  });
});
