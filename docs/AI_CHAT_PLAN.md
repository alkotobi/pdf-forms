# AI chat + document tools plan

Status: implemented (MVP, 2026-03-12). Scope follows `AGENTS.md` (local-first, no
network fetches from UI, no eval/remote code, no new license-changing deps
without approval).

Implemented: command registry (`web/src/editor/commands.ts`) + web tool bridge;
Go control API (`internal/controlapi`, local bearer token) + `pdf-forms mcp`
stdio server; runtime AI rules `~/.pdf-forms/ai/AGENTS.md` (create/load/append);
chat injects rules + MCP config (`OPENCODE_CONFIG_CONTENT`) for opencode;
stdlib `.xlsx` reader (`internal/excelreader`), mapping suggest, batch
preview/fill/save; controlled Python tool workspace (`~/.pdf-forms/ai/tools`).

## Goal

Add an AI assistant that can manipulate the open PDF document through explicit
tools. Parity rule: every GUI action the user can trigger has an equivalent AI
tool/command; AI never edits state by hidden side channels.

User asks covered:
- AI can see open document on screen (structured snapshot + optional page image).
- AI can modify document properties (document/page/field properties).
- AI can fill fields and save as PDF.
- AI can read Excel files, ask field mapping, then batch fill + batch save.
- AI has `AGENTS.md` rules file: create if missing on load; save user rules.
- AI can create Python tools to achieve objectives (controlled, local).

## Current baseline (already landed)

- Desktop chat panel (`web/src/ui/ChatPanel.tsx`) talks to local `opencode` via
  native bridge (`internal/aichat`, `internal/opencode`, `chatSend/Abort/Models`).
- No PDF/document tools exposed to AI yet; AI has only opencode's own tools.

## Architecture

```text
React UI (zustand store)  <->  command/tool registry (web)
        ^                                   ^
        | native bridge events/requests     | tool results
        v                                   |
Go shell (native dialogs/fs/chat) <-> local control API (127.0.0.1, token)
                                           ^
                                           | stdio MCP proxy
                                   pdf-forms mcp  <-> opencode (chat)
```

Rules:
- Web store remains source of truth for document/fields/page styles/preview.
- GUI buttons call command ids; AI tools call same command ids.
- Go owns privileged/local work: file pick/save, Excel read, batch output paths,
  Python tool execution, AI rules file.
- Control API local-only, random port, bearer token, JSON schema-validated.
- No PDF JS execution, no remote code, no arbitrary shell from model text.

## Runtime AI rules file (`AGENTS.md`)

Requirement: "AI must has agents.md if not exists create it on loading, use this
agents.md save user rools."

Plan:
- On app load, ensure runtime file exists:
  `~/.pdf-forms/ai/AGENTS.md` (or app data dir; gitignored, never in repo).
- Template sections:
  - `# AI Rules` (fixed)
  - `## User rules` (AI/user-editable, append-only by default)
  - `## Notes` (optional)
- Load file into chat system instruction for every opencode run.
- Tool `ai_rules_read` / `ai_rules_append_user_rule` (append with timestamp; no
  silent overwrite of fixed sections).
- Repo `AGENTS.md` remains developer/project rules; runtime file is user rules.

## Tool catalog (GUI parity)

Each tool returns structured JSON `{ok,data|error}`; mutating tools include
`changed` summary.

### Document / view
| Tool | GUI equivalent | Notes |
|---|---|---|
| `document_status` | toolbar/doc stats | open?, name, pages, fields, mode, dirty, zoom, selected ids |
| `document_snapshot` | screen state | pages meta, fields, pageStyles summary, previewValues, selection; optional base64/png per page render for "see on screen" |
| `document_open_pdf` | Open PDF | native picker or path arg (path only from allowed roots) |
| `document_new_blank` | New PDF | US Letter default |
| `document_open_project` | Open Project | .pdfproj.json |
| `document_save_project` | Save Project | native save/path |
| `document_export_pdf` | Export PDF | AcroForm export |
| `document_export_filled_pdf` | Save PDF (preview) | flattened filled export |
| `document_print` | Print | native print |
| `mode_set` | Design/Preview | `design`/`preview` |
| `zoom_set` / `zoom_fit` | zoom controls/Fit | |

### Pages / properties
| Tool | GUI equivalent | Notes |
|---|---|---|
| `page_list` | pages | index, width/height, rotation, crop |
| `page_select` | click page | |
| `page_set_background_color` | inspector | validates #rrggbb |
| `page_set_background_image` | inspector | local PNG/JPEG path/bytes |
| `page_reset_background` | inspector | |

### Fields
| Tool | GUI equivalent | Notes |
|---|---|---|
| `field_list` | overlay/inspector | includes source/editor origin |
| `field_select` | click field | |
| `field_add_text` | Text tool + drag | page + normalized rect |
| `field_add_barcode` | Barcode tool + drag | page + normalized rect |
| `field_update` | inspector edits | name/type/flags/font/colors/value/sourceFieldId/barcodeFormat |
| `field_rename` | name input | unique-name enforcement |
| `field_delete` | Delete key/button | editor fields; source deletion remains blocked unless roadmap allows |
| `field_copy/paste/duplicate` | Copy/Paste/Duplicate | |
| `field_nudge` | arrow keys | dx/dy points |
| `field_set_preview_value` | Preview input | fill text values |
| `field_fill_many` | bulk fill | map `{fieldName|id: value}`; report missing/ambiguous |

All mutating field/page tools go through store actions so undo/dirty rules match
GUI (one history step per tool call; batch uses one gesture).

## Excel / mapping / batch

### Read Excel
- New Go package `internal/excel` using `excelize` (already approved pattern in
  repo `office-tool`; confirm dependency approval before add).
- Tool `excel_read`:
  - input: path, sheet (name/index), header row, max rows.
  - output: columns, sample rows, row count.
- Limits: local file only, size cap, row cap, no formulas executed beyond read.

### Mapping
- Tool `mapping_suggest` (deterministic): normalize headers/field names; score
  exact/casefold/trim/punctuation/token overlap; return candidates + confidence.
- Tool `mapping_confirm`: AI presents mapping table to user in chat; user edits.
  (UI renders as normal markdown table; no extra dependency.)
- Mapping schema:
```json
{"source":{"path":"...xlsx","sheet":"Sheet1","keyColumn":"Email"},
 "targets":[{"column":"Email","field":"email","transform":"trim"}],
 "output":{"dir":"...","nameTemplate":"{Email}.pdf","mode":"filled"}}
```

### Batch fill/save
- Tool `batch_preview`: resolve mapping, show first N rendered rows, unresolved
  fields/columns.
- Tool `batch_fill_save`:
  - for each row: apply field values -> export filled PDF (or project) -> save.
  - never overwrite unless `overwrite:true`.
  - returns per-row result `{row,output,ok,error}`.
- Runs in Go worker; emits progress events (`pdfForms.batch`) for UI.
- V1 batch uses text/multiline values only; barcode fields derive from linked
  source field values already supported.

## Python tools (controlled)

Requirement: "ai can create python tools in order acheave it objectives".

Plan:
- Workspace: `~/.pdf-forms/ai/tools/` (created on load).
- Tools:
  - `python_tool_list`
  - `python_tool_write` (only under tools dir, `.py`, size cap)
  - `python_tool_run` (python3, args JSON, cwd tools dir, timeout, env allowlist,
    stdout/stderr cap)
- Safety:
  - no shell=true; argv array only.
  - default no network instruction in AGENTS template; enforce timeout/size.
  - print execution log in chat; user sees command before/while running.
  - optional allowlist for readable/writable paths passed by app.
- Use for custom transforms/mappings not built in; not required for normal batch.

## Exposing tools to opencode

Phased:
1. **In-app tool bridge (MVP):** chat parses/handles tool calls via app-owned
   protocol (`tool.call` events) and executes against command registry. Works
   without external MCP dependency.
2. **MCP stdio server:** `pdf-forms mcp` exposes same tool catalog over MCP for
   opencode/other agents. Reuse command registry.
3. **opencode wiring:** launch opencode with MCP config pointing to pdf-forms
   MCP endpoint/command; include runtime AGENTS.md as system instruction.

MVP can ship with (1) while (2) adds ecosystem compatibility.

## Implementation phases

### P0 - command registry + parity
- Add `web/src/editor/commands.ts` (ids, args, result types).
- Route Toolbar/App actions through commands.
- Add tests for command reducers/store actions.

### P1 - app control API + snapshots
- Go local control API + token.
- Web bridge handlers for `tool.list`, `tool.call`, `tool.snapshot`.
- Snapshot includes document/pages/fields/selection/mode/preview values.
- Optional page render capture for "see on screen".

### P2 - AI tool execution in chat
- Extend chat protocol for tool requests/results.
- Show tool calls in chat transcript (name, args summary, result/error).
- Add runtime `~/.pdf-forms/ai/AGENTS.md` create/load/update.

### P3 - fill/save/batch
- `field_fill_many`, `document_export_filled_pdf` path output.
- Excel reader (`internal/excel`) + mapping suggest/confirm + batch preview/run.
- Progress UI and per-row report.

### P4 - Python tools / MCP
- Controlled python tool workspace + run/write/list.
- `pdf-forms mcp` stdio server (same registry).
- opencode MCP config wiring.

## Security / limits

- Local-only control API; bearer token; random port; no CORS wildcard.
- Validate all tool args (schema, bounds, path policy).
- File paths: native dialogs by default; explicit paths restricted to user-chosen
  roots / temp export dirs.
- Caps: PDF/image/project sizes already bounded; add Excel row/size caps,
  snapshot size cap, python stdout/time caps.
- No `eval`, no remote code, no network fetch from UI.
- Never log secrets, file contents, or full PDF bytes.

## Tests

- Unit: command registry, arg validation, mapping scorer, batch planner,
  AGENTS.md create/append (temp dir), python runner guards.
- Store tests: field fill many, mode/set/zoom commands, undo/dirty behavior.
- Go tests: control API auth, excel reader caps, python runner timeout/path
  guard, AGENTS bootstrap.
- E2E: open PDF -> AI tool fills field -> save filled PDF; batch preview from
  fixture xlsx (small generated fixture).
- Run: `make web-check`, `make go-check`, `make size`; `make e2e` for UI flows.

## Open decisions (need confirmation)

- Runtime AGENTS path: `~/.pdf-forms/ai/AGENTS.md` (global) vs per-project file.
- Excel dependency: add `excelize` in Go now, or first version via python tool.
- Tool transport MVP: in-app bridge protocol vs MCP-first.
- "See document on screen": structured snapshot only vs also rendered page PNG.
- Source-field deletion/move: still blocked by AGENTS M6 unless explicitly
  approved.
