package mcpserver

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"testing"
)

func TestHandleToolCallForwardsToControlAPI(t *testing.T) {
	var gotAuth, gotPath, gotName string
	var gotArgs json.RawMessage
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		gotAuth = r.Header.Get("Authorization")
		gotPath = r.URL.Path
		var req struct {
			Name string          `json:"name"`
			Args json.RawMessage `json:"args"`
		}
		if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
			t.Fatalf("decode: %v", err)
		}
		gotName = req.Name
		gotArgs = req.Args
		w.Header().Set("Content-Type", "application/json")
		_ = json.NewEncoder(w).Encode(map[string]any{
			"ok":   true,
			"data": map[string]any{"echo": "ok", "name": req.Name},
		})
	}))
	defer srv.Close()

	s := New(srv.URL, "tok123")
	resp := s.handleToolCall(context.Background(), rpcReq{
		JSONRPC: "2.0",
		ID:      7,
		Params:  json.RawMessage(`{"name":"document_snapshot","arguments":{"page":1}}`),
	})
	if gotAuth != "Bearer tok123" {
		t.Fatalf("auth=%q", gotAuth)
	}
	if gotPath != "/tool" || gotName != "document_snapshot" {
		t.Fatalf("path=%q name=%q", gotPath, gotName)
	}
	if string(gotArgs) != `{"page":1}` {
		t.Fatalf("args=%s", gotArgs)
	}
	if resp.Error != nil {
		t.Fatalf("resp error: %#v", resp.Error)
	}
	result := resp.Result.(map[string]any)
	if result["isError"] != false {
		t.Fatalf("result=%#v", result)
	}
	content := result["content"].([]map[string]any)
	if len(content) != 1 || content[0]["type"] != "text" {
		t.Fatalf("content=%#v", content)
	}
	text := content[0]["text"].(string)
	var data map[string]any
	if err := json.Unmarshal([]byte(text), &data); err != nil {
		t.Fatalf("text not json: %q err=%v", text, err)
	}
	if data["name"] != "document_snapshot" {
		t.Fatalf("data=%#v", data)
	}
}
