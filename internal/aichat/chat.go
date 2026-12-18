package aichat

import (
	"context"
	"encoding/json"
	"fmt"
	"log/slog"
	"os"
	"strings"
	"sync"
	"time"

	"pdf-forms/internal/airules"
	"pdf-forms/internal/opencode"
)

type Event struct {
	RunID     string `json:"runId"`
	Type      string `json:"type"`
	Text      string `json:"text,omitempty"`
	Message   string `json:"message,omitempty"`
	SessionID string `json:"sessionId,omitempty"`
}

type Sender interface {
	Send(event, payload string)
}

type runState struct {
	cancel context.CancelFunc
}

type Service struct {
	cli    *opencode.CLI
	logger *slog.Logger
	send   func(Event)

	mu         sync.Mutex
	nextID     int
	runs       map[string]*runState
	session    string
	rules      *airules.File
	controlURL string
	token      string
	exe        string
}

func New(cli *opencode.CLI, logger *slog.Logger, sender Sender) *Service {
	return &Service{
		cli:    cli,
		logger: logger,
		send: func(ev Event) {
			b, err := json.Marshal(ev)
			if err != nil {
				return
			}
			sender.Send("pdfForms.chat", string(b))
		},
		runs: map[string]*runState{},
	}
}

func (s *Service) SetRules(r *airules.File) {
	s.mu.Lock()
	s.rules = r
	s.mu.Unlock()
}

func (s *Service) SetControl(url, token, exe string) {
	s.mu.Lock()
	s.controlURL = url
	s.token = token
	s.exe = exe
	s.mu.Unlock()
}

func (s *Service) emit(ev Event) {
	if s.send != nil {
		s.send(ev)
	}
}

func (s *Service) Start(prompt, model string) (string, error) {
	prompt = strings.TrimSpace(prompt)
	if prompt == "" {
		return "", fmt.Errorf("prompt is empty")
	}
	s.mu.Lock()
	s.nextID++
	runID := fmt.Sprintf("run-%d", s.nextID)
	ctx, cancel := context.WithCancel(context.Background())
	s.runs[runID] = &runState{cancel: cancel}
	sessionID := s.session
	s.mu.Unlock()

	go s.run(ctx, runID, sessionID, prompt, strings.TrimSpace(model))
	return runID, nil
}

func (s *Service) Abort(runID string) bool {
	s.mu.Lock()
	st, ok := s.runs[runID]
	if ok {
		delete(s.runs, runID)
	}
	s.mu.Unlock()
	if ok {
		st.cancel()
	}
	return ok
}

func (s *Service) Close() {
	s.mu.Lock()
	runs := s.runs
	s.runs = map[string]*runState{}
	s.mu.Unlock()
	for _, st := range runs {
		st.cancel()
	}
}

func (s *Service) run(ctx context.Context, runID, sessionID, prompt, model string) {
	s.emit(Event{RunID: runID, Type: "busy"})
	defer func() {
		s.mu.Lock()
		delete(s.runs, runID)
		s.mu.Unlock()
	}()

	// Collect latest text per part so updates replace cleanly.
	textByPart := map[string]string{}
	order := []string{}
	seen := map[string]bool{}

	emitText := func() {
		var b strings.Builder
		for _, id := range order {
			t := textByPart[id]
			if t == "" {
				continue
			}
			if b.Len() > 0 {
				b.WriteString("\n\n")
			}
			b.WriteString(t)
		}
		s.emit(Event{RunID: runID, Type: "text", Text: b.String(), SessionID: sessionID})
	}

	s.mu.Lock()
	rules := s.rules
	controlURL := s.controlURL
	token := s.token
	exe := s.exe
	s.mu.Unlock()

	message := buildPrompt(prompt, rules, controlURL)

	opts := opencode.RunOptions{
		SessionID: sessionID,
		Message:   message,
		Model:     model,
		Env:       buildEnv(controlURL, token, exe),
	}
	if sessionID == "" {
		opts.Title = chatTitle(prompt)
	}

	err := s.cli.Run(ctx, opts, func(ev opencode.RunEvent) {
		if ev.SessionID != "" {
			sessionID = ev.SessionID
			s.mu.Lock()
			s.session = ev.SessionID
			s.mu.Unlock()
		}
		if ev.Type != "text" {
			return
		}
		partID, _ := ev.Part["id"].(string)
		if partID == "" {
			partID = fmt.Sprintf("p-%d", len(order)+1)
		}
		text, _ := ev.Part["text"].(string)
		if !seen[partID] {
			seen[partID] = true
			order = append(order, partID)
		}
		textByPart[partID] = text
		emitText()
	})
	if err != nil && ctx.Err() == nil {
		s.logger.Error("ai chat run failed", "err", err)
		s.emit(Event{RunID: runID, Type: "error", Message: err.Error(), SessionID: sessionID})
		return
	}
	if ctx.Err() != nil {
		s.emit(Event{RunID: runID, Type: "aborted", SessionID: sessionID})
		return
	}
	s.emit(Event{RunID: runID, Type: "done", SessionID: sessionID})
}

func buildPrompt(prompt string, rules *airules.File, controlURL string) string {
	var b strings.Builder
	b.WriteString("You are the PDF Forms assistant. Use the pdf-forms MCP tools to inspect and modify the open document. ")
	b.WriteString("Do not invent document state; call document_snapshot or field_list/page_list first when needed. ")
	b.WriteString("Use document_see_screen when you need to see the current page image (PNG) together with snapshot state. ")
	b.WriteString("For field placement use normalized rect {x,y,w,h} in [0..1] with top-left origin. ")
	b.WriteString("For batch fill: read excel, suggest mapping, confirm with user, then batch_preview and batch_fill_save. ")
	b.WriteString("Never run arbitrary shell commands. Use python_tool_* only for user-requested local transforms in the managed tools dir.\n\n")
	if rules != nil {
		if text, err := rules.Read(); err == nil && strings.TrimSpace(text) != "" {
			b.WriteString("Runtime AI rules (from ")
			b.WriteString(rules.Path)
			b.WriteString("):\n")
			b.WriteString(text)
			b.WriteString("\n\n")
		}
	}
	if controlURL != "" {
		b.WriteString("Control API is local only. Prefer MCP tools over shell.\n\n")
	}
	b.WriteString("User request:\n")
	b.WriteString(prompt)
	return b.String()
}

func buildEnv(controlURL, token, exe string) []string {
	if controlURL == "" || token == "" || exe == "" {
		return nil
	}
	cfg := map[string]any{
		"mcp": map[string]any{
			"pdf-forms": map[string]any{
				"type":    "local",
				"command": []string{exe, "mcp", "--control", controlURL, "--token", token},
				"enabled": true,
			},
		},
	}
	b, err := json.Marshal(cfg)
	if err != nil {
		return nil
	}
	env := os.Environ()
	env = append(env, "OPENCODE_CONFIG_CONTENT="+string(b))
	// Keep secrets out of logs; token only in env passed to child.
	return env
}

func chatTitle(prompt string) string {
	prompt = strings.Join(strings.Fields(prompt), " ")
	runes := []rune(prompt)
	if len(runes) > 60 {
		return string(runes[:60]) + "…"
	}
	if prompt == "" {
		return "PDF Forms chat " + time.Now().Format("15:04")
	}
	return prompt
}

func (s *Service) Models(ctx context.Context) ([]opencode.ModelInfo, error) {
	return s.cli.Models(ctx)
}
