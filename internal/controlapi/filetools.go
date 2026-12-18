package controlapi

import (
	"context"
	"encoding/base64"
	"encoding/json"
	"os"
	"path/filepath"
	"strings"
)

type openPathArgs struct {
	Path string `json:"path"`
}

func (a *API) openPdfPath(ctx context.Context, args json.RawMessage) toolResponse {
	var in openPathArgs
	if err := json.Unmarshal(args, &in); err != nil {
		return toolResponse{OK: false, Error: "invalid args: " + err.Error()}
	}
	path := strings.TrimSpace(in.Path)
	if path == "" {
		return toolResponse{OK: false, Error: "path is required"}
	}
	if !strings.EqualFold(filepath.Ext(path), ".pdf") {
		return toolResponse{OK: false, Error: "only .pdf files are supported"}
	}
	if err := a.filePathAllowed(path); err != nil {
		return toolResponse{OK: false, Error: err.Error()}
	}
	b, err := os.ReadFile(path)
	if err != nil {
		return toolResponse{OK: false, Error: err.Error()}
	}
	if len(b) > 64<<20 {
		return toolResponse{OK: false, Error: "PDF too large"}
	}
	payload := map[string]any{
		"name":        filepath.Base(path),
		"bytesBase64": base64.StdEncoding.EncodeToString(b),
	}
	raw, _ := json.Marshal(payload)
	return a.callWeb(ctx, "document_open_pdf_bytes", raw)
}
