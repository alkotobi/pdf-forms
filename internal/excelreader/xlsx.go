package excelreader

import (
	"archive/zip"
	"encoding/xml"
	"errors"
	"fmt"
	"io"
	"os"
	"path/filepath"
	"sort"
	"strconv"
	"strings"
	"time"
)

const (
	maxFileBytes = 20 << 20
	maxRows      = 5000
	maxCols      = 200
)

type ReadArgs struct {
	Path      string `json:"path"`
	Sheet     string `json:"sheet,omitempty"`
	HeaderRow int    `json:"headerRow,omitempty"` // 1-based, default 1
	MaxRows   int    `json:"maxRows,omitempty"`   // data rows, default 200
}

type Result struct {
	Path      string   `json:"path"`
	Sheet     string   `json:"sheet"`
	Sheets    []string `json:"sheets"`
	Columns   []string `json:"columns"`
	Rows      []Row    `json:"rows"`
	RowCount  int      `json:"rowCount"`
	Truncated bool     `json:"truncated"`
}

type Row map[string]string

func Read(args ReadArgs) (Result, error) {
	if strings.TrimSpace(args.Path) == "" {
		return Result{}, errors.New("path is required")
	}
	if args.HeaderRow <= 0 {
		args.HeaderRow = 1
	}
	if args.MaxRows <= 0 {
		args.MaxRows = 200
	}
	if args.MaxRows > maxRows {
		args.MaxRows = maxRows
	}
	st, err := os.Stat(args.Path)
	if err != nil {
		return Result{}, fmt.Errorf("stat xlsx: %w", err)
	}
	if st.Size() > maxFileBytes {
		return Result{}, fmt.Errorf("xlsx too large (%d bytes, max %d)", st.Size(), maxFileBytes)
	}
	zr, err := zip.OpenReader(args.Path)
	if err != nil {
		return Result{}, fmt.Errorf("open xlsx: %w", err)
	}
	defer zr.Close()

	files := map[string]*zip.File{}
	for _, f := range zr.File {
		files[f.Name] = f
	}

	shared, err := readSharedStrings(files["xl/sharedStrings.xml"])
	if err != nil {
		return Result{}, err
	}
	dateStyles, err := readDateStyles(files["xl/styles.xml"])
	if err != nil {
		return Result{}, err
	}
	sheets, sheetPaths, err := readWorkbook(files)
	if err != nil {
		return Result{}, err
	}
	if len(sheets) == 0 {
		return Result{}, errors.New("no sheets found")
	}
	sheetName := args.Sheet
	if sheetName == "" {
		sheetName = sheets[0]
	}
	path, ok := sheetPaths[sheetName]
	if !ok {
		// allow index
		if n, convErr := strconv.Atoi(sheetName); convErr == nil && n >= 1 && n <= len(sheets) {
			sheetName = sheets[n-1]
			path = sheetPaths[sheetName]
			ok = true
		}
	}
	if !ok {
		return Result{}, fmt.Errorf("sheet %q not found", sheetName)
	}
	maxParseRows := args.HeaderRow + args.MaxRows + 2000
	if maxParseRows < 500 {
		maxParseRows = 500
	}
	if maxParseRows > maxRows+1000 {
		maxParseRows = maxRows + 1000
	}
	rows, parseTruncated, err := readSheetRows(files[path], shared, dateStyles, maxParseRows)
	if err != nil {
		return Result{}, err
	}

	res := Result{Path: filepath.Clean(args.Path), Sheet: sheetName, Sheets: sheets}
	if len(rows) == 0 {
		return res, nil
	}
	headerIdx := args.HeaderRow - 1
	if headerIdx >= len(rows) {
		return Result{}, fmt.Errorf("header row %d out of range", args.HeaderRow)
	}
	header := rows[headerIdx]
	res.Columns = normalizeHeader(header)
	dataStart := headerIdx + 1
	for i := dataStart; i < len(rows) && len(res.Rows) < args.MaxRows; i++ {
		row := rows[i]
		if rowEmpty(row) {
			continue
		}
		m := Row{}
		for c := 0; c < len(res.Columns) && c < len(row); c++ {
			col := res.Columns[c]
			if col == "" {
				col = fmt.Sprintf("col_%d", c+1)
			}
			m[col] = strings.TrimSpace(row[c])
		}
		res.Rows = append(res.Rows, m)
	}
	// count total non-empty data rows
	total := 0
	for i := dataStart; i < len(rows); i++ {
		if !rowEmpty(rows[i]) {
			total++
		}
	}
	res.RowCount = total
	res.Truncated = parseTruncated || total > len(res.Rows)
	return res, nil
}

func rowEmpty(row []string) bool {
	for _, v := range row {
		if strings.TrimSpace(v) != "" {
			return false
		}
	}
	return true
}

func normalizeHeader(row []string) []string {
	out := make([]string, 0, len(row))
	seen := map[string]int{}
	for i, v := range row {
		name := strings.TrimSpace(v)
		if name == "" {
			name = fmt.Sprintf("col_%d", i+1)
		}
		base := name
		if n := seen[base]; n > 0 {
			name = fmt.Sprintf("%s_%d", base, n+1)
		}
		seen[base]++
		out = append(out, name)
	}
	// trim trailing empty col_n columns
	for len(out) > 0 {
		last := out[len(out)-1]
		if strings.HasPrefix(last, "col_") {
			out = out[:len(out)-1]
			continue
		}
		break
	}
	return out
}

func readSharedStrings(f *zip.File) ([]string, error) {
	if f == nil {
		return nil, nil
	}
	rc, err := f.Open()
	if err != nil {
		return nil, fmt.Errorf("open shared strings: %w", err)
	}
	defer rc.Close()
	dec := xml.NewDecoder(rc)
	var out []string
	var inSI, inT bool
	var buf strings.Builder
	for {
		tok, err := dec.Token()
		if err != nil {
			if errors.Is(err, io.EOF) {
				break
			}
			return nil, fmt.Errorf("parse shared strings: %w", err)
		}
		switch t := tok.(type) {
		case xml.StartElement:
			switch t.Name.Local {
			case "si":
				inSI = true
				buf.Reset()
			case "t":
				if inSI {
					inT = true
				}
			}
		case xml.CharData:
			if inT {
				buf.Write([]byte(t))
			}
		case xml.EndElement:
			switch t.Name.Local {
			case "t":
				inT = false
			case "si":
				out = append(out, buf.String())
				inSI = false
			}
		}
	}
	return out, nil
}

func readWorkbook(files map[string]*zip.File) ([]string, map[string]string, error) {
	wb := files["xl/workbook.xml"]
	if wb == nil {
		return nil, nil, errors.New("xl/workbook.xml missing")
	}
	rels := map[string]string{}
	if relFile := files["xl/_rels/workbook.xml.rels"]; relFile != nil {
		var err error
		rels, err = readRels(relFile)
		if err != nil {
			return nil, nil, err
		}
	}
	rc, err := wb.Open()
	if err != nil {
		return nil, nil, fmt.Errorf("open workbook: %w", err)
	}
	defer rc.Close()
	dec := xml.NewDecoder(rc)
	var names []string
	paths := map[string]string{}
	for {
		tok, err := dec.Token()
		if err != nil {
			if errors.Is(err, io.EOF) {
				break
			}
			return nil, nil, fmt.Errorf("parse workbook: %w", err)
		}
		se, ok := tok.(xml.StartElement)
		if !ok || se.Name.Local != "sheet" {
			continue
		}
		var name, relID string
		for _, a := range se.Attr {
			switch a.Name.Local {
			case "name":
				name = a.Value
			case "id":
				if a.Name.Space == "http://schemas.openxmlformats.org/officeDocument/2006/relationships" || a.Name.Space != "" {
					relID = a.Value
				}
				if relID == "" {
					relID = a.Value
				}
			}
		}
		if name == "" {
			name = fmt.Sprintf("Sheet%d", len(names)+1)
		}
		target := rels[relID]
		if target == "" {
			target = fmt.Sprintf("worksheets/sheet%d.xml", len(names)+1)
		}
		target = strings.TrimPrefix(target, "/")
		if !strings.HasPrefix(target, "xl/") {
			target = "xl/" + strings.TrimPrefix(target, "./")
		}
		names = append(names, name)
		paths[name] = target
	}
	// Fallback: list worksheet files if workbook parsing gave nothing useful.
	if len(names) == 0 {
		for name := range files {
			if strings.HasPrefix(name, "xl/worksheets/sheet") && strings.HasSuffix(name, ".xml") {
				base := strings.TrimSuffix(filepath.Base(name), ".xml")
				names = append(names, base)
				paths[base] = name
			}
		}
		sort.Strings(names)
	}
	return names, paths, nil
}

func readRels(f *zip.File) (map[string]string, error) {
	rc, err := f.Open()
	if err != nil {
		return nil, fmt.Errorf("open rels: %w", err)
	}
	defer rc.Close()
	dec := xml.NewDecoder(rc)
	out := map[string]string{}
	for {
		tok, err := dec.Token()
		if err != nil {
			if errors.Is(err, io.EOF) {
				break
			}
			return nil, fmt.Errorf("parse rels: %w", err)
		}
		se, ok := tok.(xml.StartElement)
		if !ok || se.Name.Local != "Relationship" {
			continue
		}
		var id, target string
		for _, a := range se.Attr {
			switch a.Name.Local {
			case "Id":
				id = a.Value
			case "Target":
				target = a.Value
			}
		}
		if id != "" && target != "" {
			out[id] = target
		}
	}
	return out, nil
}

func readSheetRows(f *zip.File, shared []string, dateStyles map[int]bool, maxParseRows int) ([][]string, bool, error) {
	if f == nil {
		return nil, false, errors.New("sheet not found")
	}
	rc, err := f.Open()
	if err != nil {
		return nil, false, fmt.Errorf("open sheet: %w", err)
	}
	defer rc.Close()
	dec := xml.NewDecoder(rc)
	rows := [][]string{}
	truncated := false
	var (
		inRow     bool
		inCell    bool
		inV       bool
		inIs      bool
		inT       bool
		cellRef   string
		cellType  string
		cellStyle int
		hasStyle  bool
		cellVal   strings.Builder
		cellText  strings.Builder
		rowVals   = map[int]string{}
		maxCol    = -1
	)
	flushCell := func() {
		if !inCell {
			return
		}
		col := colIndex(cellRef)
		if col < 0 {
			col = maxCol + 1
		}
		if col >= maxCols {
			return
		}
		val := cellVal.String()
		if inIs || cellType == "inlineStr" {
			val = cellText.String()
		}
		switch cellType {
		case "s":
			n, err := strconv.Atoi(strings.TrimSpace(val))
			if err == nil && n >= 0 && n < len(shared) {
				val = shared[n]
			}
		case "b":
			if strings.TrimSpace(val) == "1" {
				val = "TRUE"
			} else if strings.TrimSpace(val) == "0" {
				val = "FALSE"
			}
		default:
			// t=="str", t=="n", or omitted: keep value; format dates when style says so.
			if hasStyle && dateStyles[cellStyle] {
				if formatted, ok := formatExcelDate(strings.TrimSpace(val)); ok {
					val = formatted
				}
			}
		}
		rowVals[col] = val
		if col > maxCol {
			maxCol = col
		}
	}
	for {
		tok, err := dec.Token()
		if err != nil {
			if errors.Is(err, io.EOF) {
				break
			}
			return nil, false, fmt.Errorf("parse sheet: %w", err)
		}
		switch t := tok.(type) {
		case xml.StartElement:
			switch t.Name.Local {
			case "row":
				inRow = true
				rowVals = map[int]string{}
				maxCol = -1
			case "c":
				if inRow {
					inCell = true
					cellRef = ""
					cellType = ""
					cellStyle = 0
					hasStyle = false
					cellVal.Reset()
					cellText.Reset()
					inIs = false
					for _, a := range t.Attr {
						switch a.Name.Local {
						case "r":
							cellRef = a.Value
						case "t":
							cellType = a.Value
						case "s":
							n, convErr := strconv.Atoi(strings.TrimSpace(a.Value))
							if convErr == nil {
								cellStyle = n
								hasStyle = true
							}
						}
					}
				}
			case "v":
				if inCell {
					inV = true
				}
			case "is":
				if inCell {
					inIs = true
				}
			case "t":
				if inCell && (inIs || cellType == "inlineStr") {
					inT = true
				}
			}
		case xml.CharData:
			if inV {
				cellVal.Write([]byte(t))
			}
			if inT {
				cellText.Write([]byte(t))
			}
		case xml.EndElement:
			switch t.Name.Local {
			case "v":
				inV = false
			case "t":
				inT = false
			case "is":
				inIs = false
			case "c":
				flushCell()
				inCell = false
			case "row":
				if inRow {
					row := make([]string, maxCol+1)
					for k, v := range rowVals {
						if k >= 0 && k < len(row) {
							row[k] = v
						}
					}
					rows = append(rows, row)
				}
				inRow = false
				if maxParseRows > 0 && len(rows) >= maxParseRows {
					truncated = true
					return rows, truncated, nil
				}
			}
		}
	}
	return rows, truncated, nil
}

func readDateStyles(f *zip.File) (map[int]bool, error) {
	out := map[int]bool{}
	if f == nil {
		return out, nil
	}
	rc, err := f.Open()
	if err != nil {
		return out, fmt.Errorf("open styles: %w", err)
	}
	defer rc.Close()
	dec := xml.NewDecoder(rc)
	customDateFmt := map[int]bool{}
	var inCellXfs bool
	xfIndex := 0
	for {
		tok, err := dec.Token()
		if err != nil {
			if errors.Is(err, io.EOF) {
				break
			}
			return out, fmt.Errorf("parse styles: %w", err)
		}
		switch t := tok.(type) {
		case xml.StartElement:
			switch t.Name.Local {
			case "numFmt":
				var id int
				var code string
				for _, a := range t.Attr {
					switch a.Name.Local {
					case "numFmtId":
						id, _ = strconv.Atoi(a.Value)
					case "formatCode":
						code = a.Value
					}
				}
				if isDateFormatCode(code) {
					customDateFmt[id] = true
				}
			case "cellXfs":
				inCellXfs = true
				xfIndex = 0
			case "xf":
				if inCellXfs {
					numFmtID := 0
					for _, a := range t.Attr {
						if a.Name.Local == "numFmtId" {
							numFmtID, _ = strconv.Atoi(a.Value)
							break
						}
					}
					if isBuiltinDateNumFmt(numFmtID) || customDateFmt[numFmtID] {
						out[xfIndex] = true
					}
					xfIndex++
				}
			}
		case xml.EndElement:
			if t.Name.Local == "cellXfs" {
				inCellXfs = false
			}
		}
	}
	return out, nil
}

func isBuiltinDateNumFmt(id int) bool {
	switch id {
	case 14, 15, 16, 17, 18, 19, 20, 21, 22, 27, 30, 36, 45, 46, 47:
		return true
	default:
		return false
	}
}

func isDateFormatCode(code string) bool {
	code = strings.TrimSpace(code)
	if code == "" {
		return false
	}
	lower := strings.ToLower(code)
	// Ignore locale/color fragments.
	if strings.Contains(lower, "[red]") {
		lower = strings.ReplaceAll(lower, "[red]", "")
	}
	hasDate := strings.ContainsAny(lower, "dmy")
	hasTime := strings.ContainsAny(lower, "hs")
	return hasDate || (hasTime && strings.ContainsAny(lower, "dmy"))
}

func formatExcelDate(v string) (string, bool) {
	if v == "" {
		return "", false
	}
	f, err := strconv.ParseFloat(v, 64)
	if err != nil || f < 0 || f > 2958465 { // year ~9999
		return "", false
	}
	// Excel 1900 date system with Lotus 1-2-3 leap-year bug.
	days := int(f)
	frac := f - float64(days)
	if days == 60 {
		// 1900-02-29 (non-existent) - keep numeric fallback.
		return "", false
	}
	if days > 60 {
		days--
	}
	// Excel serial 1 => 1900-01-01
	base := time.Date(1899, 12, 31, 0, 0, 0, 0, time.UTC)
	t := base.AddDate(0, 0, days)
	if frac == 0 {
		return t.Format("2006-01-02"), true
	}
	secs := int(frac*24*60*60 + 0.5)
	h := secs / 3600
	m := (secs % 3600) / 60
	s := secs % 60
	if h == 0 && m == 0 && s == 0 {
		return t.Format("2006-01-02"), true
	}
	return fmt.Sprintf("%s %02d:%02d:%02d", t.Format("2006-01-02"), h, m, s), true
}

func colIndex(ref string) int {
	col := 0
	found := false
	for i := 0; i < len(ref); i++ {
		c := ref[i]
		if c >= 'A' && c <= 'Z' {
			col = col*26 + int(c-'A'+1)
			found = true
		} else if c >= 'a' && c <= 'z' {
			col = col*26 + int(c-'a'+1)
			found = true
		} else {
			break
		}
	}
	if !found {
		return -1
	}
	return col - 1
}
