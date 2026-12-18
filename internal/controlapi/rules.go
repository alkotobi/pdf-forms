package controlapi

import "encoding/json"

func (a *API) rulesRead() toolResponse {
	if a.rules == nil {
		return toolResponse{OK: false, Error: "rules not configured"}
	}
	text, err := a.rules.Read()
	if err != nil {
		return toolResponse{OK: false, Error: err.Error()}
	}
	return toolResponse{OK: true, Data: map[string]any{"path": a.rules.Path, "text": text}}
}

func (a *API) rulesAppend(args json.RawMessage) toolResponse {
	if a.rules == nil {
		return toolResponse{OK: false, Error: "rules not configured"}
	}
	var in struct {
		Rule string `json:"rule"`
	}
	if err := json.Unmarshal(args, &in); err != nil {
		return toolResponse{OK: false, Error: "invalid args: " + err.Error()}
	}
	text, err := a.rules.AppendUserRule(in.Rule)
	if err != nil {
		return toolResponse{OK: false, Error: err.Error()}
	}
	return toolResponse{OK: true, Data: map[string]any{"path": a.rules.Path, "text": text}, Changed: "ai_rules"}
}
