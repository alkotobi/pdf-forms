package controlapi

import (
	"os"
	"path/filepath"
	"testing"

	"pdf-forms/internal/airules"
)

func TestPathGuardAllowsRootsAndGrantedFiles(t *testing.T) {
	root := t.TempDir()
	tools := filepath.Join(root, "tools")
	if err := os.MkdirAll(tools, 0o755); err != nil {
		t.Fatal(err)
	}
	api, err := New(Config{Rules: airules.New(filepath.Join(root, "AGENTS.md")), ToolsDir: tools})
	if err != nil {
		t.Fatal(err)
	}

	allowed := filepath.Join(tools, "in.xlsx")
	if err := os.WriteFile(allowed, []byte("x"), 0o644); err != nil {
		t.Fatal(err)
	}
	if err := api.filePathAllowed(allowed); err != nil {
		t.Fatalf("tools file should be allowed: %v", err)
	}

	outside := filepath.Join(t.TempDir(), "other.xlsx")
	if err := os.WriteFile(outside, []byte("x"), 0o644); err != nil {
		t.Fatal(err)
	}
	if err := api.filePathAllowed(outside); err == nil {
		t.Fatal("outside file should be denied")
	}

	api.AllowFile(outside)
	if err := api.filePathAllowed(outside); err != nil {
		t.Fatalf("granted file should be allowed: %v", err)
	}
}
