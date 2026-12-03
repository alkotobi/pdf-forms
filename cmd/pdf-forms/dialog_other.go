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
