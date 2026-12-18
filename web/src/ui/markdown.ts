// Small dependency-free Markdown -> HTML renderer.
// Escapes HTML first, then applies markdown transforms. Supports tables.

function escapeHtml(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function sanitizeUrl(url: string): string {
  const u = url.trim().replace(/&amp;/g, "&");
  if (/^(https?:|mailto:)/i.test(u)) return escapeHtml(u);
  return "#";
}

function inline(src: string): string {
  let s = src;
  const codes: string[] = [];
  s = s.replace(/`([^`]+)`/g, (_m, code: string) => {
    const i = codes.length;
    codes.push(code);
    return `\x00C${i}\x00`;
  });
  s = s.replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (_m, label: string, url: string) => {
    return `<a href="${sanitizeUrl(url)}" target="_blank" rel="noreferrer noopener">${label}</a>`;
  });
  s = s.replace(/(^|[\s(])(https?:\/\/[^\s<)]+)/g, (_m, pre: string, url: string) => {
    return `${pre}<a href="${sanitizeUrl(url)}" target="_blank" rel="noreferrer noopener">${url}</a>`;
  });
  s = s.replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>");
  s = s.replace(/__([^_]+)__/g, "<strong>$1</strong>");
  s = s.replace(/(^|[^*\w])\*([^*\n]+)\*/g, "$1<em>$2</em>");
  s = s.replace(/(^|[^_\w])_([^_\n]+)_/g, "$1<em>$2</em>");
  s = s.replace(/~~([^~]+)~~/g, "<del>$1</del>");
  // eslint-disable-next-line no-control-regex -- placeholder uses NUL sentinel
  s = s.replace(/\x00C(\d+)\x00/g, (_m, i: string) => {
    return `<code class="md-inline">${codes[Number(i)] ?? ""}</code>`;
  });
  return s;
}

function splitRow(line: string): string[] {
  let s = line.trim();
  if (s.startsWith("|")) s = s.slice(1);
  if (s.endsWith("|")) s = s.slice(0, -1);
  const cells: string[] = [];
  let cur = "";
  for (let i = 0; i < s.length; i += 1) {
    const ch = s[i];
    if (ch === "\\" && s[i + 1] === "|") {
      cur += "|";
      i += 1;
    } else if (ch === "|") {
      cells.push(cur);
      cur = "";
    } else {
      cur += ch;
    }
  }
  cells.push(cur);
  return cells.map((c) => c.trim());
}

function aligns(line: string): string[] | null {
  const cells = splitRow(line);
  const out: string[] = [];
  for (const cell of cells) {
    if (!/^:?-+:?$/.test(cell)) return null;
    const left = cell.startsWith(":");
    const right = cell.endsWith(":");
    out.push(left && right ? "center" : right ? "right" : left ? "left" : "");
  }
  return out.length > 0 ? out : null;
}

function tableAt(lines: string[], i: number): { html: string; next: number } | null {
  const line = lines[i] ?? "";
  const nextLine = lines[i + 1] ?? "";
  if (i + 1 >= lines.length || !line.includes("|")) return null;
  const align = aligns(nextLine);
  if (!align) return null;
  const header = splitRow(line);
  if (header.length !== align.length) return null;
  let n = i + 2;
  const body: string[][] = [];
  while (n < lines.length) {
    const rowLine = lines[n] ?? "";
    if (rowLine.trim() === "" || !rowLine.includes("|")) break;
    body.push(splitRow(rowLine));
    n += 1;
  }
  const th = header
    .map((c, k) => {
      const a = align[k] ? ` style="text-align:${align[k]}"` : "";
      return `<th${a}>${inline(c)}</th>`;
    })
    .join("");
  const rows = body
    .map((r) => {
      let tds = "";
      for (let k = 0; k < align.length; k += 1) {
        const a = align[k] ? ` style="text-align:${align[k]}"` : "";
        tds += `<td${a}>${inline(r[k] ?? "")}</td>`;
      }
      return `<tr>${tds}</tr>`;
    })
    .join("");
  return {
    html: `<div class="md-table-wrap"><table class="md-table"><thead><tr>${th}</tr></thead><tbody>${rows}</tbody></table></div>`,
    next: n,
  };
}

function isBlockStart(line: string): boolean {
  // eslint-disable-next-line no-control-regex -- placeholder uses NUL sentinel
  return /^\s*(#{1,6}\s|&gt;|([-*+]|\d+\.)\s|```|\|)/.test(line) || /^\x00B\d+\x00$/.test(line.trim());
}

function renderBlocks(lines: string[], fences: Array<{ lang: string; code: string }>): string {
  let html = "";
  let i = 0;
  while (i < lines.length) {
    const line = lines[i] ?? "";
    // eslint-disable-next-line no-control-regex -- placeholder uses NUL sentinel
    const fence = /^\x00B(\d+)\x00$/.exec(line.trim());
    if (fence) {
      const b = fences[Number(fence[1])];
      if (b) {
        const lang = b.lang ? ` data-lang="${escapeHtml(b.lang)}"` : "";
        const label = escapeHtml(b.lang || "text");
        html += `<div class="md-code"><div class="md-code-lang">${label}</div><pre><code${lang}>${escapeHtml(b.code)}</code></pre></div>`;
      }
      i += 1;
      continue;
    }
    if (/^\s*$/.test(line)) {
      i += 1;
      continue;
    }
    const table = tableAt(lines, i);
    if (table) {
      html += table.html;
      i = table.next;
      continue;
    }
    const heading = /^(#{1,6})\s+(.*)$/.exec(line);
    if (heading) {
      const level = Math.min((heading[1] ?? "#").length, 6);
      html += `<h${level}>${inline((heading[2] ?? "").trim())}</h${level}>`;
      i += 1;
      continue;
    }
    if (/^\s*([-*_])\1{2,}\s*$/.test(line)) {
      html += "<hr>";
      i += 1;
      continue;
    }
    if (/^\s*&gt;/.test(line)) {
      const quote: string[] = [];
      while (i < lines.length && /^\s*&gt;/.test(lines[i] ?? "")) {
        quote.push((lines[i] ?? "").replace(/^\s*&gt;\s?/, ""));
        i += 1;
      }
      html += `<blockquote>${renderBlocks(quote, fences)}</blockquote>`;
      continue;
    }
    if (/^\s*([-*+]|\d+\.)\s+/.test(line)) {
      const ordered = /^\s*\d+\./.test(line);
      const items: string[] = [];
      while (i < lines.length && /^\s*([-*+]|\d+\.)\s+/.test(lines[i] ?? "")) {
        items.push((lines[i] ?? "").replace(/^\s*([-*+]|\d+\.)\s+/, ""));
        i += 1;
      }
      const tag = ordered ? "ol" : "ul";
      html += `<${tag}>${items.map((it) => `<li>${inline(it)}</li>`).join("")}</${tag}>`;
      continue;
    }
    const para: string[] = [line];
    i += 1;
    while (i < lines.length && !/^\s*$/.test(lines[i] ?? "") && !isBlockStart(lines[i] ?? "")) {
      para.push(lines[i] ?? "");
      i += 1;
    }
    html += `<p>${inline(para.join("\n").replace(/\n/g, "<br>"))}</p>`;
  }
  return html;
}

export function renderMarkdown(markdown: string): string {
  const fences: Array<{ lang: string; code: string }> = [];
  const src = (markdown || "").replace(/```([^\n]*)\n?([\s\S]*?)```/g, (_m, lang: string, code: string) => {
    const i = fences.length;
    fences.push({ lang: String(lang || "").trim(), code: code.replace(/\n$/, "") });
    return `\n\x00B${i}\x00\n`;
  });
  const escaped = escapeHtml(src);
  return renderBlocks(escaped.split(/\r?\n/), fences);
}
