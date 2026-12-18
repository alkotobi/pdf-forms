package toolbridge

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"log/slog"
	"sync"
	"time"

	nativeview "github.com/GroupMerhab/nativeView/bindings/go"
)

const (
	callEvent   = "pdfForms.toolCall"
	resultEvent = "pdfForms.toolResult"
)

type Call struct {
	ID   string          `json:"id"`
	Name string          `json:"name"`
	Args json.RawMessage `json:"args,omitempty"`
}

type Result struct {
	ID      string          `json:"id"`
	OK      bool            `json:"ok"`
	Data    json.RawMessage `json:"data,omitempty"`
	Error   string          `json:"error,omitempty"`
	Changed string          `json:"changed,omitempty"`
}

type pending struct {
	ch chan Result
}

// Bridge forwards tool calls to the web UI and waits for results.
type Bridge struct {
	win    *nativeview.Window
	logger *slog.Logger

	mu      sync.Mutex
	nextID  int
	pending map[string]*pending
}

func New(win *nativeview.Window, logger *slog.Logger) *Bridge {
	return &Bridge{
		win:     win,
		logger:  logger,
		pending: map[string]*pending{},
	}
}

// Emit sends a fire-and-forget event to the web UI.
func (b *Bridge) Emit(event string, payload any) {
	if b == nil || b.win == nil {
		return
	}
	raw, err := json.Marshal(payload)
	if err != nil {
		if b.logger != nil {
			b.logger.Warn("bridge emit marshal failed", "event", event, "err", err)
		}
		return
	}
	b.win.Send(event, string(raw))
}

// HandleMessage resolves a tool result if the event matches.
func (b *Bridge) HandleMessage(event, payload string) bool {
	if event != resultEvent {
		return false
	}
	var res Result
	if err := json.Unmarshal([]byte(payload), &res); err != nil || res.ID == "" {
		return true
	}
	b.mu.Lock()
	p := b.pending[res.ID]
	if p != nil {
		delete(b.pending, res.ID)
	}
	b.mu.Unlock()
	if p != nil {
		select {
		case p.ch <- res:
		default:
		}
	}
	return true
}

func (b *Bridge) Call(ctx context.Context, name string, args any) (Result, error) {
	b.mu.Lock()
	b.nextID++
	id := fmt.Sprintf("tool-%d-%d", time.Now().UnixNano(), b.nextID)
	p := &pending{ch: make(chan Result, 1)}
	b.pending[id] = p
	b.mu.Unlock()

	defer func() {
		b.mu.Lock()
		delete(b.pending, id)
		b.mu.Unlock()
	}()

	rawArgs, err := json.Marshal(args)
	if err != nil {
		return Result{}, fmt.Errorf("marshal args: %w", err)
	}
	if args == nil {
		rawArgs = []byte("{}")
	}
	call := Call{ID: id, Name: name, Args: rawArgs}
	payload, err := json.Marshal(call)
	if err != nil {
		return Result{}, fmt.Errorf("marshal call: %w", err)
	}

	b.win.Send(callEvent, string(payload))

	select {
	case res := <-p.ch:
		return res, nil
	case <-ctx.Done():
		return Result{}, ctx.Err()
	case <-time.After(30 * time.Second):
		return Result{}, errors.New("tool call timed out")
	}
}
