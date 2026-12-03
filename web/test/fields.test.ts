import { describe, expect, it } from "vitest";
import { defaultTextField } from "../src/editor/fields";

describe("defaultTextField", () => {
  it("creates text fields with no border and editable colors", () => {
    const field = defaultTextField(0, { x: 0.1, y: 0.2, w: 0.3, h: 0.05 }, []);

    expect(field).toMatchObject({
      type: "text",
      page: 0,
      borderWidth: 0,
      borderColor: "#808080",
      backgroundColor: "#ffffff",
      textColor: "#000000",
    });
  });

  it("picks a unique name based on existing fields", () => {
    const first = defaultTextField(0, { x: 0, y: 0, w: 0.1, h: 0.1 }, []);
    const field = defaultTextField(0, { x: 0, y: 0, w: 0.1, h: 0.1 }, [first]);

    expect(field.name).not.toBe(first.name);
  });

  it("avoids names reserved by non-imported source widgets", () => {
    const field = defaultTextField(0, { x: 0, y: 0, w: 0.1, h: 0.1 }, [], ["text_1"]);

    expect(field.name).toBe("text_1_2");
  });
});
