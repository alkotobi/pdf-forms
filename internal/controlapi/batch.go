package controlapi

import (
	"context"
	"encoding/base64"
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"strings"

	"pdf-forms/internal/excelreader"
)

type batchTarget struct {
	Column    string `json:"column"`
	Field     string `json:"field"`
	Transform string `json:"transform,omitempty"`
}

type batchSource struct {
	Path      string `json:"path"`
	Sheet     string `json:"sheet,omitempty"`
	HeaderRow int    `json:"headerRow,omitempty"`
	MaxRows   int    `json:"maxRows,omitempty"`
}

type batchOutput struct {
	Dir          string `json:"dir"`
	NameTemplate string `json:"nameTemplate,omitempty"` // e.g. {Email}.pdf
	Mode         string `json:"mode,omitempty"`         // filled
	Overwrite    bool   `json:"overwrite,omitempty"`
}

type batchArgs struct {
	Source  batchSource   `json:"source"`
	Targets []batchTarget `json:"targets"`
	Output  batchOutput   `json:"output"`
	Limit   int           `json:"limit,omitempty"`
	DryRun  bool          `json:"dryRun,omitempty"`
}

type batchRowResult struct {
	Row    int    `json:"row"`
	Output string `json:"output,omitempty"`
	OK     bool   `json:"ok"`
	Error  string `json:"error,omitempty"`
}

type batchProgress struct {
	Kind    string          `json:"kind"` // start, row, done
	Total   int             `json:"total"`
	Done    int             `json:"done"`
	OKCount int             `json:"okCount"`
	Row     *batchRowResult `json:"row,omitempty"`
}

func (a *API) batchPreview(ctx context.Context, args json.RawMessage) toolResponse {
	var in batchArgs
	if err := json.Unmarshal(args, &in); err != nil {
		return toolResponse{OK: false, Error: "invalid args: " + err.Error()}
	}
	rows, columns, err := a.loadBatchRows(in)
	if err != nil {
		return toolResponse{OK: false, Error: err.Error()}
	}
	mapped, missingCols, missingFields := a.resolveMapping(ctx, in.Targets, columns)
	previewN := 5
	if in.Limit > 0 && in.Limit < previewN {
		previewN = in.Limit
	}
	preview := []map[string]any{}
	for i := 0; i < len(rows) && i < previewN; i++ {
		values := applyMapping(rows[i], mapped)
		name, _ := renderNameTemplate(in.Output.NameTemplate, rows[i], i+1)
		preview = append(preview, map[string]any{"row": i + 1, "values": values, "outputName": name})
	}
	return toolResponse{OK: true, Data: map[string]any{
		"columns":        columns,
		"rowCount":       len(rows),
		"mappedTargets":  mapped,
		"missingColumns": missingCols,
		"missingFields":  missingFields,
		"preview":        preview,
	}}
}

func (a *API) batchFillSave(ctx context.Context, args json.RawMessage) toolResponse {
	a.batchMu.Lock()
	defer a.batchMu.Unlock()

	var in batchArgs
	if err := json.Unmarshal(args, &in); err != nil {
		return toolResponse{OK: false, Error: "invalid args: " + err.Error()}
	}
	if strings.TrimSpace(in.Output.Dir) == "" {
		return toolResponse{OK: false, Error: "output.dir is required"}
	}
	outDir, err := filepath.Abs(in.Output.Dir)
	if err != nil {
		return toolResponse{OK: false, Error: "invalid output.dir: " + err.Error()}
	}
	if err := a.dirPathAllowed(outDir); err != nil {
		return toolResponse{OK: false, Error: err.Error()}
	}
	if err := os.MkdirAll(outDir, 0o755); err != nil {
		return toolResponse{OK: false, Error: "create output dir: " + err.Error()}
	}
	mode := strings.TrimSpace(in.Output.Mode)
	if mode == "" {
		mode = "filled"
	}
	if mode != "filled" {
		return toolResponse{OK: false, Error: "only output.mode=filled is supported"}
	}

	rows, columns, err := a.loadBatchRows(in)
	if err != nil {
		return toolResponse{OK: false, Error: err.Error()}
	}
	mapped, missingCols, missingFields := a.resolveMapping(ctx, in.Targets, columns)
	if len(mapped) == 0 {
		return toolResponse{OK: false, Error: "no valid mapped targets"}
	}
	if in.Limit > 0 && in.Limit < len(rows) {
		rows = rows[:in.Limit]
	}

	results := make([]batchRowResult, 0, len(rows))
	okCount := 0
	a.emitBatch(batchProgress{Kind: "start", Total: len(rows), Done: 0, OKCount: 0})
	for i, row := range rows {
		rowNum := i + 1
		result := batchRowResult{Row: rowNum}
		name, err := renderNameTemplate(in.Output.NameTemplate, row, rowNum)
		if err != nil {
			result.Error = err.Error()
			results = append(results, result)
			a.emitBatch(batchProgress{Kind: "row", Total: len(rows), Done: len(results), OKCount: okCount, Row: &results[len(results)-1]})
			continue
		}
		if !strings.HasSuffix(strings.ToLower(name), ".pdf") {
			name += ".pdf"
		}
		outPath := filepath.Join(outDir, filepath.Base(name))
		result.Output = outPath
		if !in.Output.Overwrite {
			if _, err := os.Stat(outPath); err == nil {
				result.Error = "file exists (set overwrite:true to replace)"
				results = append(results, result)
				a.emitBatch(batchProgress{Kind: "row", Total: len(rows), Done: len(results), OKCount: okCount, Row: &results[len(results)-1]})
				continue
			}
		}
		values := applyMapping(row, mapped)
		// Fill values in web.
		fillArgs, _ := json.Marshal(map[string]any{"values": values})
		fillRes := a.callWeb(ctx, "field_fill_many", fillArgs)
		if !fillRes.OK {
			result.Error = "fill: " + fillRes.Error
			results = append(results, result)
			a.emitBatch(batchProgress{Kind: "row", Total: len(rows), Done: len(results), OKCount: okCount, Row: &results[len(results)-1]})
			continue
		}
		// Export bytes.
		expArgs, _ := json.Marshal(map[string]any{"name": name})
		expRes := a.callWeb(ctx, "document_export_filled_pdf_bytes", expArgs)
		if !expRes.OK {
			result.Error = "export: " + expRes.Error
			results = append(results, result)
			a.emitBatch(batchProgress{Kind: "row", Total: len(rows), Done: len(results), OKCount: okCount, Row: &results[len(results)-1]})
			continue
		}
		data, err := extractBytesBase64(expRes.Data)
		if err != nil {
			result.Error = err.Error()
			results = append(results, result)
			a.emitBatch(batchProgress{Kind: "row", Total: len(rows), Done: len(results), OKCount: okCount, Row: &results[len(results)-1]})
			continue
		}
		if err := os.WriteFile(outPath, data, 0o644); err != nil {
			result.Error = err.Error()
			results = append(results, result)
			a.emitBatch(batchProgress{Kind: "row", Total: len(rows), Done: len(results), OKCount: okCount, Row: &results[len(results)-1]})
			continue
		}
		result.OK = true
		okCount++
		results = append(results, result)
		a.emitBatch(batchProgress{Kind: "row", Total: len(rows), Done: len(results), OKCount: okCount, Row: &results[len(results)-1]})
	}

	a.emitBatch(batchProgress{Kind: "done", Total: len(rows), Done: len(results), OKCount: okCount})
	return toolResponse{OK: true, Data: map[string]any{
		"outputDir":      outDir,
		"rowCount":       len(rows),
		"okCount":        okCount,
		"errorCount":     len(rows) - okCount,
		"mappedTargets":  mapped,
		"missingColumns": missingCols,
		"missingFields":  missingFields,
		"results":        results,
	}}
}

func (a *API) emitBatch(p batchProgress) {
	if a == nil || a.bridge == nil {
		return
	}
	a.bridge.Emit("pdfForms.batch", p)
}

func (a *API) loadBatchRows(in batchArgs) ([]excelreader.Row, []string, error) {
	if strings.TrimSpace(in.Source.Path) == "" {
		return nil, nil, errors.New("source.path is required")
	}
	if err := a.filePathAllowed(in.Source.Path); err != nil {
		return nil, nil, err
	}
	res, err := excelreader.Read(excelreader.ReadArgs{
		Path:      in.Source.Path,
		Sheet:     in.Source.Sheet,
		HeaderRow: in.Source.HeaderRow,
		MaxRows:   in.Source.MaxRows,
	})
	if err != nil {
		return nil, nil, err
	}
	return res.Rows, res.Columns, nil
}

func (a *API) resolveMapping(ctx context.Context, targets []batchTarget, columns []string) ([]batchTarget, []string, []string) {
	colSet := map[string]bool{}
	for _, c := range columns {
		colSet[c] = true
	}
	fieldNames := map[string]bool{}
	res := a.callWeb(ctx, "field_list", json.RawMessage(`{}`))
	if res.OK {
		raw, _ := json.Marshal(res.Data)
		var fields []struct {
			Name string `json:"name"`
			Type string `json:"type"`
		}
		_ = json.Unmarshal(raw, &fields)
		for _, f := range fields {
			fieldNames[f.Name] = true
		}
	}
	valid := make([]batchTarget, 0, len(targets))
	missingCols := []string{}
	missingFields := []string{}
	for _, t := range targets {
		t.Column = strings.TrimSpace(t.Column)
		t.Field = strings.TrimSpace(t.Field)
		if t.Column == "" || t.Field == "" {
			continue
		}
		if !colSet[t.Column] {
			missingCols = append(missingCols, t.Column)
			continue
		}
		if len(fieldNames) > 0 && !fieldNames[t.Field] {
			missingFields = append(missingFields, t.Field)
			// still allow; field may be matched by id/name at fill time
		}
		valid = append(valid, t)
	}
	return valid, missingCols, missingFields
}

func applyMapping(row excelreader.Row, targets []batchTarget) map[string]string {
	out := map[string]string{}
	for _, t := range targets {
		v := row[t.Column]
		switch strings.ToLower(strings.TrimSpace(t.Transform)) {
		case "trim", "":
			v = strings.TrimSpace(v)
		case "upper":
			v = strings.ToUpper(strings.TrimSpace(v))
		case "lower":
			v = strings.ToLower(strings.TrimSpace(v))
		default:
			v = strings.TrimSpace(v)
		}
		out[t.Field] = v
	}
	return out
}

func renderNameTemplate(tmpl string, row excelreader.Row, rowNum int) (string, error) {
	tmpl = strings.TrimSpace(tmpl)
	if tmpl == "" {
		return fmt.Sprintf("row-%d.pdf", rowNum), nil
	}
	out := tmpl
	for k, v := range row {
		out = strings.ReplaceAll(out, "{"+k+"}", sanitizeNamePart(v))
	}
	out = strings.ReplaceAll(out, "{row}", fmt.Sprintf("%d", rowNum))
	out = strings.TrimSpace(out)
	if out == "" || out == ".pdf" {
		out = fmt.Sprintf("row-%d.pdf", rowNum)
	}
	out = filepath.Base(out)
	if out == "." || out == string(filepath.Separator) || out == "" {
		return "", errors.New("invalid output name")
	}
	return out, nil
}

func sanitizeNamePart(v string) string {
	v = strings.TrimSpace(v)
	if v == "" {
		return "empty"
	}
	repl := strings.NewReplacer("/", "-", "\\", "-", ":", "-", "*", "-", "?", "-", "\"", "", "<", "", ">", "", "|", "-")
	v = repl.Replace(v)
	v = strings.TrimSpace(v)
	if v == "" {
		return "empty"
	}
	if len(v) > 80 {
		v = v[:80]
	}
	return v
}

func extractBytesBase64(data any) ([]byte, error) {
	m, ok := data.(map[string]any)
	if !ok {
		return nil, errors.New("export did not return bytes")
	}
	b64, _ := m["bytesBase64"].(string)
	if b64 == "" {
		return nil, errors.New("export missing bytesBase64")
	}
	b, err := base64.StdEncoding.DecodeString(b64)
	if err != nil {
		return nil, fmt.Errorf("decode export bytes: %w", err)
	}
	return b, nil
}
