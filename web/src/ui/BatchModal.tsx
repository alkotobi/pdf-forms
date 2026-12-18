import { useMemo, useState } from "react";
import { useEditorStore } from "../editor/store";
import {
  batchExcelRead,
  batchFillSaveRun,
  batchMappingSuggest,
  batchPreviewRun,
  isNativeView,
  pickOutputFolder,
  pickXlsxPath,
} from "../platform/bridge";

interface Props {
  open: boolean;
  onClose: () => void;
}

type MappingRow = { column: string; field: string; transform: string };

export function BatchModal({ open, onClose }: Props) {
  const fields = useEditorStore((s) => s.fields);
  const textFields = useMemo(
    () => fields.filter((f) => f.type === "text" || f.type === "multiline"),
    [fields],
  );

  const [xlsxPath, setXlsxPath] = useState("");
  const [sheet, setSheet] = useState("");
  const [sheets, setSheets] = useState<string[]>([]);
  const [headerRow, setHeaderRow] = useState(1);
  const [columns, setColumns] = useState<string[]>([]);
  const [rowsCount, setRowsCount] = useState<number>(0);
  const [mapping, setMapping] = useState<MappingRow[]>([]);
  const [preview, setPreview] = useState<unknown>(null);
  const [outputDir, setOutputDir] = useState("");
  const [nameTemplate, setNameTemplate] = useState("{row}.pdf");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<unknown>(null);

  if (!open) return null;

  async function loadExcel(path: string, hdr: number, nextSheet?: string) {
    setBusy(true);
    setError(null);
    setResult(null);
    try {
      const data = (await batchExcelRead({ path, headerRow: hdr, sheet: nextSheet ?? sheet, maxRows: 200 })) as {
        sheets?: string[]; sheet?: string; columns?: string[]; rowCount?: number;
      };
      setXlsxPath(path);
      setSheets(data.sheets ?? []);
      setSheet(data.sheet ?? "");
      setColumns(data.columns ?? []);
      setRowsCount(data.rowCount ?? 0);
      // Build mapping rows for each column (default empty field)
      const cols: string[] = data.columns ?? [];
      setMapping((prev) => {
        const byCol = new Map(prev.map((m) => [m.column, m]));
        return cols.map((c) => byCol.get(c) ?? { column: c, field: "", transform: "trim" });
      });
      setPreview(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }

  async function onPickExcel() {
    setError(null);
    try {
      const picked = await pickXlsxPath();
      if (!picked) return;
      await loadExcel(picked.path, headerRow);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  }

  async function onReload() {
    if (!xlsxPath) return;
    await loadExcel(xlsxPath, headerRow, sheet);
  }

  async function onSuggest() {
    if (columns.length === 0) return;
    setBusy(true);
    setError(null);
    try {
      const data = (await batchMappingSuggest({
        columns,
        fields: textFields.map((f) => f.name),
      })) as { mapping?: Array<{ column: string; field: string }> };
      const suggested: Array<{ column: string; field: string }> = data.mapping ?? [];
      const byCol = new Map(suggested.map((m) => [m.column, m.field]));
      setMapping((prev) => prev.map((m) => ({ ...m, field: byCol.get(m.column) ?? m.field })));
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }

  function updateMapping(index: number, patch: Partial<MappingRow>) {
    setMapping((prev) => prev.map((m, i) => (i === index ? { ...m, ...patch } : m)));
  }

  function targets() {
    return mapping
      .filter((m) => m.column && m.field)
      .map((m) => ({ column: m.column, field: m.field, transform: m.transform || "trim" }));
  }

  async function onPreview() {
    if (!xlsxPath) return;
    setBusy(true);
    setError(null);
    try {
      const data = await batchPreviewRun({
        source: { path: xlsxPath, sheet, headerRow, maxRows: 200 },
        targets: targets(),
        output: { dir: outputDir || ".", nameTemplate },
        limit: 10,
      });
      setPreview(data as unknown);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }

  async function onPickOutputDir() {
    setError(null);
    try {
      const picked = await pickOutputFolder();
      if (!picked) return;
      setOutputDir(picked.path);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  }

  async function onRun() {
    if (!xlsxPath) return;
    if (!outputDir) {
      setError("Pick an output folder first.");
      return;
    }
    const t = targets();
    if (t.length === 0) {
      setError("No mapped columns. Map at least one column to a field.");
      return;
    }
    setBusy(true);
    setError(null);
    setResult(null);
    try {
      const data = await batchFillSaveRun({
        source: { path: xlsxPath, sheet, headerRow, maxRows: 5000 },
        targets: t,
        output: { dir: outputDir, nameTemplate, overwrite: false, mode: "filled" },
      });
      setResult(data as unknown);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="modal-backdrop" role="dialog" aria-modal="true" data-testid="batch-modal">
      <div className="modal batch-modal">
        <div className="modal-header">
          <h2>Batch Fill from Excel</h2>
          <button type="button" className="button icon" onClick={onClose} aria-label="Close">×</button>
        </div>

        {!isNativeView() ? (
          <p className="muted">Batch fill is available in the desktop app.</p>
        ) : null}

        <div className="batch-grid">
          <label className="field">
            <span>Excel file</span>
            <div className="batch-row">
              <input value={xlsxPath} readOnly placeholder="Pick .xlsx" data-testid="batch-xlsx-path" />
              <button type="button" className="button" onClick={() => void onPickExcel()} disabled={busy}>Pick…</button>
            </div>
          </label>

          <label className="field batch-small">
            <span>Header row</span>
            <input
              type="number"
              min={1}
              value={headerRow}
              onChange={(e) => setHeaderRow(Math.max(1, Number(e.target.value) || 1))}
              data-testid="batch-header-row"
            />
          </label>

          <label className="field batch-small">
            <span>Sheet</span>
            <select value={sheet} onChange={(e) => setSheet(e.target.value)} data-testid="batch-sheet">
              {sheets.length === 0 ? <option value="">(default)</option> : null}
              {sheets.map((s) => (
                <option key={s} value={s}>{s}</option>
              ))}
            </select>
          </label>

          <div className="field batch-actions-inline">
            <span>&nbsp;</span>
            <button type="button" className="button" onClick={() => void onReload()} disabled={busy || !xlsxPath} data-testid="batch-reload">
              Load columns
            </button>
          </div>
        </div>

        <div className="batch-meta muted">
          {columns.length > 0 ? `${columns.length} columns, ${rowsCount} data rows` : "No Excel loaded."}
        </div>

        {columns.length > 0 ? (
          <>
            <div className="batch-mapping-head">
              <strong>Mapping (confirm before batch save)</strong>
              <div className="batch-row">
                <button type="button" className="button" onClick={() => void onSuggest()} disabled={busy} data-testid="batch-suggest">
                  Suggest mapping
                </button>
              </div>
            </div>
            <div className="batch-table-wrap">
              <table className="batch-table" data-testid="batch-mapping-table">
                <thead>
                  <tr><th>Excel column</th><th>PDF field</th><th>Transform</th></tr>
                </thead>
                <tbody>
                  {mapping.map((m, i) => (
                    <tr key={m.column}>
                      <td className="batch-col-name">{m.column}</td>
                      <td>
                        <select
                          value={m.field}
                          onChange={(e) => updateMapping(i, { field: e.target.value })}
                          data-testid={`batch-map-field-${i}`}
                        >
                          <option value="">(skip)</option>
                          {textFields.map((f) => (
                            <option key={f.id} value={f.name}>{f.name}</option>
                          ))}
                        </select>
                      </td>
                      <td>
                        <select value={m.transform} onChange={(e) => updateMapping(i, { transform: e.target.value })}>
                          <option value="trim">trim</option>
                          <option value="upper">upper</option>
                          <option value="lower">lower</option>
                        </select>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        ) : null}

        <div className="batch-grid">
          <label className="field">
            <span>Output folder</span>
            <div className="batch-row">
              <input value={outputDir} readOnly placeholder="Pick folder (or use ~/.pdf-forms/ai/exports)" data-testid="batch-output-dir" />
              <button type="button" className="button" onClick={() => void onPickOutputDir()} disabled={busy}>Pick…</button>
            </div>
          </label>
          <label className="field">
            <span>File name template</span>
            <input value={nameTemplate} onChange={(e) => setNameTemplate(e.target.value)} placeholder="{Email}.pdf" data-testid="batch-name-template" />
          </label>
        </div>

        {preview ? (
          <div className="batch-preview" data-testid="batch-preview">
            <strong>Preview</strong>
            <pre>{JSON.stringify((preview as { preview?: unknown }).preview ?? preview, null, 2)}</pre>
          </div>
        ) : null}

        {result ? (
          <div className="batch-result" data-testid="batch-result">
            {(() => {
              const r = result as { okCount?: number; rowCount?: number; outputDir?: string; results?: Array<{ ok?: boolean }> };
              return (
                <>
                  <strong>Result</strong>: {r.okCount}/{r.rowCount} saved to {r.outputDir}
                  {Array.isArray(r.results) && r.results.some((x) => !x.ok) ? (
                    <pre>{JSON.stringify(r.results.filter((x) => !x.ok).slice(0, 10), null, 2)}</pre>
                  ) : null}
                </>
              );
            })()}
          </div>
        ) : null}

        {error ? <div className="chat-error" data-testid="batch-error">{error}</div> : null}

        <div className="modal-actions">
          <button type="button" className="button" onClick={() => void onPreview()} disabled={busy || !xlsxPath} data-testid="batch-preview-btn">
            Preview
          </button>
          <button type="button" className="button primary" onClick={() => void onRun()} disabled={busy || !xlsxPath || !outputDir} data-testid="batch-run-btn">
            {busy ? "Running…" : "Batch save PDFs"}
          </button>
        </div>
      </div>
    </div>
  );
}
