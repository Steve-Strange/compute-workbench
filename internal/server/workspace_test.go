package server

import (
	"bytes"
	"context"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"testing"
	"time"

	"compute-workbench/internal/agent"
	"compute-workbench/internal/protocol"
	"github.com/gorilla/websocket"
)

func TestSharedTabsAndFiles(t *testing.T) {
	root := t.TempDir()
	t.Setenv("WORKBENCH_FILE_ROOT", root)
	if err := os.Mkdir(root+"/out", 0700); err != nil {
		t.Fatal(err)
	}
	data := bytes.Repeat([]byte("hello世界\x00"), 100000)
	if err := os.WriteFile(root+"/样例.bin", data, 0600); err != nil {
		t.Fatal(err)
	}
	if err := os.Symlink(root, root+"/link"); err != nil {
		t.Fatal(err)
	}
	cfg := Config{Token: "test-only", TabFile: root + "/.tabs.json"}
	s := New(cfg)
	mux := http.NewServeMux()
	mux.HandleFunc("/api/agent/ws", s.handleAgentWebSocket)
	mux.HandleFunc("/api/agent/file", s.handleFileStream)
	mux.HandleFunc("/api/ws", s.handleBrowserWebSocket)
	ts := httptest.NewServer(mux)
	defer ts.Close()
	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()
	base := "ws" + strings.TrimPrefix(ts.URL, "http")
	for _, id := range []string{"one", "two"} {
		a := agent.New(agent.Config{GatewayURL: base + "/api/agent/ws", DeviceID: id, Token: cfg.Token})
		go a.Run(ctx)
	}
	for i := 0; i < 300; i++ {
		s.mu.RLock()
		count := len(s.agents)
		s.mu.RUnlock()
		if count == 2 {
			break
		}
		if i == 299 {
			t.Fatal("agents did not connect")
		}
		time.Sleep(10 * time.Millisecond)
	}
	dial := func() *websocket.Conn {
		c, _, e := websocket.DefaultDialer.Dial(base+"/api/ws", http.Header{"Cookie": {loginCookie(t, s)}, "Origin": {ts.URL}})
		if e != nil {
			t.Fatal(e)
		}
		t.Cleanup(func() { c.Close() })
		return c
	}
	receive := func(c *websocket.Conn, kind string) protocol.Message {
		c.SetReadDeadline(time.Now().Add(10 * time.Second))
		for {
			var m protocol.Message
			if err := c.ReadJSON(&m); err != nil {
				t.Fatal(err)
			}
			if m.Type == kind {
				return m
			}
		}
	}
	a, b := dial(), dial()
	receive(a, "state")
	receive(b, "state")
	send := func(c *websocket.Conn, m protocol.Message) {
		t.Helper()
		if err := c.WriteJSON(m); err != nil {
			t.Fatal(err)
		}
	}
	update := protocol.Message{Type: "tab_add", DeviceID: "one", Session: "demo"}
	send(a, update)
	receive(b, "tabs")
	send(a, update)
	// A duplicate add has no acknowledgement. Wait for the gateway to
	// process it on A before sending a conflicting operation on B.
	send(a, protocol.Message{Type: "ping"})
	receive(a, "pong")
	restored := New(cfg)
	if restored.tabs.Version != 1 || len(restored.tabs.Items) != 1 || restored.tabs.Items[0].Session != "demo" {
		t.Fatal("tabs not persisted")
	}
	update.Type = "tab_remove"
	send(b, update)
	receive(b, "tabs")
	if tabs := New(cfg).tabs; tabs.Version != 2 || len(tabs.Items) != 0 {
		t.Fatal("tab removal not persisted")
	}
	// Session names can coincide on different hosts. Move only the requested tab.
	tabs := []protocol.TabRef{
		{Device: "one", Session: "demo"},
		{Device: "one", Session: "extra"},
		{Device: "two", Session: "demo"},
	}
	for _, tab := range tabs {
		send(a, protocol.Message{Type: "tab_add", DeviceID: tab.Device, Session: tab.Session})
		receive(b, "tabs")
	}
	move := protocol.Message{Type: "tab_move", DeviceID: "two", Session: "demo", TabBefore: &tabs[0]}
	send(a, move)
	broadcast := receive(b, "tabs").Payload.(map[string]any)
	if broadcast["items"].([]any)[0].(map[string]any)["device_id"] != "two" {
		t.Fatalf("second browser did not receive the move: %v", broadcast)
	}
	expected := []protocol.TabRef{tabs[2], tabs[0], tabs[1]}
	moved := New(cfg).tabs
	if !slices.Equal(moved.Items, expected) {
		t.Fatalf("unexpected persisted order: %v", moved.Items)
	}
	move.TabBefore = &protocol.TabRef{Device: "one", Session: "already-closed"}
	send(b, move)
	receive(b, "tabs")
	if after := New(cfg).tabs; after.Version != moved.Version || !slices.Equal(after.Items, expected) {
		t.Fatalf("stale move changed the shared tabs: %v", after)
	}
	move.TabBefore = nil
	send(b, move)
	receive(b, "tabs")
	if after := New(cfg).tabs; !slices.Equal(after.Items, tabs) {
		t.Fatalf("move to end not persisted: %v", after.Items)
	}
	spec := &protocol.FileSpec{Path: "", Target: "two", Dir: "out"}
	request := func(kind string) protocol.Message {
		if err := a.WriteJSON(protocol.Message{Type: kind, File: spec, RequestID: newTicket(), DeviceID: "one"}); err != nil {
			t.Fatal(err)
		}
		return receive(a, "file_result")
	}
	if result := request("file_list"); result.Error != "" || len(result.Payload.([]any)) != 2 {
		t.Fatal(result.Error)
	}
	for _, bad := range []string{"..", "/tmp", "link", ".ssh", "out/.."} {
		spec.Path = bad
		if request("file_list").Error == "" {
			t.Fatal("unexpected path", bad)
		}
	}
	spec.Path = "样例.bin"
	spec.Size = int64(len(data))
	if res := request("file_copy"); res.Error != "" {
		t.Fatal(res.Error)
	}
	got, err := os.ReadFile(root + "/out/样例.bin")
	if err != nil || !bytes.Equal(got, data) {
		t.Fatal("copy mismatch", err)
	}
	if res := request("file_copy"); res.Error == "" {
		t.Fatal("overwrote destination")
	}
	os.WriteFile(root+"/empty", nil, 0600)
	spec.Path = "empty"
	spec.Size = 0
	if res := request("file_copy"); res.Error != "" {
		t.Fatal(res.Error)
	}
	if info, err := os.Stat(root + "/out/empty"); err != nil || info.Size() != 0 {
		t.Fatal("missing empty file")
	}
	if files, _ := filepath.Glob(root + "/out/.cwb-part-*"); len(files) != 0 {
		t.Fatal("left partial files")
	}
}
