package opencode

import (
	"bufio"
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"os/exec"
	"strings"
	"sync"
)

// CLI drives the opencode command-line tool.
type CLI struct {
	Bin string

	mu  sync.RWMutex
	dir string
}

func NewCLI(bin, dir string) *CLI {
	if strings.TrimSpace(bin) == "" {
		bin = "opencode"
	}
	return &CLI{Bin: bin, dir: dir}
}

func (c *CLI) SetDir(dir string) {
	c.mu.Lock()
	c.dir = dir
	c.mu.Unlock()
}

func (c *CLI) Dir() string {
	c.mu.RLock()
	defer c.mu.RUnlock()
	return c.dir
}

func (c *CLI) runArgs(o RunOptions) []string {
	args := []string{"run", "--format", "json"}
	if o.SessionID != "" {
		args = append(args, "--session", o.SessionID)
	}
	if o.Model != "" {
		args = append(args, "--model", o.Model)
	}
	if o.Title != "" {
		args = append(args, "--title", o.Title)
	}
	if o.Message != "" {
		args = append(args, "--", o.Message)
	}
	return args
}

// Run executes a prompt and streams each JSON event to onEvent.
func (c *CLI) Run(ctx context.Context, o RunOptions, onEvent func(RunEvent)) error {
	cmd := exec.CommandContext(ctx, c.Bin, c.runArgs(o)...)
	if d := c.Dir(); d != "" {
		cmd.Dir = d
	}
	if len(o.Env) > 0 {
		cmd.Env = o.Env
	}
	stdout, err := cmd.StdoutPipe()
	if err != nil {
		return fmt.Errorf("opencode: stdout pipe: %w", err)
	}
	var stderr bytes.Buffer
	cmd.Stderr = &stderr
	if err := cmd.Start(); err != nil {
		return fmt.Errorf("opencode: start: %w", err)
	}

	sc := bufio.NewScanner(stdout)
	sc.Buffer(make([]byte, 0, 64*1024), 8*1024*1024)
	for sc.Scan() {
		line := strings.TrimSpace(sc.Text())
		if line == "" || line[0] != '{' {
			continue
		}
		var ev RunEvent
		if json.Unmarshal([]byte(line), &ev) != nil || ev.Type == "" {
			continue
		}
		if onEvent != nil {
			onEvent(ev)
		}
	}

	waitErr := cmd.Wait()
	if waitErr != nil && ctx.Err() == nil {
		msg := strings.TrimSpace(stderr.String())
		if msg == "" {
			msg = waitErr.Error()
		}
		return &RunError{Message: msg}
	}
	return nil
}

func (c *CLI) exec(ctx context.Context, args ...string) ([]byte, error) {
	cmd := exec.CommandContext(ctx, c.Bin, args...)
	if d := c.Dir(); d != "" {
		cmd.Dir = d
	}
	var out, errb bytes.Buffer
	cmd.Stdout = &out
	cmd.Stderr = &errb
	if err := cmd.Run(); err != nil {
		return out.Bytes(), fmt.Errorf("opencode %s: %w: %s", strings.Join(args, " "), err, strings.TrimSpace(errb.String()))
	}
	return out.Bytes(), nil
}

// Models lists available models as "provider/model" identifiers.
func (c *CLI) Models(ctx context.Context) ([]ModelInfo, error) {
	out, err := c.exec(ctx, "models")
	if err != nil {
		return nil, err
	}
	models := make([]ModelInfo, 0, 64)
	for _, ln := range strings.Split(string(out), "\n") {
		ln = strings.TrimSpace(ln)
		if ln == "" {
			continue
		}
		ref, err := ParseModelRef(ln)
		if err != nil {
			continue
		}
		models = append(models, ModelInfo{ID: ref.ModelID, ProviderID: ref.ProviderID, Name: ref.ModelID})
	}
	return models, nil
}
