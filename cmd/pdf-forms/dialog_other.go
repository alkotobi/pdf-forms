//go:build !darwin

package main

import "errors"

func platformOpenPDF() (string, bool, error) {
	return "", false, errors.New("native file dialogs are not supported on this platform")
}

func platformOpenImage() (string, bool, error) {
	return "", false, errors.New("native file dialogs are not supported on this platform")
}

func platformSavePDF(string) (string, bool, error) {
	return "", false, errors.New("native file dialogs are not supported on this platform")
}

func platformOpenProject() (string, bool, error) {
	return "", false, errors.New("native file dialogs are not supported on this platform")
}

func platformSaveProject(string) (string, bool, error) {
	return "", false, errors.New("native file dialogs are not supported on this platform")
}

func platformOpenXLSX() (string, bool, error) {
	return "", false, errors.New("native file dialogs are not supported on this platform")
}

func platformOpenFolder() (string, bool, error) {
	return "", false, errors.New("native file dialogs are not supported on this platform")
}

func platformPrintPDF(string) (bool, error) {
	return false, errors.New("native printing is not supported on this platform")
}
