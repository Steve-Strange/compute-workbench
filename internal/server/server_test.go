package server

import (
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"compute-workbench/internal/protocol"
	"github.com/gorilla/websocket"
)

func TestTerminalLifecycle(t *testing.T) {
	s := New(Config{Token: "test-only"})
	mux := http.NewServeMux()
	mux.HandleFunc("/agent", s.handleAgentWebSocket)
	mux.HandleFunc("/browser", s.handleBrowserWebSocket)
	ts := httptest.NewServer(mux)
	defer ts.Close()
	dial := func(path string) *websocket.Conn {
		t.Helper()
		headers := http.Header{"Origin": {ts.URL}}
		if path == "/browser" {
			headers.Set("Cookie", loginCookie(t, s))
		}
		c, _, err := websocket.DefaultDialer.Dial("ws"+strings.TrimPrefix(ts.URL, "http")+path, headers)
		if err != nil {
			t.Fatal(err)
		}
		t.Cleanup(func() { c.Close() })
		c.SetReadDeadline(time.Now().Add(5 * time.Second))
		return c
	}
	send := func(c *websocket.Conn, m protocol.Message) {
		t.Helper()
		if err := c.WriteJSON(m); err != nil {
			t.Fatal(err)
		}
	}
	receive := func(c *websocket.Conn, kind string) protocol.Message {
		t.Helper()
		var m protocol.Message
		if err := c.ReadJSON(&m); err != nil {
			t.Fatal(err)
		}
		if m.Type != kind {
			t.Fatalf("got %q, want %q", m.Type, kind)
		}
		return m
	}
	first, second := dial("/browser"), dial("/browser")
	receive(first, "state")
	receive(second, "state")
	agent := dial("/agent")
	send(agent, protocol.Message{Type: "hello", Data: "test-only", DeviceID: "demo"})
	receive(first, "device_status")
	receive(second, "device_status")
	open := protocol.Message{Type: "terminal_open", DeviceID: "demo", TerminalID: "term1", Mode: "create", Session: "work", Rows: 30, Cols: 100}
	send(first, open)
	if got := receive(agent, "terminal_open"); got != open {
		t.Fatalf("open changed: %+v", got)
	}
	send(agent, protocol.Message{Type: "terminal_opened", TerminalID: open.TerminalID})
	receive(first, "terminal_opened")
	// A second page cannot close a tab owned by the first.
	send(second, protocol.Message{Type: "terminal_close", TerminalID: open.TerminalID})
	send(second, protocol.Message{Type: "ping"})
	receive(second, "pong")
	send(first, protocol.Message{Type: "terminal_input", TerminalID: open.TerminalID, Data: "pwd\r"})
	receive(agent, "terminal_input")
	frame := protocol.EncodeTerminalFrame(protocol.TypeTerminalExit, open.TerminalID, nil)
	if err := agent.WriteMessage(websocket.BinaryMessage, frame); err != nil {
		t.Fatal(err)
	}
	kind, _, err := first.ReadMessage()
	if err != nil || kind != websocket.BinaryMessage {
		t.Fatal(kind, err)
	}
	s.mu.RLock()
	count := len(s.routes)
	s.mu.RUnlock()
	if count != 0 {
		t.Fatal("stale route on exit")
	}
	open.Mode = "shell"
	open.Session = ""
	send(first, open)
	if got := receive(agent, "terminal_open"); got != open {
		t.Fatal("shell mode not forwarded")
	}
	first.Close()
	receive(agent, "terminal_close")
}
