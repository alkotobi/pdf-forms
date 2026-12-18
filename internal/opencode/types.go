package opencode

import "fmt"
import "strings"

// ModelRef identifies a model by provider and model id.
type ModelRef struct {
	ProviderID string `json:"providerID"`
	ModelID    string `json:"modelID"`
}

func ParseModelRef(s string) (*ModelRef, error) {
	s = strings.TrimSpace(s)
	if s == "" {
		return nil, nil
	}
	i := strings.Index(s, "/")
	if i <= 0 || i == len(s)-1 {
		return nil, fmt.Errorf("opencode: invalid model %q, expected provider/model", s)
	}
	return &ModelRef{ProviderID: s[:i], ModelID: s[i+1:]}, nil
}

func (m ModelRef) String() string { return m.ProviderID + "/" + m.ModelID }

type ModelInfo struct {
	ProviderID string `json:"providerID"`
	ID         string `json:"id"`
	Name       string `json:"name,omitempty"`
}

// RunEvent is one JSON object emitted by `opencode run --format json`.
type RunEvent struct {
	Type      string `json:"type"`
	SessionID string `json:"sessionID"`
	// Part carries the event payload; kept raw for minimal coupling.
	Part map[string]any `json:"part"`
}

// RunOptions configures a single prompt invocation.
type RunOptions struct {
	SessionID string
	Message   string
	Model     string
	Title     string
	Env       []string
}

// RunError reports a failed `opencode run`.
type RunError struct{ Message string }

func (e *RunError) Error() string { return e.Message }
