package main

import (
	"encoding/base64"
	"encoding/json"
	"io"
	"log/slog"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

type recordingWindow struct {
	events   []string
	payloads []string
}

func (w *recordingWindow) Send(event, payload string) {
	w.events = append(w.events, event)
	w.payloads = append(w.payloads, payload)
}

func testLogger() *slog.Logger {
	return slog.New(slog.NewTextHandler(io.Discard, nil))
}

type replyPayload struct {
	ID       string `json:"id"`
	OK       bool   `json:"ok"`
	Canceled bool   `json:"canceled"`
	Name     string `json:"name"`
	Bytes    string `json:"bytes"`
	Error    string `json:"error"`
}

func decodeReply(t *testing.T, win *recordingWindow) (string, replyPayload) {
	t.Helper()
	if len(win.payloads) != 1 {
		t.Fatalf("got %d replies, want 1", len(win.payloads))
	}
	var reply replyPayload
	if err := json.Unmarshal([]byte(win.payloads[0]), &reply); err != nil {
		t.Fatalf("decode reply: %v", err)
	}
	return win.events[0], reply
}

func stubDialog(
	t *testing.T,
	opens func() (string, bool, error),
	images func() (string, bool, error),
	save func(string) (string, bool, error),
) {
	t.Helper()
	prevOpen, prevImages, prevSave := openPDFDialog, openImageDialog, savePDFDialog
	openPDFDialog, openImageDialog, savePDFDialog = opens, images, save
	t.Cleanup(func() {
		openPDFDialog, openImageDialog, savePDFDialog = prevOpen, prevImages, prevSave
	})
}

func stubProjectDialogs(
	t *testing.T,
	open func() (string, bool, error),
	save func(string) (string, bool, error),
	print func(string) (bool, error),
) {
	t.Helper()
	prevOpen, prevSave, prevPrint := openProjectDialog, saveProjectDialog, printPDFFile
	openProjectDialog, saveProjectDialog, printPDFFile = open, save, print
	t.Cleanup(func() {
		openProjectDialog, saveProjectDialog, printPDFFile = prevOpen, prevSave, prevPrint
	})
}

func TestOpenNativePDFSendsPickedFile(t *testing.T) {
	dir := t.TempDir()
	path := filepath.Join(dir, "sample.pdf")
	want := []byte("%PDF-1.4 fixture")
	if err := os.WriteFile(path, want, 0o600); err != nil {
		t.Fatal(err)
	}
	stubDialog(t, func() (string, bool, error) { return path, true, nil }, nil, nil)

	win := &recordingWindow{}
	openNativePDF(testLogger(), win, "req-1")

	event, reply := decodeReply(t, win)
	if event != "pdfForms.result" {
		t.Fatalf("event = %q, want pdfForms.result", event)
	}
	if reply.ID != "req-1" || !reply.OK || reply.Canceled {
		t.Fatalf("unexpected reply: %+v", reply)
	}
	if reply.Name != "sample.pdf" {
		t.Fatalf("name = %q, want sample.pdf", reply.Name)
	}
	got, err := base64.StdEncoding.DecodeString(reply.Bytes)
	if err != nil {
		t.Fatalf("decode bytes: %v", err)
	}
	if string(got) != string(want) {
		t.Fatalf("bytes = %q, want %q", got, want)
	}
}

func TestOpenNativePDFCanceled(t *testing.T) {
	stubDialog(t, func() (string, bool, error) { return "", false, nil }, nil, nil)

	win := &recordingWindow{}
	openNativePDF(testLogger(), win, "req-2")

	_, reply := decodeReply(t, win)
	if !reply.OK || !reply.Canceled || reply.Bytes != "" {
		t.Fatalf("unexpected reply: %+v", reply)
	}
}

func TestOpenNativePDFRejectsOversize(t *testing.T) {
	dir := t.TempDir()
	path := filepath.Join(dir, "big.pdf")
	file, err := os.Create(path)
	if err != nil {
		t.Fatal(err)
	}
	if err := file.Truncate(maxNativePdfBytes + 1); err != nil {
		t.Fatal(err)
	}
	if err := file.Close(); err != nil {
		t.Fatal(err)
	}
	stubDialog(t, func() (string, bool, error) { return path, true, nil }, nil, nil)

	win := &recordingWindow{}
	openNativePDF(testLogger(), win, "req-3")

	_, reply := decodeReply(t, win)
	if reply.OK || !strings.Contains(reply.Error, "too large") {
		t.Fatalf("unexpected reply: %+v", reply)
	}
}

func TestOpenNativeImageSendsPickedFile(t *testing.T) {
	dir := t.TempDir()
	path := filepath.Join(dir, "background.png")
	want := []byte("\x89PNG\r\n\x1a\n fixture")
	if err := os.WriteFile(path, want, 0o600); err != nil {
		t.Fatal(err)
	}
	stubDialog(t, nil, func() (string, bool, error) { return path, true, nil }, nil)

	win := &recordingWindow{}
	openNativeImage(testLogger(), win, "req-10")

	event, reply := decodeReply(t, win)
	if event != "pdfForms.result" {
		t.Fatalf("event = %q, want pdfForms.result", event)
	}
	if reply.ID != "req-10" || !reply.OK || reply.Canceled {
		t.Fatalf("unexpected reply: %+v", reply)
	}
	if reply.Name != "background.png" {
		t.Fatalf("name = %q, want background.png", reply.Name)
	}
	got, err := base64.StdEncoding.DecodeString(reply.Bytes)
	if err != nil {
		t.Fatalf("decode bytes: %v", err)
	}
	if string(got) != string(want) {
		t.Fatalf("bytes = %q, want %q", got, want)
	}
}

func TestOpenNativeImageCanceled(t *testing.T) {
	stubDialog(t, nil, func() (string, bool, error) { return "", false, nil }, nil)

	win := &recordingWindow{}
	openNativeImage(testLogger(), win, "req-11")

	_, reply := decodeReply(t, win)
	if !reply.OK || !reply.Canceled || reply.Bytes != "" {
		t.Fatalf("unexpected reply: %+v", reply)
	}
}

func TestOpenNativeImageRejectsOversize(t *testing.T) {
	dir := t.TempDir()
	path := filepath.Join(dir, "big.png")
	file, err := os.Create(path)
	if err != nil {
		t.Fatal(err)
	}
	if err := file.Truncate(maxNativeImageBytes + 1); err != nil {
		t.Fatal(err)
	}
	if err := file.Close(); err != nil {
		t.Fatal(err)
	}
	stubDialog(t, nil, func() (string, bool, error) { return path, true, nil }, nil)

	win := &recordingWindow{}
	openNativeImage(testLogger(), win, "req-12")

	_, reply := decodeReply(t, win)
	if reply.OK || !strings.Contains(reply.Error, "too large") {
		t.Fatalf("unexpected reply: %+v", reply)
	}
}

func TestSaveNativePDFWritesFile(t *testing.T) {
	dir := t.TempDir()
	path := filepath.Join(dir, "out.pdf")
	stubDialog(t, nil, nil, func(name string) (string, bool, error) {
		if name != "form.pdf" {
			t.Fatalf("default name = %q, want form.pdf", name)
		}
		return path, true, nil
	})

	want := []byte("%PDF-1.7 exported")
	win := &recordingWindow{}
	saveNativePDF(testLogger(), win, nativeRequest{
		ID:    "req-4",
		Name:  "form.pdf",
		Bytes: base64.StdEncoding.EncodeToString(want),
	})

	_, reply := decodeReply(t, win)
	if reply.ID != "req-4" || !reply.OK || reply.Canceled {
		t.Fatalf("unexpected reply: %+v", reply)
	}
	got, err := os.ReadFile(path)
	if err != nil {
		t.Fatal(err)
	}
	if string(got) != string(want) {
		t.Fatalf("file = %q, want %q", got, want)
	}
}

func TestSaveNativeProjectWritesFile(t *testing.T) {
	dir := t.TempDir()
	path := filepath.Join(dir, "form.pdfproj.json")
	stubProjectDialogs(t, nil, func(name string) (string, bool, error) {
		if name != "form.pdfproj.json" {
			t.Fatalf("default name = %q, want form.pdfproj.json", name)
		}
		return path, true, nil
	}, nil)

	want := []byte(`{"version":1,"app":"pdf-forms"}`)
	win := &recordingWindow{}
	saveNativeProject(testLogger(), win, nativeRequest{
		ID:    "req-20",
		Name:  "form.pdfproj.json",
		Bytes: base64.StdEncoding.EncodeToString(want),
	})

	_, reply := decodeReply(t, win)
	if reply.ID != "req-20" || !reply.OK || reply.Canceled {
		t.Fatalf("unexpected reply: %+v", reply)
	}
	got, err := os.ReadFile(path)
	if err != nil {
		t.Fatal(err)
	}
	if string(got) != string(want) {
		t.Fatalf("file = %q, want %q", got, want)
	}
}

func TestOpenNativeProjectSendsPickedFile(t *testing.T) {
	dir := t.TempDir()
	path := filepath.Join(dir, "form.pdfproj.json")
	want := []byte(`{"version":1}`)
	if err := os.WriteFile(path, want, 0o600); err != nil {
		t.Fatal(err)
	}
	stubProjectDialogs(t, func() (string, bool, error) { return path, true, nil }, nil, nil)

	win := &recordingWindow{}
	openNativeProject(testLogger(), win, "req-21")

	_, reply := decodeReply(t, win)
	if reply.ID != "req-21" || !reply.OK || reply.Canceled {
		t.Fatalf("unexpected reply: %+v", reply)
	}
	got, err := base64.StdEncoding.DecodeString(reply.Bytes)
	if err != nil {
		t.Fatalf("decode bytes: %v", err)
	}
	if string(got) != string(want) {
		t.Fatalf("bytes = %q, want %q", got, want)
	}
}

func TestPrintNativePDFHandsTempFileToPrinter(t *testing.T) {
	want := []byte("%PDF-1.7 printable")
	var printed []byte
	stubProjectDialogs(t, nil, nil, func(path string) (bool, error) {
		data, err := os.ReadFile(path)
		if err != nil {
			return false, err
		}
		printed = data
		return true, nil
	})

	win := &recordingWindow{}
	printNativePDF(testLogger(), win, nativeRequest{
		ID:    "req-22",
		Bytes: base64.StdEncoding.EncodeToString(want),
	})

	_, reply := decodeReply(t, win)
	if reply.ID != "req-22" || !reply.OK || reply.Canceled {
		t.Fatalf("unexpected reply: %+v", reply)
	}
	if string(printed) != string(want) {
		t.Fatalf("printed bytes = %q, want %q", printed, want)
	}
}

func TestPrintNativePDFCanceled(t *testing.T) {
	stubProjectDialogs(t, nil, nil, func(string) (bool, error) { return false, nil })

	win := &recordingWindow{}
	printNativePDF(testLogger(), win, nativeRequest{
		ID:    "req-23",
		Bytes: base64.StdEncoding.EncodeToString([]byte("%PDF-1.7")),
	})

	_, reply := decodeReply(t, win)
	if !reply.OK || !reply.Canceled {
		t.Fatalf("unexpected reply: %+v", reply)
	}
}

func TestHandleNativeMessageDispatchesSaveProject(t *testing.T) {
	dir := t.TempDir()
	path := filepath.Join(dir, "via-bridge.pdfproj.json")
	stubProjectDialogs(t, nil, func(string) (string, bool, error) {
		return path, true, nil
	}, nil)

	win := &recordingWindow{}
	raw := `{"e":"pdfForms.request","s":0,"d":{"id":"req-24","op":"saveProject","name":"form.pdfproj.json","bytes":"e30="}}`
	handleNativeMessage(testLogger(), win, nil, "pdfForms.request", raw)

	_, reply := decodeReply(t, win)
	if reply.ID != "req-24" || !reply.OK {
		t.Fatalf("unexpected reply: %+v", reply)
	}
	if _, err := os.Stat(path); err != nil {
		t.Fatalf("project was not written: %v", err)
	}
}

func TestHandleNativeMessageDispatchesPrintPdf(t *testing.T) {
	stubProjectDialogs(t, nil, nil, func(string) (bool, error) { return true, nil })

	win := &recordingWindow{}
	raw := `{"e":"pdfForms.request","s":0,"d":{"id":"req-25","op":"printPdf","bytes":"JVBERi0="}}`
	handleNativeMessage(testLogger(), win, nil, "pdfForms.request", raw)

	_, reply := decodeReply(t, win)
	if reply.ID != "req-25" || !reply.OK || reply.Canceled {
		t.Fatalf("unexpected reply: %+v", reply)
	}
}

func TestHandleNativeMessageDispatchesOpen(t *testing.T) {
	dir := t.TempDir()
	path := filepath.Join(dir, "via-bridge.pdf")
	if err := os.WriteFile(path, []byte("%PDF-1.5 bridge"), 0o600); err != nil {
		t.Fatal(err)
	}
	stubDialog(t, func() (string, bool, error) { return path, true, nil }, nil, nil)

	win := &recordingWindow{}
	raw := `{"e":"pdfForms.request","s":0,"d":{"id":"req-5","op":"openPdf"}}`
	handleNativeMessage(testLogger(), win, nil, "pdfForms.request", raw)

	_, reply := decodeReply(t, win)
	if reply.ID != "req-5" || !reply.OK {
		t.Fatalf("unexpected reply: %+v", reply)
	}
}

func TestHandleNativeMessageDispatchesOpenImage(t *testing.T) {
	dir := t.TempDir()
	path := filepath.Join(dir, "via-bridge.png")
	if err := os.WriteFile(path, []byte("\x89PNG\r\n\x1a\n bridge"), 0o600); err != nil {
		t.Fatal(err)
	}
	stubDialog(t, nil, func() (string, bool, error) { return path, true, nil }, nil)

	win := &recordingWindow{}
	raw := `{"e":"pdfForms.request","s":0,"d":{"id":"req-6","op":"openImage"}}`
	handleNativeMessage(testLogger(), win, nil, "pdfForms.request", raw)

	_, reply := decodeReply(t, win)
	if reply.ID != "req-6" || !reply.OK {
		t.Fatalf("unexpected reply: %+v", reply)
	}
}

func TestHandleNativeMessageIgnoresOtherEvents(t *testing.T) {
	win := &recordingWindow{}
	handleNativeMessage(testLogger(), win, nil, "other", `{}`)
	if len(win.payloads) != 0 {
		t.Fatalf("got %d replies, want 0", len(win.payloads))
	}
}

func TestHandleNativeMessageChatUnavailable(t *testing.T) {
	stubDialog(t, nil, nil, nil)
	win := &recordingWindow{}
	raw := `{"d":{"id":"req-chat","op":"chatSend","prompt":"hi"}}`
	handleNativeMessage(testLogger(), win, nil, "pdfForms.request", raw)

	_, reply := decodeReply(t, win)
	if reply.OK || !strings.Contains(reply.Error, "AI chat unavailable") {
		t.Fatalf("unexpected reply: %+v", reply)
	}
}

func TestHandleNativeMessageChatAbortUnavailable(t *testing.T) {
	stubDialog(t, nil, nil, nil)
	win := &recordingWindow{}
	raw := `{"d":{"id":"req-chat2","op":"chatAbort","runId":"x"}}`
	handleNativeMessage(testLogger(), win, nil, "pdfForms.request", raw)

	_, reply := decodeReply(t, win)
	if !reply.OK || reply.Error != "" {
		t.Fatalf("unexpected reply: %+v", reply)
	}
}
