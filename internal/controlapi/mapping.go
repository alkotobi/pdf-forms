package controlapi

import (
	"context"
	"encoding/json"
	"sort"
	"strings"
	"unicode"
)

type mappingSuggestArgs struct {
	Columns []string `json:"columns"`
	Fields  []string `json:"fields,omitempty"` // if empty, read from open document
}

type mappingCandidate struct {
	Column     string  `json:"column"`
	Field      string  `json:"field"`
	Score      float64 `json:"score"`
	Confidence string  `json:"confidence"`
}

type mappingSuggestResult struct {
	Mapping    []mappingCandidate `json:"mapping"`
	Unmapped   []string           `json:"unmappedColumns"`
	UnusedFields []string         `json:"unusedFields"`
}

func (a *API) mappingSuggest(ctx context.Context, args json.RawMessage) toolResponse {
	var in mappingSuggestArgs
	if err := json.Unmarshal(args, &in); err != nil {
		return toolResponse{OK: false, Error: "invalid args: " + err.Error()}
	}
	if len(in.Columns) == 0 {
		return toolResponse{OK: false, Error: "columns is required"}
	}
	if len(in.Fields) == 0 {
		// Pull from web snapshot.
		res := a.callWeb(ctx, "field_list", json.RawMessage(`{}`))
		if !res.OK {
			return toolResponse{OK: false, Error: "cannot read fields: " + res.Error}
		}
		raw, _ := json.Marshal(res.Data)
		var fields []struct {
			Name string `json:"name"`
			Type string `json:"type"`
		}
		_ = json.Unmarshal(raw, &fields)
		for _, f := range fields {
			if f.Type == "text" || f.Type == "multiline" {
				in.Fields = append(in.Fields, f.Name)
			}
		}
	}
	if len(in.Fields) == 0 {
		return toolResponse{OK: false, Error: "no target fields available"}
	}

	usedFields := map[string]bool{}
	out := mappingSuggestResult{}
	for _, col := range in.Columns {
		bestField := ""
		bestScore := 0.0
		for _, field := range in.Fields {
			if usedFields[field] {
				continue
			}
			score := nameScore(col, field)
			if score > bestScore {
				bestScore = score
				bestField = field
			}
		}
		if bestField != "" && bestScore >= 0.45 {
			usedFields[bestField] = true
			out.Mapping = append(out.Mapping, mappingCandidate{
				Column:     col,
				Field:      bestField,
				Score:      round2(bestScore),
				Confidence: confidenceLabel(bestScore),
			})
		} else {
			out.Unmapped = append(out.Unmapped, col)
		}
	}
	for _, f := range in.Fields {
		if !usedFields[f] {
			out.UnusedFields = append(out.UnusedFields, f)
		}
	}
	sort.Slice(out.Mapping, func(i, j int) bool { return out.Mapping[i].Score > out.Mapping[j].Score })
	return toolResponse{OK: true, Data: out}
}

func confidenceLabel(score float64) string {
	switch {
	case score >= 0.95:
		return "exact"
	case score >= 0.8:
		return "high"
	case score >= 0.6:
		return "medium"
	default:
		return "low"
	}
}

func round2(v float64) float64 { return float64(int(v*100+0.5)) / 100 }

func normalizeName(s string) string {
	var b strings.Builder
	lastUnderscore := false
	for _, r := range strings.ToLower(strings.TrimSpace(s)) {
		if unicode.IsLetter(r) || unicode.IsDigit(r) {
			b.WriteRune(r)
			lastUnderscore = false
		} else {
			if !lastUnderscore && b.Len() > 0 {
				b.WriteByte('_')
				lastUnderscore = true
			}
		}
	}
	return strings.Trim(b.String(), "_")
}

func tokens(s string) []string {
	n := normalizeName(s)
	if n == "" {
		return nil
	}
	parts := strings.Split(n, "_")
	out := make([]string, 0, len(parts))
	for _, p := range parts {
		if p != "" {
			out = append(out, p)
		}
	}
	return out
}

func nameScore(a, b string) float64 {
	na := normalizeName(a)
	nb := normalizeName(b)
	if na == "" || nb == "" {
		return 0
	}
	if na == nb {
		return 1
	}
	// prefix/suffix containment
	if strings.Contains(na, nb) || strings.Contains(nb, na) {
		shorter := len(na)
		if len(nb) < shorter {
			shorter = len(nb)
		}
		longer := len(na)
		if len(nb) > longer {
			longer = len(nb)
		}
		return 0.75 + 0.2*float64(shorter)/float64(longer)
	}
	ta := tokens(a)
	tb := tokens(b)
	if len(ta) == 0 || len(tb) == 0 {
		return 0
	}
	set := map[string]bool{}
	for _, t := range ta {
		set[t] = true
	}
	common := 0
	for _, t := range tb {
		if set[t] {
			common++
		}
	}
	if common == 0 {
		return 0
	}
	return 0.5 * (float64(common)/float64(len(ta)) + float64(common)/float64(len(tb)))
}
