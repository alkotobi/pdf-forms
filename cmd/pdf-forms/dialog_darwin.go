//go:build darwin

package main

/*
#cgo darwin LDFLAGS: -framework Cocoa -framework UniformTypeIdentifiers
#include <stdlib.h>

int nvgo_open_pdf(const char *message, char **out_path);
int nvgo_open_image(const char *message, char **out_path);
int nvgo_save_pdf(const char *message, const char *default_name, char **out_path);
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
