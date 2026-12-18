package controlapi

import (
	"fmt"
	"path/filepath"
	"strings"
)

func (a *API) allowPath(path string) {
	path = cleanPath(path)
	if path == "" {
		return
	}
	a.mu.Lock()
	a.allowedPaths[path] = true
	a.mu.Unlock()
}

func (a *API) allowDir(path string) {
	path = cleanPath(path)
	if path == "" {
		return
	}
	a.mu.Lock()
	a.allowedDirs[path] = true
	a.mu.Unlock()
}

// AllowFile grants access to a user-chosen file path.
func (a *API) AllowFile(path string) { a.allowPath(path) }

// AllowDir grants access to a user-chosen directory.
func (a *API) AllowDir(path string) { a.allowDir(path) }

func (a *API) pathAllowed(path string, wantDir bool) error {
	path = strings.TrimSpace(path)
	if path == "" {
		return fmt.Errorf("path is required")
	}
	clean := cleanPath(path)
	if clean == "" {
		return fmt.Errorf("invalid path")
	}
	resolved := resolvePath(clean)

	a.mu.Lock()
	allowedPaths := copySet(a.allowedPaths)
	allowedDirs := copySet(a.allowedDirs)
	roots := append([]string(nil), a.allowedRoots...)
	a.mu.Unlock()

	if !wantDir {
		if allowedPaths[clean] || allowedPaths[resolved] {
			return nil
		}
	} else {
		if allowedDirs[clean] || allowedDirs[resolved] {
			return nil
		}
	}

	for _, root := range roots {
		if inRoot(clean, root) || inRoot(resolved, root) {
			return nil
		}
	}
	for dir := range allowedDirs {
		if inRoot(clean, dir) || inRoot(resolved, dir) {
			return nil
		}
	}

	if wantDir {
		return fmt.Errorf("path not allowed (choose a folder under ~/.pdf-forms/ai/exports or ~/.pdf-forms/ai/tools): %s", clean)
	}
	return fmt.Errorf("path not allowed (use a user-chosen file or a file under ~/.pdf-forms/ai/tools): %s", clean)
}

func (a *API) filePathAllowed(path string) error { return a.pathAllowed(path, false) }
func (a *API) dirPathAllowed(path string) error  { return a.pathAllowed(path, true) }

func copySet(in map[string]bool) map[string]bool {
	out := make(map[string]bool, len(in))
	for k, v := range in {
		if v {
			out[k] = true
		}
	}
	return out
}

func cleanPath(path string) string {
	path = strings.TrimSpace(path)
	if path == "" {
		return ""
	}
	path = filepath.Clean(path)
	abs, err := filepath.Abs(path)
	if err == nil {
		path = abs
	}
	return filepath.Clean(path)
}

func resolvePath(path string) string {
	path = cleanPath(path)
	if path == "" {
		return ""
	}
	if rp, err := filepath.EvalSymlinks(path); err == nil {
		return cleanPath(rp)
	}
	// For non-existent targets (output dir/file), resolve parent if possible.
	dir := filepath.Dir(path)
	base := filepath.Base(path)
	if rp, err := filepath.EvalSymlinks(dir); err == nil {
		return filepath.Join(cleanPath(rp), base)
	}
	return path
}

func inRoot(path, root string) bool {
	path = cleanPath(path)
	root = cleanPath(root)
	if path == "" || root == "" {
		return false
	}
	rel, err := filepath.Rel(root, path)
	if err != nil {
		return false
	}
	rel = filepath.Clean(rel)
	return rel == "." || (rel != ".." && !strings.HasPrefix(rel, ".."+string(filepath.Separator)))
}
