package controlapi

import "testing"

func TestSafeToolName(t *testing.T) {
	ok := []string{"tool.py", "my_tool.py"}
	for _, name := range ok {
		if _, err := safeToolName(name); err != nil {
			t.Fatalf("expected ok %q: %v", name, err)
		}
	}
	bad := []string{"../x.py", "/tmp/x.py", "x.txt", ".hidden.py", "", "a/b.py"}
	for _, name := range bad {
		if _, err := safeToolName(name); err == nil {
			t.Fatalf("expected error for %q", name)
		}
	}
}
