package controlapi

import (
	"bytes"
	"net/http"
	"net/http/httptest"
	"path/filepath"
	"testing"

	"pdf-forms/internal/airules"
)

func TestAPIAuthorizes(t *testing.T) {
	rules := airules.New(filepath.Join(t.TempDir(), "AGENTS.md"))
	if _, err := rules.Ensure(); err != nil {
		t.Fatal(err)
	}
	api, err := New(Config{Rules: rules, ToolsDir: t.TempDir()})
	if err != nil {
		t.Fatal(err)
	}
	req := httptest.NewRequest(http.MethodPost, "/tool", bytes.NewBufferString(`{"name":"ai_rules_read"}`))
	rec := httptest.NewRecorder()
	api.handleTool(rec, req)
	if rec.Code != http.StatusUnauthorized {
		t.Fatalf("status=%d", rec.Code)
	}

	req2 := httptest.NewRequest(http.MethodPost, "/tool", bytes.NewBufferString(`{"name":"ai_rules_read"}`))
	req2.Header.Set("Authorization", "Bearer "+api.Token())
	rec2 := httptest.NewRecorder()
	api.handleTool(rec2, req2)
	if rec2.Code != http.StatusOK {
		t.Fatalf("status=%d body=%s", rec2.Code, rec2.Body.String())
	}
	if !bytes.Contains(rec2.Body.Bytes(), []byte(`"ok":true`)) {
		t.Fatalf("body=%s", rec2.Body.String())
	}
}

func TestPythonListEmpty(t *testing.T) {
	api, err := New(Config{Rules: airules.New(filepath.Join(t.TempDir(), "AGENTS.md")), ToolsDir: t.TempDir()})
	if err != nil {
		t.Fatal(err)
	}
	res := api.pythonList()
	if !res.OK {
		t.Fatalf("res=%+v", res)
	}
}
