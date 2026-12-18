package controlapi

import (
	"archive/zip"
	"context"
	"encoding/base64"
	"encoding/json"
	"os"
	"path/filepath"
	"testing"

	"pdf-forms/internal/airules"
	"pdf-forms/internal/toolbridge"
)

type fakeBridge struct {
	filled []map[string]any
	events []batchProgress
}

func (f *fakeBridge) Call(_ context.Context, name string, args any) (toolbridge.Result, error) {
	switch name {
	case "field_list":
		return toolbridge.Result{OK: true, Data: mustJSON([]map[string]any{{"name": "Name", "type": "text"}, {"name": "Email", "type": "text"}})}, nil
	case "field_fill_many":
		m, _ := args.(map[string]any)
		values, _ := m["values"].(map[string]any)
		copy := map[string]any{}
		for k, v := range values {
			copy[k] = v
		}
		f.filled = append(f.filled, copy)
		return toolbridge.Result{OK: true, Data: mustJSON(map[string]any{"filledCount": len(values), "missing": []string{}})}, nil
	case "document_export_filled_pdf_bytes":
		pdf := []byte("%PDF-1.4 fake")
		return toolbridge.Result{OK: true, Data: mustJSON(map[string]any{"name": "out.pdf", "bytesBase64": base64.StdEncoding.EncodeToString(pdf)})}, nil
	default:
		return toolbridge.Result{OK: false, Error: "unexpected call: " + name}, nil
	}
}

func (f *fakeBridge) Emit(_ string, payload any) {
	if p, ok := payload.(batchProgress); ok {
		f.events = append(f.events, p)
	}
}

func mustJSON(v any) json.RawMessage {
	b, _ := json.Marshal(v)
	return b
}

func TestBatchFillSaveRoundTrip(t *testing.T) {
	dir := t.TempDir()
	xlsxPath := filepath.Join(dir, "in.xlsx")
	makeBatchXLSX(t, xlsxPath)
	outDir := filepath.Join(dir, "out")

	rules := airules.New(filepath.Join(dir, "AGENTS.md"))
	if _, err := rules.Ensure(); err != nil {
		t.Fatal(err)
	}
	fb := &fakeBridge{}
	api, err := New(Config{Rules: rules, ToolsDir: filepath.Join(dir, "tools"), Bridge: fb, AllowedRoots: []string{dir}})
	if err != nil {
		t.Fatal(err)
	}

	args := mustJSON(map[string]any{
		"source": map[string]any{"path": xlsxPath, "sheet": "Sheet1", "headerRow": 1},
		"targets": []map[string]any{
			{"column": "Name", "field": "Name"},
			{"column": "Email", "field": "Email"},
		},
		"output": map[string]any{"dir": outDir, "nameTemplate": "{Name}.pdf", "overwrite": false},
	})

	res := api.batchFillSave(context.Background(), args)
	if !res.OK {
		t.Fatalf("batchFillSave: %s", res.Error)
	}
	data := res.Data.(map[string]any)
	if data["okCount"] != 2 || data["errorCount"] != 0 {
		t.Fatalf("data=%#v", data)
	}
	if len(fb.filled) != 2 {
		t.Fatalf("filled calls=%d", len(fb.filled))
	}
	if fb.filled[0]["Name"] != "Alice" || fb.filled[0]["Email"] != "a@example.com" {
		t.Fatalf("row0=%#v", fb.filled[0])
	}
	if fb.filled[1]["Name"] != "Bob" {
		t.Fatalf("row1=%#v", fb.filled[1])
	}
	// Files written.
	for _, name := range []string{"Alice.pdf", "Bob.pdf"} {
		b, err := os.ReadFile(filepath.Join(outDir, name))
		if err != nil {
			t.Fatalf("read %s: %v", name, err)
		}
		if string(b) != "%PDF-1.4 fake" {
			t.Fatalf("content=%q", b)
		}
	}
	// Progress events emitted.
	if len(fb.events) < 4 {
		t.Fatalf("events=%#v", fb.events)
	}
	if fb.events[0].Kind != "start" || fb.events[len(fb.events)-1].Kind != "done" {
		t.Fatalf("events=%#v", fb.events)
	}
}

func makeBatchXLSX(t *testing.T, path string) {
	t.Helper()
	f, err := os.Create(path)
	if err != nil {
		t.Fatal(err)
	}
	w := zip.NewWriter(f)
	write := func(name, content string) {
		h, err := w.Create(name)
		if err != nil {
			t.Fatal(err)
		}
		if _, err := h.Write([]byte(content)); err != nil {
			t.Fatal(err)
		}
	}
	write("[Content_Types].xml", `<?xml version="1.0" encoding="UTF-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"></Types>`)
	write("xl/workbook.xml", `<?xml version="1.0" encoding="UTF-8"?>
<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"
 xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
  <sheets><sheet name="Sheet1" sheetId="1" r:id="rId1"/></sheets>
</workbook>`)
	write("xl/_rels/workbook.xml.rels", `<?xml version="1.0" encoding="UTF-8"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/>
</Relationships>`)
	write("xl/worksheets/sheet1.xml", `<?xml version="1.0" encoding="UTF-8"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
  <sheetData>
    <row r="1"><c r="A1" t="inlineStr"><is><t>Name</t></is></c><c r="B1" t="inlineStr"><is><t>Email</t></is></c></row>
    <row r="2"><c r="A2" t="inlineStr"><is><t>Alice</t></is></c><c r="B2" t="inlineStr"><is><t>a@example.com</t></is></c></row>
    <row r="3"><c r="A3" t="inlineStr"><is><t>Bob</t></is></c><c r="B3" t="inlineStr"><is><t>b@example.com</t></is></c></row>
  </sheetData>
</worksheet>`)
	if err := w.Close(); err != nil {
		t.Fatal(err)
	}
	if err := f.Close(); err != nil {
		t.Fatal(err)
	}
}

func TestBatchFillSaveRejectsDisallowedSource(t *testing.T) {
	dir := t.TempDir()
	outside := t.TempDir()
	xlsxPath := filepath.Join(outside, "in.xlsx")
	makeBatchXLSX(t, xlsxPath)
	rules := airules.New(filepath.Join(dir, "AGENTS.md"))
	if _, err := rules.Ensure(); err != nil {
		t.Fatal(err)
	}
	fb := &fakeBridge{}
	api, err := New(Config{Rules: rules, ToolsDir: filepath.Join(dir, "tools"), Bridge: fb, AllowedRoots: []string{dir}})
	if err != nil {
		t.Fatal(err)
	}
	args := mustJSON(map[string]any{
		"source":  map[string]any{"path": xlsxPath, "sheet": "Sheet1"},
		"targets": []map[string]any{{"column": "Name", "field": "Name"}},
		"output":  map[string]any{"dir": filepath.Join(dir, "out"), "nameTemplate": "{row}.pdf"},
	})
	res := api.batchFillSave(context.Background(), args)
	if res.OK || res.Error == "" {
		t.Fatalf("expected path error, got %#v", res)
	}
}
