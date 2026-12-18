package mcpserver

import (
	"bufio"
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"os"
	"strings"
	"time"
)

type Server struct {
	ControlURL string
	Token      string
	client     *http.Client
}

type rpcReq struct {
	JSONRPC string          `json:"jsonrpc"`
	ID      any             `json:"id,omitempty"`
	Method  string          `json:"method"`
	Params  json.RawMessage `json:"params,omitempty"`
}

type rpcResp struct {
	JSONRPC string `json:"jsonrpc"`
	ID      any    `json:"id,omitempty"`
	Result  any    `json:"result,omitempty"`
	Error   any    `json:"error,omitempty"`
}

func New(controlURL, token string) *Server {
	return &Server{
		ControlURL: strings.TrimRight(controlURL, "/"),
		Token:      token,
		client:     &http.Client{Timeout: 130 * time.Second},
	}
}

func (s *Server) Run(ctx context.Context) error {
	in := bufio.NewReader(os.Stdin)
	out := bufio.NewWriter(os.Stdout)
	defer out.Flush()
	for {
		msg, err := readMessage(in)
		if err != nil {
			if err == io.EOF {
				return nil
			}
			return err
		}
		var req rpcReq
		if err := json.Unmarshal(msg, &req); err != nil {
			continue
		}
		if req.Method == "" {
			continue
		}
		// Notifications have no id.
		if req.ID == nil {
			s.handleNotification(ctx, req)
			continue
		}
		resp := s.handle(ctx, req)
		if err := writeMessage(out, resp); err != nil {
			return err
		}
		if err := out.Flush(); err != nil {
			return err
		}
	}
}

func (s *Server) handleNotification(_ context.Context, req rpcReq) {
	// notifications/initialized etc: no response
}

func (s *Server) handle(ctx context.Context, req rpcReq) rpcResp {
	switch req.Method {
	case "initialize":
		return rpcResp{JSONRPC: "2.0", ID: req.ID, Result: map[string]any{
			"protocolVersion": "2024-11-05",
			"capabilities": map[string]any{
				"tools": map[string]any{},
			},
			"serverInfo": map[string]any{
				"name":    "pdf-forms",
				"version": "0.1.0",
			},
		}}
	case "ping":
		return rpcResp{JSONRPC: "2.0", ID: req.ID, Result: map[string]any{}}
	case "tools/list":
		return rpcResp{JSONRPC: "2.0", ID: req.ID, Result: map[string]any{"tools": toolDefs()}}
	case "tools/call":
		return s.handleToolCall(ctx, req)
	default:
		return rpcResp{JSONRPC: "2.0", ID: req.ID, Error: map[string]any{
			"code":    -32601,
			"message": "method not found: " + req.Method,
		}}
	}
}

type toolCallParams struct {
	Name      string          `json:"name"`
	Arguments json.RawMessage `json:"arguments"`
}

func (s *Server) handleToolCall(ctx context.Context, req rpcReq) rpcResp {
	var p toolCallParams
	if err := json.Unmarshal(req.Params, &p); err != nil {
		return rpcErr(req.ID, -32602, "invalid params: "+err.Error())
	}
	if strings.TrimSpace(p.Name) == "" {
		return rpcErr(req.ID, -32602, "tool name is required")
	}
	args := p.Arguments
	if len(args) == 0 {
		args = []byte("{}")
	}
	body, _ := json.Marshal(map[string]any{
		"name": p.Name,
		"args": json.RawMessage(args),
	})
	httpReq, err := http.NewRequestWithContext(ctx, http.MethodPost, s.ControlURL+"/tool", bytes.NewReader(body))
	if err != nil {
		return rpcErr(req.ID, -32000, err.Error())
	}
	httpReq.Header.Set("Authorization", "Bearer "+s.Token)
	httpReq.Header.Set("Content-Type", "application/json")
	res, err := s.client.Do(httpReq)
	if err != nil {
		return rpcErr(req.ID, -32000, "control api: "+err.Error())
	}
	defer res.Body.Close()
	raw, _ := io.ReadAll(io.LimitReader(res.Body, 8<<20))
	var tr struct {
		OK    bool   `json:"ok"`
		Data  any    `json:"data,omitempty"`
		Error string `json:"error,omitempty"`
	}
	_ = json.Unmarshal(raw, &tr)
	text := string(raw)
	if tr.OK {
		pretty, _ := json.MarshalIndent(tr.Data, "", "  ")
		if len(pretty) > 0 && string(pretty) != "null" {
			text = string(pretty)
		} else {
			text = `{"ok":true}`
		}
	} else if tr.Error != "" {
		text = tr.Error
	}
	return rpcResp{JSONRPC: "2.0", ID: req.ID, Result: map[string]any{
		"content": []map[string]any{{"type": "text", "text": text}},
		"isError": !tr.OK,
	}}
}

func rpcErr(id any, code int, msg string) rpcResp {
	return rpcResp{JSONRPC: "2.0", ID: id, Error: map[string]any{"code": code, "message": msg}}
}

func readMessage(r *bufio.Reader) ([]byte, error) {
	// Support MCP stdio framing: Content-Length headers or raw JSON lines.
	var contentLength int
	sawHeader := false
	for {
		line, err := r.ReadString('\n')
		if err != nil {
			if err == io.EOF && line == "" {
				return nil, io.EOF
			}
			if err != io.EOF {
				return nil, err
			}
		}
		line = strings.TrimRight(line, "\r\n")
		if line == "" {
			if sawHeader {
				break
			}
			if err == io.EOF {
				return nil, io.EOF
			}
			continue
		}
		lower := strings.ToLower(line)
		if strings.HasPrefix(lower, "content-length:") {
			sawHeader = true
			fmt.Sscanf(strings.TrimSpace(line[len("content-length:"):]), "%d", &contentLength)
			continue
		}
		if strings.Contains(line, ":") && !strings.HasPrefix(strings.TrimSpace(line), "{") {
			sawHeader = true
			continue
		}
		// Raw JSON line.
		if strings.HasPrefix(strings.TrimSpace(line), "{") {
			return []byte(strings.TrimSpace(line)), nil
		}
		if err == io.EOF {
			return nil, io.EOF
		}
	}
	if contentLength <= 0 {
		return nil, io.EOF
	}
	buf := make([]byte, contentLength)
	_, err := io.ReadFull(r, buf)
	if err != nil {
		return nil, err
	}
	return buf, nil
}

func writeMessage(w *bufio.Writer, v any) error {
	b, err := json.Marshal(v)
	if err != nil {
		return err
	}
	// Use newline-delimited JSON for broad compatibility.
	if _, err := w.Write(b); err != nil {
		return err
	}
	return w.WriteByte('\n')
}
