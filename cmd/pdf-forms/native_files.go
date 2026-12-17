// Native file requests from the web UI over the nativeView message bridge.
package main

import (
	"encoding/base64"
	"encoding/json"
	"fmt"
	"log/slog"
	"os"
	"path/filepath"
)

// Keep the base64 payload that crosses the JS bridge bounded.
const (
	maxNativePdfBytes     = 64 << 20
	maxNativeImageBytes   = 32 << 20
	maxNativeProjectBytes = 32 << 20
)

// Injectable for tests; the real implementations show native dialogs.
var (
	openPDFDialog     = platformOpenPDF
	openImageDialog   = platformOpenImage
	openProjectDialog = platformOpenProject
	savePDFDialog     = platformSavePDF
	saveProjectDialog = platformSaveProject
	printPDFFile      = platformPrintPDF
)

type nativeWindow interface {
	Send(event, payload string)
}

type nativeRequest struct {
	ID    string `json:"id"`
	Op    string `json:"op"`
	Name  string `json:"name"`
	Bytes string `json:"bytes"`
}

func handleNativeMessage(
	logger *slog.Logger,
	win nativeWindow,
	event string,
	raw string,
) {
	if event != "pdfForms.request" {
		return
	}

	var wire struct {
		D json.RawMessage `json:"d"`
	}
	if err := json.Unmarshal([]byte(raw), &wire); err != nil {
		logger.Warn("native request: invalid envelope", "err", err)
		return
	}

	var req nativeRequest
	if err := json.Unmarshal(wire.D, &req); err != nil {
		logger.Warn("native request: invalid payload", "err", err)
		return
	}

	logger.Info("native request", "op", req.Op)
	switch req.Op {
	case "openPdf":
		openNativePDF(logger, win, req.ID)
	case "openImage":
		openNativeImage(logger, win, req.ID)
	case "openProject":
		openNativeProject(logger, win, req.ID)
	case "savePdf":
		saveNativePDF(logger, win, req)
	case "saveProject":
		saveNativeProject(logger, win, req)
	case "printPdf":
		printNativePDF(logger, win, req)
	default:
		nativeReply(win, map[string]any{
			"id":    req.ID,
			"ok":    false,
			"error": fmt.Sprintf("unknown native operation %q", req.Op),
		})
	}
}

func openNativePDF(logger *slog.Logger, win nativeWindow, id string) {
	openNativeFile("PDF", maxNativePdfBytes, openPDFDialog, logger, win, id)
}

func openNativeImage(logger *slog.Logger, win nativeWindow, id string) {
	openNativeFile("Image", maxNativeImageBytes, openImageDialog, logger, win, id)
}

func openNativeProject(logger *slog.Logger, win nativeWindow, id string) {
	openNativeFile("Project", maxNativeProjectBytes, openProjectDialog, logger, win, id)
}

func openNativeFile(
	label string,
	maxBytes int64,
	dialog func() (string, bool, error),
	logger *slog.Logger,
	win nativeWindow,
	id string,
) {
	path, picked, err := dialog()
	if err != nil {
		logger.Error(label+" open dialog", "err", err)
		nativeReply(win, map[string]any{"id": id, "ok": false, "error": err.Error()})
		return
	}
	if !picked {
		nativeReply(win, map[string]any{"id": id, "ok": true, "canceled": true})
		return
	}

	if info, statErr := os.Stat(path); statErr == nil && info.Size() > maxBytes {
		nativeReply(win, map[string]any{
			"id":    id,
			"ok":    false,
			"error": tooLargeMessage(label, info.Size(), maxBytes),
		})
		return
	}

	data, err := os.ReadFile(path)
	if err != nil {
		logger.Error("read picked "+label, "path", path, "err", err)
		nativeReply(win, map[string]any{"id": id, "ok": false, "error": err.Error()})
		return
	}
	if int64(len(data)) > maxBytes {
		nativeReply(win, map[string]any{
			"id":    id,
			"ok":    false,
			"error": tooLargeMessage(label, int64(len(data)), maxBytes),
		})
		return
	}

	nativeReply(win, map[string]any{
		"id":       id,
		"ok":       true,
		"canceled": false,
		"name":     filepath.Base(path),
		"bytes":    base64.StdEncoding.EncodeToString(data),
	})
}

func saveNativePDF(logger *slog.Logger, win nativeWindow, req nativeRequest) {
	saveNativeFile(
		"PDF",
		"form.pdf",
		maxNativePdfBytes,
		savePDFDialog,
		req,
		logger,
		win,
	)
}

func saveNativeProject(logger *slog.Logger, win nativeWindow, req nativeRequest) {
	saveNativeFile(
		"Project",
		"project.pdfproj.json",
		maxNativeProjectBytes,
		saveProjectDialog,
		req,
		logger,
		win,
	)
}

func saveNativeFile(
	label string,
	fallbackName string,
	maxBytes int64,
	dialog func(string) (string, bool, error),
	req nativeRequest,
	logger *slog.Logger,
	win nativeWindow,
) {
	data, err := base64.StdEncoding.DecodeString(req.Bytes)
	if err != nil {
		nativeReply(win, map[string]any{"id": req.ID, "ok": false, "error": "invalid " + label + " payload"})
		return
	}
	if int64(len(data)) > maxBytes {
		nativeReply(win, map[string]any{
			"id":    req.ID,
			"ok":    false,
			"error": tooLargeMessage(label, int64(len(data)), maxBytes),
		})
		return
	}

	name := filepath.Base(req.Name)
	if name == "" || name == "." {
		name = fallbackName
	}
	path, picked, err := dialog(name)
	if err != nil {
		logger.Error("save "+label+" dialog", "err", err)
		nativeReply(win, map[string]any{"id": req.ID, "ok": false, "error": err.Error()})
		return
	}
	if !picked {
		nativeReply(win, map[string]any{"id": req.ID, "ok": true, "canceled": true})
		return
	}

	if err := os.WriteFile(path, data, 0o644); err != nil {
		logger.Error("write "+label, "path", path, "err", err)
		nativeReply(win, map[string]any{"id": req.ID, "ok": false, "error": err.Error()})
		return
	}

	nativeReply(win, map[string]any{"id": req.ID, "ok": true, "canceled": false})
}

func printNativePDF(logger *slog.Logger, win nativeWindow, req nativeRequest) {
	data, err := base64.StdEncoding.DecodeString(req.Bytes)
	if err != nil {
		nativeReply(win, map[string]any{"id": req.ID, "ok": false, "error": "invalid PDF payload"})
		return
	}
	if int64(len(data)) > maxNativePdfBytes {
		nativeReply(win, map[string]any{
			"id":    req.ID,
			"ok":    false,
			"error": tooLargeMessage("PDF", int64(len(data)), maxNativePdfBytes),
		})
		return
	}

	file, err := os.CreateTemp("", "pdf-forms-print-*.pdf")
	if err != nil {
		logger.Error("create temp print file", "err", err)
		nativeReply(win, map[string]any{"id": req.ID, "ok": false, "error": err.Error()})
		return
	}
	path := file.Name()
	defer os.Remove(path)

	if _, err := file.Write(data); err != nil {
		_ = file.Close()
		logger.Error("write temp print file", "path", path, "err", err)
		nativeReply(win, map[string]any{"id": req.ID, "ok": false, "error": err.Error()})
		return
	}
	if err := file.Close(); err != nil {
		logger.Error("close temp print file", "path", path, "err", err)
		nativeReply(win, map[string]any{"id": req.ID, "ok": false, "error": err.Error()})
		return
	}

	printed, err := printPDFFile(path)
	if err != nil {
		logger.Error("print PDF", "err", err)
		nativeReply(win, map[string]any{"id": req.ID, "ok": false, "error": err.Error()})
		return
	}
	if !printed {
		nativeReply(win, map[string]any{"id": req.ID, "ok": true, "canceled": true})
		return
	}

	nativeReply(win, map[string]any{"id": req.ID, "ok": true, "canceled": false})
}

func nativeReply(win nativeWindow, payload map[string]any) {
	encoded, err := json.Marshal(payload)
	if err != nil {
		return
	}
	win.Send("pdfForms.result", string(encoded))
}

func tooLargeMessage(label string, size, limit int64) string {
	return fmt.Sprintf(
		"%s is too large (%d MB); the desktop bridge limit is %d MB",
		label,
		size/(1<<20),
		limit/(1<<20),
	)
}
