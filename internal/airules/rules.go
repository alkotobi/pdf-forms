package airules

import (
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"strings"
	"time"
)

const template = `# AI Rules

These rules apply to the PDF Forms AI assistant. The assistant must follow them.

## User rules

- (add your rules here)

## Notes

- This file is local to your machine and is loaded when PDF Forms starts.
- The assistant may append user rules when asked.
`

// File manages the runtime AI AGENTS.md file.
type File struct {
	Path string
}

func DefaultPath() (string, error) {
	home, err := os.UserHomeDir()
	if err != nil {
		return "", fmt.Errorf("home dir: %w", err)
	}
	return filepath.Join(home, ".pdf-forms", "ai", "AGENTS.md"), nil
}

func New(path string) *File {
	return &File{Path: path}
}

// Ensure creates the runtime AGENTS.md if missing. Returns whether it was created.
func (f *File) Ensure() (bool, error) {
	if strings.TrimSpace(f.Path) == "" {
		return false, errors.New("rules path is empty")
	}
	if _, err := os.Stat(f.Path); err == nil {
		return false, nil
	} else if !errors.Is(err, os.ErrNotExist) {
		return false, fmt.Errorf("stat rules: %w", err)
	}
	if err := os.MkdirAll(filepath.Dir(f.Path), 0o755); err != nil {
		return false, fmt.Errorf("create rules dir: %w", err)
	}
	if err := os.WriteFile(f.Path, []byte(template), 0o600); err != nil {
		return false, fmt.Errorf("write rules: %w", err)
	}
	return true, nil
}

func (f *File) Read() (string, error) {
	b, err := os.ReadFile(f.Path)
	if err != nil {
		return "", fmt.Errorf("read rules: %w", err)
	}
	return string(b), nil
}

// AppendUserRule appends a rule under "## User rules" (or at end if missing).
func (f *File) AppendUserRule(rule string) (string, error) {
	rule = strings.TrimSpace(rule)
	if rule == "" {
		return "", errors.New("rule is empty")
	}
	text, err := f.Read()
	if err != nil {
		return "", err
	}
	stamp := time.Now().Format("2006-01-02")
	entry := fmt.Sprintf("- [%s] %s\n", stamp, rule)

	marker := "## User rules"
	idx := strings.Index(text, marker)
	if idx < 0 {
		if !strings.HasSuffix(text, "\n") {
			text += "\n"
		}
		text += "\n" + marker + "\n\n" + entry
	} else {
		// Insert after the marker line block, before next section or end.
		insertAt := idx + len(marker)
		// move to end of marker line
		for insertAt < len(text) && text[insertAt] != '\n' {
			insertAt++
		}
		// include newline
		if insertAt < len(text) {
			insertAt++
		}
		// skip one blank line if present
		if insertAt < len(text) && text[insertAt] == '\n' {
			insertAt++
		}
		// If placeholder exists, replace it.
		placeholder := "- (add your rules here)\n"
		rest := text[insertAt:]
		if strings.HasPrefix(rest, placeholder) {
			text = text[:insertAt] + entry + rest[len(placeholder):]
		} else {
			text = text[:insertAt] + entry + rest
		}
	}
	if err := os.WriteFile(f.Path, []byte(text), 0o600); err != nil {
		return "", fmt.Errorf("write rules: %w", err)
	}
	return text, nil
}
