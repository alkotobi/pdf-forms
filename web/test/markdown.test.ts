import { describe, expect, it } from "vitest";
import { renderMarkdown } from "../src/ui/markdown";

describe("renderMarkdown", () => {
  it("renders headings paragraphs and inline styles", () => {
    const html = renderMarkdown("# Title\n\nHello **bold** and *it*.");
    expect(html).toContain("<h1>Title</h1>");
    expect(html).toContain("<strong>bold</strong>");
    expect(html).toContain("<em>it</em>");
  });

  it("renders GFM tables", () => {
    const md = "| Name | Qty |\n| --- | ---: |\n| Apple | 2 |\n| Pear | 10 |";
    const html = renderMarkdown(md);
    expect(html).toContain("<table");
    expect(html).toContain("<th>Name</th>");
    expect(html).toContain('<td style="text-align:right">10</td>');
    expect(html).toContain("<td>Apple</td>");
  });

  it("escapes HTML and keeps code fences literal", () => {
    const html = renderMarkdown("```\n<script>alert(1)</script>\n```\n\n<p>hi</p>");
    expect(html).toContain("&lt;script&gt;alert(1)&lt;/script&gt;");
    expect(html).not.toContain("<script>alert(1)</script>");
    expect(html).toContain("&lt;p&gt;hi&lt;/p&gt;");
  });

  it("renders lists and links", () => {
    const html = renderMarkdown("- one\n- two\n\n[go](https://example.com)");
    expect(html).toContain("<ul>");
    expect(html).toContain("<li>one</li>");
    expect(html).toContain('href="https://example.com"');
  });
});
