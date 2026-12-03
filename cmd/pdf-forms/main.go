// Command pdf-forms launches the desktop PDF forms editor.
package main

import (
	"context"
	"errors"
	"flag"
	"fmt"
	"log/slog"
	"net"
	"net/http"
	"os"
	"runtime"
	"sync"
	"time"

	nativeview "github.com/GroupMerhab/nativeView/bindings/go"

	"pdf-forms/internal/webassets"
)

func main() {
	if err := run(); err != nil {
		fmt.Fprintln(os.Stderr, err)
		os.Exit(1)
	}
}

func run() error {
	devtools := flag.Bool("devtools", false, "enable web inspector")
	flag.Parse()

	logger := slog.New(slog.NewTextHandler(os.Stderr, &slog.HandlerOptions{Level: slog.LevelInfo}))

	handler, err := webassets.Handler()
	if err != nil {
		return err
	}

	listener, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		return fmt.Errorf("listen local UI server: %w", err)
	}
	server := &http.Server{
		Handler:           handler,
		ReadHeaderTimeout: 5 * time.Second,
	}
	serveErr := make(chan error, 1)
	go func() {
		if err := server.Serve(listener); err != nil && !errors.Is(err, http.ErrServerClosed) {
			serveErr <- err
		}
	}()
	defer func() {
		ctx, cancel := context.WithTimeout(context.Background(), 3*time.Second)
		defer cancel()
		_ = server.Shutdown(ctx)
	}()

	// AppKit requires the native event loop on the OS main thread.
	runtime.LockOSThread()

	app, err := nativeview.NewApp()
	if err != nil {
		return fmt.Errorf("create native app: %w", err)
	}
	defer app.Destroy()

	go func() {
		if err := <-serveErr; err != nil {
			logger.Error("local UI server failed", "err", err)
			app.Quit()
		}
	}()

	win, err := app.CreateWindow(nativeview.WindowConfig{
		Title:     "PDF Forms",
		Width:     1280,
		Height:    860,
		MinWidth:  900,
		MinHeight: 600,
		Resizable: true,
		DevTools:  *devtools,
	})
	if err != nil {
		return fmt.Errorf("create window: %w", err)
	}

	url := "http://" + listener.Addr().String() + "/"
	logger.Info("open editor", "url", url)
	var loaded sync.Once
	win.OnReady(func(w *nativeview.Window) {
		loaded.Do(func() { w.LoadURL(url) })
	})
	win.OnMessage(func(w *nativeview.Window, event, payload string) {
		handleNativeMessage(logger, w, event, payload)
	})
	win.OnClose(func(*nativeview.Window) {
		app.Quit()
	})
	win.Show()

	app.Run()

	select {
	case err := <-serveErr:
		return fmt.Errorf("serve UI: %w", err)
	default:
		return nil
	}
}
