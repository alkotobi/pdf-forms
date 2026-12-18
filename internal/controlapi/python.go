package controlapi

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"time"
)

const (
	maxPyToolBytes = 256 * 1024
	maxPyOutput    = 256 * 1024
	maxPyTimeout   = 30 * time.Second
)

type pyWriteArgs struct {
	Name    string `json:"name"`
	Content string `json:"content"`
}

type pyRunArgs struct {
	Name    string   `json:"name"`
	Args    []string `json:"args,omitempty"`
	Timeout int      `json:"timeoutSec,omitempty"`
}

func (a *API) ensureToolsDir() (string, error) {
	dir := strings.TrimSpace(a.toolsDir)
	if dir == "" {
		return "", errors.New("python tools dir not configured")
	}
	if err := os.MkdirAll(dir, 0o755); err != nil {
		return "", fmt.Errorf("create tools dir: %w", err)
	}
	return dir, nil
}

func safeToolName(name string) (string, error) {
	name = strings.TrimSpace(name)
	if name == "" {
		return "", errors.New("name is required")
	}
	if name != filepath.Base(name) || strings.Contains(name, "/") || strings.Contains(name, "\\") {
		return "", errors.New("invalid tool name")
	}
	if !strings.HasSuffix(name, ".py") {
		return "", errors.New("tool name must end with .py")
	}
	if strings.HasPrefix(name, ".") {
		return "", errors.New("invalid tool name")
	}
	return name, nil
}

func (a *API) pythonList() toolResponse {
	dir, err := a.ensureToolsDir()
	if err != nil {
		return toolResponse{OK: false, Error: err.Error()}
	}
	entries, err := os.ReadDir(dir)
	if err != nil {
		return toolResponse{OK: false, Error: err.Error()}
	}
	names := []string{}
	for _, e := range entries {
		if e.IsDir() {
			continue
		}
		name := e.Name()
		if strings.HasSuffix(name, ".py") {
			names = append(names, name)
		}
	}
	return toolResponse{OK: true, Data: map[string]any{"dir": dir, "tools": names}}
}

func (a *API) pythonWrite(args json.RawMessage) toolResponse {
	dir, err := a.ensureToolsDir()
	if err != nil {
		return toolResponse{OK: false, Error: err.Error()}
	}
	var in pyWriteArgs
	if err := json.Unmarshal(args, &in); err != nil {
		return toolResponse{OK: false, Error: "invalid args: " + err.Error()}
	}
	name, err := safeToolName(in.Name)
	if err != nil {
		return toolResponse{OK: false, Error: err.Error()}
	}
	if len(in.Content) > maxPyToolBytes {
		return toolResponse{OK: false, Error: "tool content too large"}
	}
	path := filepath.Join(dir, name)
	if err := os.WriteFile(path, []byte(in.Content), 0o700); err != nil {
		return toolResponse{OK: false, Error: err.Error()}
	}
	return toolResponse{OK: true, Data: map[string]any{"path": path, "name": name}, Changed: "python_tool"}
}

func (a *API) pythonRun(ctx context.Context, args json.RawMessage) toolResponse {
	dir, err := a.ensureToolsDir()
	if err != nil {
		return toolResponse{OK: false, Error: err.Error()}
	}
	var in pyRunArgs
	if err := json.Unmarshal(args, &in); err != nil {
		return toolResponse{OK: false, Error: "invalid args: " + err.Error()}
	}
	name, err := safeToolName(in.Name)
	if err != nil {
		return toolResponse{OK: false, Error: err.Error()}
	}
	path := filepath.Join(dir, name)
	if _, err := os.Stat(path); err != nil {
		return toolResponse{OK: false, Error: "tool not found: " + name}
	}
	timeout := maxPyTimeout
	if in.Timeout > 0 {
		timeout = time.Duration(in.Timeout) * time.Second
		if timeout > maxPyTimeout {
			timeout = maxPyTimeout
		}
	}
	runCtx, cancel := context.WithTimeout(ctx, timeout)
	defer cancel()

	argv := append([]string{path}, in.Args...)
	cmd := exec.CommandContext(runCtx, "python3", argv...)
	cmd.Dir = dir
	cmd.Env = limitedEnv()
	var out bytes.Buffer
	cmd.Stdout = &out
	cmd.Stderr = &out
	runErr := cmd.Run()
	output := out.String()
	truncated := false
	if len(output) > maxPyOutput {
		output = output[:maxPyOutput] + "\n...[truncated]"
		truncated = true
	}
	res := map[string]any{
		"name":      name,
		"output":    output,
		"truncated": truncated,
		"timeoutSec": int(timeout.Seconds()),
	}
	if runErr != nil {
		res["exitError"] = runErr.Error()
		if runCtx.Err() != nil {
			res["timedOut"] = true
		}
		return toolResponse{OK: false, Error: "python tool failed: " + runErr.Error(), Data: res}
	}
	res["exitCode"] = 0
	return toolResponse{OK: true, Data: res}
}

func limitedEnv() []string {
	allow := []string{"PATH", "HOME", "TMPDIR", "LANG", "LC_ALL", "LC_CTYPE", "USER", "SHELL"}
	out := make([]string, 0, len(allow)+1)
	for _, k := range allow {
		if v, ok := os.LookupEnv(k); ok {
			out = append(out, k+"="+v)
		}
	}
	out = append(out, "PYTHONNOUSERSITE=1")
	return out
}
