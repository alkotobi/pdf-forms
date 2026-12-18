package controlapi

import (
	"encoding/json"

	"pdf-forms/internal/excelreader"
)

func (a *API) excelRead(args json.RawMessage) toolResponse {
	var in excelreader.ReadArgs
	if len(args) > 0 {
		if err := json.Unmarshal(args, &in); err != nil {
			return toolResponse{OK: false, Error: "invalid args: " + err.Error()}
		}
	}
	if err := a.filePathAllowed(in.Path); err != nil {
		return toolResponse{OK: false, Error: err.Error()}
	}
	res, err := excelreader.Read(in)
	if err != nil {
		return toolResponse{OK: false, Error: err.Error()}
	}
	return toolResponse{OK: true, Data: res}
}
