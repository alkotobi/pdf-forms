package mcpserver

func toolDefs() []map[string]any {
	// Schemas are intentionally small; control API validates.
	obj := func(props map[string]any, required ...string) map[string]any {
		s := map[string]any{"type": "object", "properties": props}
		if len(required) > 0 {
			s["required"] = required
		}
		return s
	}
	str := map[string]any{"type": "string"}
	num := map[string]any{"type": "number"}
	arr := func(items map[string]any) map[string]any { return map[string]any{"type": "array", "items": items} }
	anyObj := map[string]any{"type": "object"}

	tool := func(name, desc string, schema map[string]any) map[string]any {
		return map[string]any{"name": name, "description": desc, "inputSchema": schema}
	}

 	return []map[string]any{
 		tool("document_status", "Get current open document status (name/pages/fields/mode/dirty/selection).", obj(map[string]any{})),
 		tool("document_snapshot", "Get full document snapshot: pages, fields, page styles, preview values, selection.", obj(map[string]any{})),
 		tool("document_see_screen", "Render selected/current page as PNG (base64) plus full snapshot. Args: page?, maxWidth?, maxBytes?.", obj(map[string]any{"page": num, "maxWidth": num, "maxBytes": num})),
 		tool("document_open_pdf_path", "Open a local PDF file by absolute path.", obj(map[string]any{"path": str}, "path")),
		tool("document_new_blank", "Create a new blank US Letter PDF.", obj(map[string]any{})),
		tool("document_export_pdf", "Export the current document as AcroForm PDF (save dialog).", obj(map[string]any{})),
		tool("document_export_filled_pdf", "Export filled/flattened PDF using preview values (save dialog).", obj(map[string]any{"name": str})),
		tool("document_export_filled_pdf_bytes", "Export filled/flattened PDF and return bytesBase64 (no dialog).", obj(map[string]any{"name": str})),
		tool("document_save_project", "Save the current project sidecar (.pdfproj.json).", obj(map[string]any{})),
		tool("mode_set", "Set mode: design or preview.", obj(map[string]any{"mode": str}, "mode")),
		tool("zoom_set", "Set zoom factor (e.g. 1.0).", obj(map[string]any{"zoom": num}, "zoom")),
		tool("zoom_fit", "Fit document width.", obj(map[string]any{})),
		tool("undo", "Undo last change.", obj(map[string]any{})),
		tool("redo", "Redo last undone change.", obj(map[string]any{})),
		tool("page_list", "List pages with size/rotation/crop.", obj(map[string]any{})),
		tool("page_select", "Select a page by index (0-based).", obj(map[string]any{"page": num}, "page")),
		tool("page_set_background_color", "Set page background color (#rrggbb).", obj(map[string]any{"page": num, "color": str}, "page", "color")),
		tool("page_reset_background", "Reset page background style.", obj(map[string]any{"page": num}, "page")),
		tool("field_list", "List all fields with properties.", obj(map[string]any{})),
		tool("field_select", "Select a field by id or name.", obj(map[string]any{"id": str, "name": str})),
		tool("field_add_text", "Add a text field. rect is normalized [0..1] top-left: {x,y,w,h}.", obj(map[string]any{"page": num, "rect": anyObj}, "page", "rect")),
		tool("field_add_barcode", "Add a barcode field. rect is normalized [0..1] top-left: {x,y,w,h}.", obj(map[string]any{"page": num, "rect": anyObj}, "page", "rect")),
		tool("field_update", "Update a field by id or name. patch may include name,type,required,readOnly,fontFamily,fontSize,bold,italic,borderWidth,borderColor,backgroundColor,textColor,defaultValue,sourceFieldId,barcodeFormat.", obj(map[string]any{"id": str, "name": str, "patch": anyObj}, "patch")),
		tool("field_rename", "Rename a field by id or name.", obj(map[string]any{"id": str, "name": str, "newName": str}, "newName")),
		tool("field_delete", "Delete an editor field by id or name (source fields cannot be deleted).", obj(map[string]any{"id": str, "name": str})),
		tool("field_copy", "Copy a field.", obj(map[string]any{"id": str})),
		tool("field_paste", "Paste copied field.", obj(map[string]any{})),
		tool("field_duplicate", "Duplicate a field.", obj(map[string]any{"id": str})),
		tool("field_nudge", "Move editor field by dx/dy in normalized page units.", obj(map[string]any{"id": str, "name": str, "dx": num, "dy": num})),
		tool("field_set_preview_value", "Set preview/fill value for a text/multiline field.", obj(map[string]any{"id": str, "name": str, "value": str}, "value")),
		tool("field_fill_many", "Fill many fields. values is {fieldNameOrId: value}. Reports missing.", obj(map[string]any{"values": anyObj}, "values")),
		tool("ai_rules_read", "Read runtime AI rules (~/.pdf-forms/ai/AGENTS.md).", obj(map[string]any{})),
		tool("ai_rules_append_user_rule", "Append a user rule to runtime AI rules.", obj(map[string]any{"rule": str}, "rule")),
		tool("excel_read", "Read local Excel .xlsx file (sheet/columns/rows).", obj(map[string]any{"path": str, "sheet": str, "headerRow": num, "maxRows": num}, "path")),
		tool("mapping_suggest", "Suggest mapping from Excel columns to PDF field names.", obj(map[string]any{"columns": arr(str), "fields": arr(str)}, "columns")),
		tool("batch_preview", "Preview batch fill: resolve mapping and show sample rows.", obj(map[string]any{"source": anyObj, "targets": arr(anyObj), "output": anyObj, "limit": num})),
		tool("batch_fill_save", "Batch fill from Excel rows and save filled PDFs. source={path,sheet,headerRow,maxRows}, targets=[{column,field,transform}], output={dir,nameTemplate,overwrite}.", obj(map[string]any{"source": anyObj, "targets": arr(anyObj), "output": anyObj, "limit": num})),
		tool("python_tool_list", "List local Python tools in ~/.pdf-forms/ai/tools.", obj(map[string]any{})),
		tool("python_tool_write", "Write a Python tool file under ~/.pdf-forms/ai/tools.", obj(map[string]any{"name": str, "content": str}, "name", "content")),
		tool("python_tool_run", "Run a Python tool by name (python3, no shell). args is string array.", obj(map[string]any{"name": str, "args": arr(str), "timeoutSec": num}, "name")),
	}
}
