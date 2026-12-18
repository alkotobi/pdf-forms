//go:build darwin

package main

/*
#cgo darwin LDFLAGS: -framework Cocoa -framework UniformTypeIdentifiers -framework PDFKit
#include <stdlib.h>

int nvgo_open_pdf(const char *message, char **out_path);
int nvgo_open_image(const char *message, char **out_path);
int nvgo_open_project(const char *message, char **out_path);
int nvgo_open_xlsx(const char *message, char **out_path);
int nvgo_open_folder(const char *message, char **out_path);
int nvgo_save_pdf(const char *message, const char *default_name, char **out_path);
int nvgo_save_project(const char *message, const char *default_name, char **out_path);
int nvgo_print_pdf(const char *path);
*/
import "C"

import "unsafe"

func platformOpenPDF() (string, bool, error) {
	message := C.CString("Open a PDF")
	defer C.free(unsafe.Pointer(message))

	var out *C.char
	if C.nvgo_open_pdf(message, &out) == 0 || out == nil {
		return "", false, nil
	}
	path := C.GoString(out)
	C.free(unsafe.Pointer(out))
	return path, true, nil
}

func platformOpenImage() (string, bool, error) {
	message := C.CString("Choose a background image")
	defer C.free(unsafe.Pointer(message))

	var out *C.char
	if C.nvgo_open_image(message, &out) == 0 || out == nil {
		return "", false, nil
	}
	path := C.GoString(out)
	C.free(unsafe.Pointer(out))
	return path, true, nil
}

func platformSavePDF(defaultName string) (string, bool, error) {
	message := C.CString("Save PDF")
	defer C.free(unsafe.Pointer(message))
	name := C.CString(defaultName)
	defer C.free(unsafe.Pointer(name))

	var out *C.char
	if C.nvgo_save_pdf(message, name, &out) == 0 || out == nil {
		return "", false, nil
	}
	path := C.GoString(out)
	C.free(unsafe.Pointer(out))
	return path, true, nil
}

func platformOpenProject() (string, bool, error) {
	message := C.CString("Open a PDF Forms project")
	defer C.free(unsafe.Pointer(message))

	var out *C.char
	if C.nvgo_open_project(message, &out) == 0 || out == nil {
		return "", false, nil
	}
	path := C.GoString(out)
	C.free(unsafe.Pointer(out))
	return path, true, nil
}

func platformSaveProject(defaultName string) (string, bool, error) {
	message := C.CString("Save project")
	defer C.free(unsafe.Pointer(message))
	name := C.CString(defaultName)
	defer C.free(unsafe.Pointer(name))

	var out *C.char
	if C.nvgo_save_project(message, name, &out) == 0 || out == nil {
		return "", false, nil
	}
	path := C.GoString(out)
	C.free(unsafe.Pointer(out))
	return path, true, nil
}

func platformOpenXLSX() (string, bool, error) {
	message := C.CString("Open an Excel file")
	defer C.free(unsafe.Pointer(message))

	var out *C.char
	if C.nvgo_open_xlsx(message, &out) == 0 || out == nil {
		return "", false, nil
	}
	path := C.GoString(out)
	C.free(unsafe.Pointer(out))
	return path, true, nil
}

func platformOpenFolder() (string, bool, error) {
	message := C.CString("Choose output folder")
	defer C.free(unsafe.Pointer(message))

	var out *C.char
	if C.nvgo_open_folder(message, &out) == 0 || out == nil {
		return "", false, nil
	}
	path := C.GoString(out)
	C.free(unsafe.Pointer(out))
	return path, true, nil
}

func platformPrintPDF(path string) (bool, error) {
	pathC := C.CString(path)
	defer C.free(unsafe.Pointer(pathC))
	return C.nvgo_print_pdf(pathC) != 0, nil
}
