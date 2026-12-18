package airules

import (
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func TestEnsureCreatesTemplate(t *testing.T) {
	path := filepath.Join(t.TempDir(), "ai", "AGENTS.md")
	f := New(path)
	created, err := f.Ensure()
	if err != nil {
		t.Fatal(err)
	}
	if !created {
		t.Fatal("expected created")
	}
	b, err := os.ReadFile(path)
	if err != nil {
		t.Fatal(err)
	}
	text := string(b)
	if !strings.Contains(text, "# AI Rules") || !strings.Contains(text, "## User rules") {
		t.Fatalf("missing sections: %q", text)
	}
	created2, err := f.Ensure()
	if err != nil {
		t.Fatal(err)
	}
	if created2 {
		t.Fatal("second ensure should not recreate")
	}
}

func TestAppendUserRule(t *testing.T) {
	path := filepath.Join(t.TempDir(), "AGENTS.md")
	f := New(path)
	if _, err := f.Ensure(); err != nil {
		t.Fatal(err)
	}
	text, err := f.AppendUserRule("Always use blue borders")
	if err != nil {
		t.Fatal(err)
	}
	if strings.Contains(text, "(add your rules here)") {
		t.Fatal("placeholder should be replaced")
	}
	if !strings.Contains(text, "Always use blue borders") {
		t.Fatalf("rule missing: %q", text)
	}
	text2, err := f.AppendUserRule("Second rule")
	if err != nil {
		t.Fatal(err)
	}
	if !strings.Contains(text2, "Always use blue borders") || !strings.Contains(text2, "Second rule") {
		t.Fatalf("rules missing: %q", text2)
	}
}
