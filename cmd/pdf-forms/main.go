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
	"strings"
	"sync"
	"time"

	nativeview "github.com/GroupMerhab/nativeView/bindings/go"

	"pdf-forms/internal/aichat"
	"pdf-forms/internal/airules"
	"pdf-forms/internal/controlapi"
	"pdf-forms/internal/mcpserver"
	"pdf-forms/internal/opencode"
	"pdf-forms/internal/toolbridge"
	"pdf-forms/internal/webassets"
)

func main() {
	if len(os.Args) > 1 && os.Args[1] == "mcp" {
		if err := runMCP(os.Args[2:]); err != nil {
			fmt.Fprintln(os.Stderr, err)
			os.Exit(1)
		}
		return
	}
	if err := runGUI(os.Args[1:]); err != nil {
		fmt.Fprintln(os.Stderr, err)
		os.Exit(1)
	}
}

func runMCP(args []string) error {
	fs := flag.NewFlagSet("mcp", flag.ContinueOnError)
	controlURL := fs.String("control", os.Getenv("PDF_FORMS_CONTROL_URL"), "control API base URL")
	token := fs.String("token", os.Getenv("PDF_FORMS_CONTROL_TOKEN"), "control API bearer token")
	if err := fs.Parse(args); err != nil {
		return err
	}
	if strings.TrimSpace(*controlURL) == "" || strings.TrimSpace(*token) == "" {
		return errors.New("mcp: --control and --token are required")
	}
	return mcpserver.New(*controlURL, *token).Run(context.Background())
}

func runGUI(args []string) error {
	fs := flag.NewFlagSet("pdf-forms", flag.ContinueOnError)
	devtools := fs.Bool("devtools", false, "enable web inspector")
	if err := fs.Parse(args); err != nil {
		return err
	}

	logger := slog.New(slog.NewTextHandler(os.Stderr, &slog.HandlerOptions{Level: slog.LevelInfo}))

	// Runtime AI rules file.
	rulesPath, err := airules.DefaultPath()
	if err != nil {
		return err
	}
	rules := airules.New(rulesPath)
	if _, err := rules.Ensure(); err != nil {
		logger.Warn("ensure ai rules failed", "err", err)
	}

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

	wd, _ := os.Getwd()
	bridge := toolbridge.New(win, logger)
	home, _ := os.UserHomeDir()
	toolsDir := ""
	exportsDir := ""
	tmpDir := ""
	if home != "" {
		toolsDir = home + "/.pdf-forms/ai/tools"
		exportsDir = home + "/.pdf-forms/ai/exports"
		tmpDir = home + "/.pdf-forms/ai/tmp"
		_ = os.MkdirAll(exportsDir, 0o755)
		_ = os.MkdirAll(tmpDir, 0o755)
	}
	api, err := controlapi.New(controlapi.Config{
		Logger:       logger,
		Bridge:       bridge,
		Rules:        rules,
		ToolsDir:     toolsDir,
		AllowedRoots: []string{exportsDir, tmpDir},
	})
	if err != nil {
		return fmt.Errorf("control api: %w", err)
	}
	grantPickedPath = api.AllowFile
	controlSvc = api
	if err := api.Start(); err != nil {
		return fmt.Errorf("start control api: %w", err)
	}
	defer api.Close()
	logger.Info("control api", "url", api.BaseURL())

	cli := opencode.NewCLI("opencode", wd)
	exe, _ := os.Executable()
	chat := aichat.New(cli, logger, win)
	chat.SetRules(rules)
	chat.SetControl(api.BaseURL(), api.Token(), exe)
	defer chat.Close()

	url := "http://" + listener.Addr().String() + "/"
	logger.Info("open editor", "url", url)
	var loaded sync.Once
	win.OnReady(func(w *nativeview.Window) {
		loaded.Do(func() { w.LoadURL(url) })
	})
	win.OnMessage(func(w *nativeview.Window, event, payload string) {
		if bridge.HandleMessage(event, payload) {
			return
		}
		handleNativeMessage(logger, w, chat, event, payload)
	})
	win.OnClose(func(*nativeview.Window) {
		chat.Close()
		api.Close()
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
