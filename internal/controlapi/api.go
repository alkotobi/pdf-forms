package controlapi

import (
	"context"
	"crypto/rand"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"log/slog"
	"net"
	"net/http"
	"strings"
	"sync"
	"time"

	"pdf-forms/internal/airules"
	"pdf-forms/internal/toolbridge"
)

type webBridge interface {
	Call(ctx context.Context, name string, args any) (toolbridge.Result, error)
	Emit(event string, payload any)
}

type Config struct {
	Logger       *slog.Logger
	Bridge       webBridge
	Rules        *airules.File
	ToolsDir     string
	AllowedRoots []string
}

type API struct {
	logger       *slog.Logger
	bridge       webBridge
	rules        *airules.File
	toolsDir     string
	token        string
	srv          *http.Server
	ln           net.Listener
	allowedRoots []string

	mu           sync.Mutex
	batchMu      sync.Mutex
	allowedPaths map[string]bool
	allowedDirs  map[string]bool
}

type toolRequest struct {
	Name string          `json:"name"`
	Args json.RawMessage `json:"args,omitempty"`
}

type toolResponse struct {
	OK      bool   `json:"ok"`
	Data    any    `json:"data,omitempty"`
	Error   string `json:"error,omitempty"`
	Changed string `json:"changed,omitempty"`
}

func New(cfg Config) (*API, error) {
	tok, err := randomToken()
	if err != nil {
		return nil, err
	}
	if cfg.Logger == nil {
		cfg.Logger = slog.Default()
	}
	api := &API{
		logger:       cfg.Logger,
		bridge:       cfg.Bridge,
		rules:        cfg.Rules,
		toolsDir:     cfg.ToolsDir,
		token:        tok,
		allowedPaths: map[string]bool{},
		allowedDirs:  map[string]bool{},
	}
	for _, r := range cfg.AllowedRoots {
		r = cleanPath(r)
		if r != "" {
			api.allowedRoots = append(api.allowedRoots, r)
		}
	}
	if api.toolsDir != "" {
		api.allowedRoots = append(api.allowedRoots, cleanPath(api.toolsDir))
	}
	return api, nil
}

func (a *API) Token() string { return a.token }
func (a *API) BaseURL() string {
	if a.ln == nil {
		return ""
	}
	return "http://" + a.ln.Addr().String()
}

func (a *API) Start() error {
	ln, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		return fmt.Errorf("control listen: %w", err)
	}
	a.ln = ln
	mux := http.NewServeMux()
	mux.HandleFunc("/health", a.handleHealth)
	mux.HandleFunc("/tool", a.handleTool)
	a.srv = &http.Server{Handler: mux, ReadHeaderTimeout: 5 * time.Second}
	go func() {
		if err := a.srv.Serve(ln); err != nil && !errors.Is(err, http.ErrServerClosed) {
			a.logger.Error("control api serve failed", "err", err)
		}
	}()
	return nil
}

func (a *API) Close() error {
	if a.srv == nil {
		return nil
	}
	ctx, cancel := context.WithTimeout(context.Background(), 2*time.Second)
	defer cancel()
	return a.srv.Shutdown(ctx)
}

func (a *API) handleHealth(w http.ResponseWriter, r *http.Request) {
	if !a.authorized(r) {
		http.Error(w, "unauthorized", http.StatusUnauthorized)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"ok": true})
}

func (a *API) handleTool(w http.ResponseWriter, r *http.Request) {
	if !a.authorized(r) {
		http.Error(w, "unauthorized", http.StatusUnauthorized)
		return
	}
	if r.Method != http.MethodPost {
		http.Error(w, "method not allowed", http.StatusMethodNotAllowed)
		return
	}
	r.Body = http.MaxBytesReader(w, r.Body, 32<<20)
	var req toolRequest
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		writeJSON(w, http.StatusBadRequest, toolResponse{OK: false, Error: "invalid JSON: " + err.Error()})
		return
	}
	req.Name = strings.TrimSpace(req.Name)
	if req.Name == "" {
		writeJSON(w, http.StatusBadRequest, toolResponse{OK: false, Error: "name is required"})
		return
	}
	ctx, cancel := context.WithTimeout(r.Context(), 120*time.Second)
	defer cancel()
	res := a.dispatch(ctx, req.Name, req.Args)
	writeJSON(w, http.StatusOK, res)
}

func (a *API) dispatch(ctx context.Context, name string, args json.RawMessage) toolResponse {
	switch {
	case name == "ai_rules_read":
		return a.rulesRead()
	case name == "ai_rules_append_user_rule":
		return a.rulesAppend(args)
	case name == "excel_read":
		return a.excelRead(args)
	case name == "python_tool_list":
		return a.pythonList()
	case name == "python_tool_write":
		return a.pythonWrite(args)
	case name == "python_tool_run":
		return a.pythonRun(ctx, args)
	case name == "batch_fill_save":
		return a.batchFillSave(ctx, args)
	case name == "batch_preview":
		return a.batchPreview(ctx, args)
	case name == "mapping_suggest":
		return a.mappingSuggest(ctx, args)
	case name == "document_open_pdf_path":
		return a.openPdfPath(ctx, args)
	case name == "undo" || name == "redo":
		return a.callWeb(ctx, name, args)
	case strings.HasPrefix(name, "document_") || strings.HasPrefix(name, "field_") || strings.HasPrefix(name, "page_") || strings.HasPrefix(name, "mode_") || strings.HasPrefix(name, "zoom_") || strings.HasPrefix(name, "tool_"):
		return a.callWeb(ctx, name, args)
	default:
		return toolResponse{OK: false, Error: "unknown tool: " + name}
	}
}

func (a *API) callWeb(ctx context.Context, name string, args json.RawMessage) toolResponse {
	if a.bridge == nil {
		return toolResponse{OK: false, Error: "web bridge unavailable"}
	}
	var argObj any
	if len(args) > 0 {
		if err := json.Unmarshal(args, &argObj); err != nil {
			return toolResponse{OK: false, Error: "invalid args: " + err.Error()}
		}
	} else {
		argObj = map[string]any{}
	}
	res, err := a.bridge.Call(ctx, name, argObj)
	if err != nil {
		return toolResponse{OK: false, Error: err.Error()}
	}
	out := toolResponse{OK: res.OK, Error: res.Error, Changed: res.Changed}
	if len(res.Data) > 0 {
		var data any
		if json.Unmarshal(res.Data, &data) == nil {
			out.Data = data
		} else {
			out.Data = string(res.Data)
		}
	}
	return out
}

func (a *API) authorized(r *http.Request) bool {
	auth := r.Header.Get("Authorization")
	const prefix = "Bearer "
	if !strings.HasPrefix(auth, prefix) {
		return false
	}
	return strings.TrimSpace(strings.TrimPrefix(auth, prefix)) == a.token
}

func writeJSON(w http.ResponseWriter, status int, v any) {
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(status)
	_ = json.NewEncoder(w).Encode(v)
}

func randomToken() (string, error) {
	var b [24]byte
	if _, err := rand.Read(b[:]); err != nil {
		return "", fmt.Errorf("token: %w", err)
	}
	return hex.EncodeToString(b[:]), nil
}

// Exported wrappers for in-process desktop UI.
func (a *API) ExcelRead(args json.RawMessage) (any, error) {
	res := a.excelRead(args)
	if !res.OK {
		return nil, errors.New(res.Error)
	}
	return res.Data, nil
}

func (a *API) BatchPreview(args json.RawMessage) (any, error) {
	res := a.batchPreview(context.Background(), args)
	if !res.OK {
		return nil, errors.New(res.Error)
	}
	return res.Data, nil
}

func (a *API) BatchFillSave(args json.RawMessage) (any, error) {
	res := a.batchFillSave(context.Background(), args)
	if !res.OK {
		return nil, errors.New(res.Error)
	}
	return res.Data, nil
}

func (a *API) MappingSuggest(args json.RawMessage) (any, error) {
	res := a.mappingSuggest(context.Background(), args)
	if !res.OK {
		return nil, errors.New(res.Error)
	}
	return res.Data, nil
}
