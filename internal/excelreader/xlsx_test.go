package excelreader

import (
	"archive/zip"
	"os"
	"path/filepath"
	"testing"
)

func TestReadXLSX(t *testing.T) {
	path := filepath.Join(t.TempDir(), "sample.xlsx")
	makeTestXLSX(t, path)
	res, err := Read(ReadArgs{Path: path})
	if err != nil {
		t.Fatal(err)
	}
	if res.Sheet != "Sheet1" {
		t.Fatalf("sheet=%q", res.Sheet)
	}
	if len(res.Columns) != 2 || res.Columns[0] != "Name" || res.Columns[1] != "Email" {
		t.Fatalf("columns=%v", res.Columns)
	}
	if len(res.Rows) != 2 {
		t.Fatalf("rows=%d", len(res.Rows))
	}
	if res.Rows[0]["Name"] != "Alice" || res.Rows[0]["Email"] != "a@example.com" {
		t.Fatalf("row0=%v", res.Rows[0])
	}
	if res.Rows[1]["Name"] != "Bob" {
		t.Fatalf("row1=%v", res.Rows[1])
	}
}

func makeTestXLSX(t *testing.T, path string) {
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

func TestReadXLSXSharedStringsDateBool(t *testing.T) {
	path := filepath.Join(t.TempDir(), "sample2.xlsx")
	makeTestXLSXShared(t, path)
	res, err := Read(ReadArgs{Path: path, HeaderRow: 2, MaxRows: 10})
	if err != nil {
		t.Fatal(err)
	}
	if len(res.Columns) != 4 {
		t.Fatalf("columns=%v", res.Columns)
	}
	if res.Columns[0] != "Name" || res.Columns[1] != "When" || res.Columns[2] != "Active" || res.Columns[3] != "Qty" {
		t.Fatalf("columns=%v", res.Columns)
	}
	if len(res.Rows) != 1 {
		t.Fatalf("rows=%d", len(res.Rows))
	}
	r := res.Rows[0]
	if r["Name"] != "Alice" {
		t.Fatalf("name=%q", r["Name"])
	}
	if r["When"] != "2024-01-15" {
		t.Fatalf("date=%q", r["When"])
	}
	if r["Active"] != "TRUE" {
		t.Fatalf("bool=%q", r["Active"])
	}
	if r["Qty"] != "42" {
		t.Fatalf("qty=%q", r["Qty"])
	}
}

func makeTestXLSXShared(t *testing.T, path string) {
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
	write("xl/sharedStrings.xml", `<?xml version="1.0" encoding="UTF-8"?>
<sst xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" count="1" uniqueCount="1">
  <si><t>Alice</t></si>
</sst>`)
	write("xl/styles.xml", `<?xml version="1.0" encoding="UTF-8"?>
<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
  <numFmts count="0"/>
  <fonts count="1"><font><sz val="11"/><name val="Calibri"/></font></fonts>
  <fills count="1"><fill><patternFill patternType="none"/></fill></fills>
  <borders count="1"><border/></borders>
  <cellStyleXfs count="1"><xf numFmtId="0" fontId="0"/></cellStyleXfs>
  <cellXfs count="2">
    <xf numFmtId="0" fontId="0" xfId="0"/>
    <xf numFmtId="14" fontId="0" xfId="0" applyNumberFormat="1"/>
  </cellXfs>
</styleSheet>`)
	write("xl/worksheets/sheet1.xml", `<?xml version="1.0" encoding="UTF-8"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
  <sheetData>
    <row r="1"><c r="A1" t="inlineStr"><is><t>Title row</t></is></c></row>
    <row r="2"><c r="A2" t="inlineStr"><is><t>Name</t></is></c><c r="B2" t="inlineStr"><is><t>When</t></is></c><c r="C2" t="inlineStr"><is><t>Active</t></is></c><c r="D2" t="inlineStr"><is><t>Qty</t></is></c></row>
    <row r="3"><c r="A3" t="s"><v>0</v></c><c r="B3" s="1"><v>45306</v></c><c r="C3" t="b"><v>1</v></c><c r="D3"><v>42</v></c></row>
  </sheetData>
</worksheet>`)
	if err := w.Close(); err != nil {
		t.Fatal(err)
	}
	if err := f.Close(); err != nil {
		t.Fatal(err)
	}
}
