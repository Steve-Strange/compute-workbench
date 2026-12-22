package main

import (
	"context"
	"flag"
	"fmt"
	"log"
	"os"
	"os/signal"
	"path/filepath"
	"strings"
	"syscall"

	"compute-workbench/internal/agent"
	"compute-workbench/internal/server"
)

func main() {
	if len(os.Args) < 2 {
		usage()
		os.Exit(2)
	}
	switch os.Args[1] {
	case "gateway":
		runGateway(os.Args[2:])
	case "agent":
		runAgent(os.Args[2:])
	default:
		usage()
		os.Exit(2)
	}
}

func runGateway(args []string) {
	flags := flag.NewFlagSet("gateway", flag.ExitOnError)
	listen := flags.String("listen", envOr("WORKBENCH_LISTEN", "127.0.0.1:8787"), "HTTP listen address")
	webDir := flags.String("web-dir", envOr("WORKBENCH_WEB_DIR", "web"), "directory containing the web UI")
	devices := flags.String("devices", os.Getenv("WORKBENCH_DEVICES"), "comma-separated known device ids shown while offline")
	_ = flags.Parse(args)

	ctx, cancel := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer cancel()
	token := requiredToken()
	home, err := os.UserHomeDir()
	if err != nil {
		log.Fatal(err)
	}
	tabFile := envOr("WORKBENCH_TAB_FILE", filepath.Join(home, ".local/state/compute-workbench/tabs.json"))
	if err := server.New(server.Config{Listen: *listen, Token: token, WebDir: *webDir, KnownDevices: splitComma(*devices), TabFile: tabFile}).Run(ctx); err != nil {
		log.Fatal(err)
	}
}

func splitComma(value string) []string {
	if strings.TrimSpace(value) == "" {
		return nil
	}
	parts := strings.Split(value, ",")
	result := make([]string, 0, len(parts))
	for _, part := range parts {
		if part = strings.TrimSpace(part); part != "" {
			result = append(result, part)
		}
	}
	return result
}

func runAgent(args []string) {
	flags := flag.NewFlagSet("agent", flag.ExitOnError)
	gateway := flags.String("gateway", os.Getenv("WORKBENCH_GATEWAY"), "gateway WebSocket URL, e.g. ws://127.0.0.1:8787/api/agent/ws")
	deviceID := flags.String("id", envOr("WORKBENCH_DEVICE_ID", ""), "stable device id")
	label := flags.String("label", envOr("WORKBENCH_DEVICE_LABEL", ""), "display name")
	_ = flags.Parse(args)
	if *gateway == "" {
		log.Fatal("-gateway or WORKBENCH_GATEWAY is required")
	}
	ctx, cancel := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer cancel()
	a := agent.New(agent.Config{GatewayURL: *gateway, DeviceID: *deviceID, Label: *label, Token: requiredToken()})
	if err := a.Run(ctx); err != nil {
		log.Fatal(err)
	}
}

func requiredToken() string {
	token := os.Getenv("WORKBENCH_TOKEN")
	if len(strings.TrimSpace(token)) < 32 {
		log.Fatal("set WORKBENCH_TOKEN to a random secret of at least 32 characters")
	}
	return token
}

func envOr(name, fallback string) string {
	if value := os.Getenv(name); value != "" {
		return value
	}
	return fallback
}

func usage() {
	fmt.Fprintln(os.Stderr, "usage: workbench <gateway|agent> [flags]")
	fmt.Fprintln(os.Stderr, "  gateway  serve the browser UI and accept agents")
	fmt.Fprintln(os.Stderr, "  agent    connect one host's tmux and metrics to a gateway")
}
