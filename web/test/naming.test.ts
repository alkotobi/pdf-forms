import { describe, expect, it } from "vitest";
import { sanitizeFieldName, uniqueFieldName } from "../src/editor/naming";

describe("sanitizeFieldName", () => {
  it("replaces whitespace and punctuation", () => {
    expect(sanitizeFieldName("  First name ")).toBe("First_name");
    expect(sanitizeFieldName("a.b/c:d")).toBe("a_b_c_d");
  });

  it("keeps letters, numbers, underscores, and dashes", () => {
    expect(sanitizeFieldName("order_id-42")).toBe("order_id-42");
    expect(sanitizeFieldName("اسم")).toBe("اسم");
  });

  it("falls back to a usable name", () => {
    expect(sanitizeFieldName("  ")).toBe("field");
    expect(sanitizeFieldName("!!!")).toBe("field");
  });
});

describe("uniqueFieldName", () => {
  it("returns the base name when unused", () => {
    expect(uniqueFieldName("name", [])).toBe("name");
  });

  it("appends a suffix when the name exists", () => {
    expect(uniqueFieldName("name", ["name"])).toBe("name_2");
    expect(uniqueFieldName("name", ["name", "name_2"])).toBe("name_3");
  });

  it("sanitizes before checking", () => {
    expect(uniqueFieldName("First name", ["First_name"])).toBe("First_name_2");
  });
});
