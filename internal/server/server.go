package server

import (
	"context"
	"encoding/json"
	"io"
	"log"
	"net"
	"net/http"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"time"

	"compute-workbench/internal/protocol"
	"github.com/gorilla/websocket"
)

type Config struct {
	TabFile      string
	Listen       string
	Token        string
	WebDir       string
	KnownDevices []string
	Logger       *log.Logger
}

type Server struct {
	browserKey string
	tabs       tabState
	files      map[string]*fileJob
	links      map[string]chan *websocket.Conn
	cfg        Config
	mu         sync.RWMutex
	agents     map[string]*agentConn
	clients    map[*browserConn]struct{}
	snapshots  map[string]any
	routes     map[string]*terminalRoute
	known      map[string]struct{}
	server     *http.Server
}

type agentConn struct {
	server   *Server
	conn     *websocket.Conn
	writeMu  sync.Mutex
	deviceID string
	label    string
}

type browserConn struct {
	server  *Server
	conn    *websocket.Conn
	writeMu sync.Mutex
}

type terminalRoute struct {
	agent   *agentConn
	browser *browserConn
}

var upgrader = websocket.Upgrader{
	ReadBufferSize:  16 * 1024,
	WriteBufferSize: 32 * 1024,
	// Gorilla's default origin check requires browser requests to be same-host.
}

func New(cfg Config) *Server {
	if cfg.Logger == nil {
		cfg.Logger = log.New(os.Stderr, "compute-workbench ", log.LstdFlags)
	}
	return &Server{
		browserKey: newTicket(),
		tabs:       loadTabs(cfg),
		files:      make(map[string]*fileJob),
		links:      make(map[string]chan *websocket.Conn),
		cfg:        cfg,
		agents:     make(map[string]*agentConn),
		clients:    make(map[*browserConn]struct{}),
		snapshots:  make(map[string]any),
		routes:     make(map[string]*terminalRoute),
		known:      knownSet(cfg.KnownDevices),
	}
}

func (s *Server) Run(ctx context.Context) error {
	mux := http.NewServeMux()
	mux.HandleFunc("/api/health", s.handleHealth)
	mux.HandleFunc("/api/login", s.handleLogin)
	mux.HandleFunc("/api/agent/ws", s.handleAgentWebSocket)
	mux.HandleFunc("/api/agent/file", s.handleFileStream)
	mux.HandleFunc("/api/ws", s.handleBrowserWebSocket)
	mux.HandleFunc("/", s.handleStatic)
	s.server = &http.Server{Addr: s.cfg.Listen, Handler: loggingMiddleware(s.cfg.Logger, mux), ReadHeaderTimeout: 10 * time.Second}
	listener, err := net.Listen("tcp", s.cfg.Listen)
	if err != nil {
		return err
	}
	go func() {
		<-ctx.Done()
		shutdownCtx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
		defer cancel()
		_ = s.server.Shutdown(shutdownCtx)
	}()
	s.cfg.Logger.Printf("gateway listening on %s", listener.Addr())
	err = s.server.Serve(listener)
	if err == http.ErrServerClosed {
		return nil
	}
	return err
}

func (s *Server) handleHealth(w http.ResponseWriter, _ *http.Request) {
	writeJSON(w, http.StatusOK, map[string]any{"ok": true, "auth_required": true})
}

func (s *Server) handleLogin(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodPost {
		w.WriteHeader(http.StatusMethodNotAllowed)
		return
	}
	var body struct {
		Token string `json:"token"`
	}
	if err := json.NewDecoder(io.LimitReader(r.Body, 8<<10)).Decode(&body); err != nil || !s.authorizedToken(body.Token) {
		writeJSON(w, http.StatusUnauthorized, map[string]any{"ok": false, "error": "invalid token"})
		return
	}
	// The browser receives a gateway-lifetime session secret, not the agent token.
	http.SetCookie(w, &http.Cookie{Name: "wb_session", Value: s.browserKey, Path: "/api/ws", HttpOnly: true, Secure: r.TLS != nil, SameSite: http.SameSiteStrictMode})
	writeJSON(w, http.StatusOK, map[string]any{"ok": true, "auth": true})
}

func (s *Server) handleAgentWebSocket(w http.ResponseWriter, r *http.Request) {
	conn, err := upgrader.Upgrade(w, r, nil)
	if err != nil {
		return
	}
	agent := &agentConn{server: s, conn: conn}
	conn.SetReadLimit(4 << 20)
	conn.SetReadDeadline(time.Now().Add(10 * time.Second))
	messageType, data, err := conn.ReadMessage()
	if err != nil || messageType != websocket.TextMessage {
		_ = conn.Close()
		return
	}
	var hello protocol.Message
	if json.Unmarshal(data, &hello) != nil || hello.Type != "hello" || !s.authorizedToken(hello.Data) || hello.DeviceID == "" {
		_ = conn.WriteJSON(protocol.Message{Type: "error", Error: "agent authentication failed"})
		_ = conn.Close()
		return
	}
	agent.deviceID = hello.DeviceID
	agent.label = hello.Text
	_ = conn.SetReadDeadline(time.Now().Add(35 * time.Second))
	s.mu.Lock()
	if old := s.agents[agent.deviceID]; old != nil {
		_ = old.conn.Close()
	}
	s.agents[agent.deviceID] = agent
	s.mu.Unlock()
	s.broadcast(protocol.Message{Type: "device_status", DeviceID: agent.deviceID, Text: agent.label, Data: "online"})
	s.cfg.Logger.Printf("agent connected device=%s label=%s", agent.deviceID, agent.label)
	defer func() {
		s.mu.Lock()
		offline := s.agents[agent.deviceID] == agent
		if offline {
			delete(s.agents, agent.deviceID)
		}
		lost := make(map[string]*browserConn)
		for id, route := range s.routes {
			if route.agent == agent {
				delete(s.routes, id)
				lost[id] = route.browser
			}
		}
		s.mu.Unlock()
		for id, browser := range lost {
			_ = browser.send(protocol.Message{Type: "terminal_error", TerminalID: id, Error: "设备连接已断开，请重新打开终端"})
		}
		if offline {
			s.broadcast(protocol.Message{Type: "device_status", DeviceID: agent.deviceID, Text: agent.label, Data: "offline"})
		}
		s.cfg.Logger.Printf("agent disconnected device=%s", agent.deviceID)
		_ = conn.Close()
	}()
	for {
		messageType, data, err := conn.ReadMessage()
		if err != nil {
			return
		}
		if messageType == websocket.BinaryMessage {
			_ = conn.SetReadDeadline(time.Now().Add(35 * time.Second))
			s.routeBinary(agent, data)
			continue
		}
		var message protocol.Message
		if json.Unmarshal(data, &message) == nil {
			_ = conn.SetReadDeadline(time.Now().Add(35 * time.Second))
			s.handleAgentMessage(agent, message)
		}
	}
}

func (s *Server) handleBrowserWebSocket(w http.ResponseWriter, r *http.Request) {
	if !s.authorizedRequest(r) {
		writeJSON(w, http.StatusUnauthorized, map[string]any{"ok": false, "error": "login required"})
		return
	}
	conn, err := upgrader.Upgrade(w, r, nil)
	if err != nil {
		return
	}
	client := &browserConn{server: s, conn: conn}
	conn.SetReadLimit(4 << 20)
	s.mu.Lock()
	s.clients[client] = struct{}{}
	state := s.stateLocked()
	s.mu.Unlock()
	_ = client.send(protocol.Message{Type: "state", Payload: state})
	defer func() {
		s.mu.Lock()
		delete(s.clients, client)
		for _, job := range s.files {
			if job.client == client {
				job.cancel()
			}
		}
		closing := make(map[string]*agentConn)
		for id, route := range s.routes {
			if route.browser == client {
				delete(s.routes, id)
				closing[id] = route.agent
			}
		}
		s.mu.Unlock()
		for id, agent := range closing {
			_ = agent.send(protocol.Message{Type: "terminal_close", TerminalID: id})
		}
		_ = conn.Close()
	}()
	for {
		messageType, data, err := conn.ReadMessage()
		if err != nil {
			return
		}
		if messageType != websocket.TextMessage {
			continue
		}
		var message protocol.Message
		if json.Unmarshal(data, &message) == nil {
			s.handleBrowserMessage(client, message)
		}
	}
}

func (s *Server) handleBrowserMessage(client *browserConn, message protocol.Message) {
	switch message.Type {
	case "tab_add", "tab_remove", "tab_move":
		s.updateTabs(client, message)
		return
	case "file_list", "file_copy", "file_cancel":
		s.fileRequest(client, message)
		return
	}
	if message.Type == "ping" {
		_ = client.send(protocol.Message{Type: "pong"})
		return
	}
	if message.Type == "sessions_request" {
		s.mu.RLock()
		agent := s.agents[message.DeviceID]
		s.mu.RUnlock()
		if agent == nil {
			_ = client.send(protocol.Message{Type: "sessions", DeviceID: message.DeviceID, RequestID: message.RequestID, Error: "设备已离线"})
			return
		}
		_ = agent.send(message)
		return
	}
	if message.Type == "terminal_open" {
		if message.TerminalID == "" || len(message.TerminalID) > 128 || message.DeviceID == "" {
			return
		}
		s.mu.Lock()
		if s.routes[message.TerminalID] != nil {
			s.mu.Unlock()
			_ = client.send(protocol.Message{Type: "terminal_error", TerminalID: message.TerminalID, Error: "终端 ID 已存在"})
			return
		}
		agent := s.agents[message.DeviceID]
		if agent != nil {
			s.routes[message.TerminalID] = &terminalRoute{agent: agent, browser: client}
		}
		s.mu.Unlock()
		if agent == nil {
			_ = client.send(protocol.Message{Type: "terminal_error", TerminalID: message.TerminalID, Error: "device is offline"})
			return
		}
		if err := agent.send(message); err != nil {
			s.routeControl(agent, protocol.Message{Type: "terminal_error", TerminalID: message.TerminalID, Error: "发送终端请求失败"})
		}
		return
	}
	switch message.Type {
	case "terminal_input", "terminal_resize", "terminal_close":
		s.mu.Lock()
		route := s.routes[message.TerminalID]
		if route == nil || route.browser != client {
			s.mu.Unlock()
			return
		}
		if message.Type == "terminal_close" {
			delete(s.routes, message.TerminalID)
		}
		s.mu.Unlock()
		_ = route.agent.send(message)
	}
}

func (s *Server) handleAgentMessage(agent *agentConn, message protocol.Message) {
	switch message.Type {
	case "file_result":
		s.fileResult(agent, message)
	case "heartbeat":
		s.mu.Lock()
		s.snapshots[agent.deviceID] = message.Payload
		s.mu.Unlock()
		s.broadcast(protocol.Message{Type: "snapshot", DeviceID: agent.deviceID, Payload: message.Payload})
	case "sessions", "terminal_opened", "terminal_error":
		s.routeControl(agent, message)
	}
}

func (s *Server) routeControl(agent *agentConn, message protocol.Message) {
	if message.TerminalID != "" {
		s.mu.Lock()
		route := s.routes[message.TerminalID]
		if route != nil && route.agent == agent && message.Type == "terminal_error" {
			delete(s.routes, message.TerminalID)
		}
		s.mu.Unlock()
		if route != nil && route.agent == agent {
			_ = route.browser.send(message)
		}
		return
	}
	// Session lists are request-scoped in the UI. Broadcasting only the small
	// response keeps the protocol simple while preserving a fast path.
	s.broadcast(protocol.Message{Type: message.Type, DeviceID: agent.deviceID, RequestID: message.RequestID, Payload: message.Payload, Error: message.Error})
}

func (s *Server) routeBinary(agent *agentConn, data []byte) {
	kind, terminalID, _, err := protocol.DecodeTerminalFrame(data)
	if err != nil {
		return
	}
	s.mu.Lock()
	route := s.routes[terminalID]
	if route != nil && route.agent == agent && kind == protocol.TypeTerminalExit {
		delete(s.routes, terminalID)
	}
	s.mu.Unlock()
	if route != nil && route.agent == agent {
		_ = route.browser.sendBinary(data)
	}
}

func (s *Server) stateLocked() map[string]any {
	devices := make([]map[string]any, 0, len(s.agents)+len(s.known))
	for id := range s.known {
		agent := s.agents[id]
		label := id
		if agent != nil {
			label = agent.label
		}
		devices = append(devices, map[string]any{"device_id": id, "label": label, "online": agent != nil, "snapshot": s.snapshots[id]})
	}
	for id, agent := range s.agents {
		if _, exists := s.known[id]; !exists {
			devices = append(devices, map[string]any{"device_id": id, "label": agent.label, "online": true, "snapshot": s.snapshots[id]})
		}
	}
	return map[string]any{"devices": devices, "tabs": s.tabs, "tab_reordering": true}
}

func knownSet(devices []string) map[string]struct{} {
	result := make(map[string]struct{}, len(devices))
	for _, device := range devices {
		device = strings.TrimSpace(device)
		if device != "" {
			result[device] = struct{}{}
		}
	}
	return result
}

func (s *Server) broadcast(message protocol.Message) {
	s.mu.RLock()
	clients := make([]*browserConn, 0, len(s.clients))
	for client := range s.clients {
		clients = append(clients, client)
	}
	s.mu.RUnlock()
	for _, client := range clients {
		_ = client.send(message)
	}
}

func (a *agentConn) send(message protocol.Message) error {
	a.writeMu.Lock()
	defer a.writeMu.Unlock()
	_ = a.conn.SetWriteDeadline(time.Now().Add(10 * time.Second))
	return a.conn.WriteJSON(message)
}

func (b *browserConn) send(message protocol.Message) error {
	b.writeMu.Lock()
	defer b.writeMu.Unlock()
	_ = b.conn.SetWriteDeadline(time.Now().Add(10 * time.Second))
	return b.conn.WriteJSON(message)
}

func (b *browserConn) sendBinary(data []byte) error {
	b.writeMu.Lock()
	defer b.writeMu.Unlock()
	_ = b.conn.SetWriteDeadline(time.Now().Add(10 * time.Second))
	return b.conn.WriteMessage(websocket.BinaryMessage, data)
}

func (s *Server) authorizedToken(token string) bool {
	return token != "" && token == s.cfg.Token
}

func (s *Server) authorizedRequest(r *http.Request) bool {
	cookie, err := r.Cookie("wb_session")
	return err == nil && cookie.Value == s.browserKey
}

func (s *Server) handleStatic(w http.ResponseWriter, r *http.Request) {
	root := s.cfg.WebDir
	if root == "" {
		root = "web"
	}
	relative := filepath.Clean(strings.TrimPrefix(r.URL.Path, "/"))
	if relative == "." || relative == "" {
		relative = "index.html"
	}
	switch relative {
	case "index.html", "app.js", "style.css", "mark.svg", "stack.svg", "vendor/xterm.js", "vendor/addon-fit.js", "vendor/xterm.css":
	default:
		http.NotFound(w, r)
		return
	}
	path := filepath.Join(root, relative)
	if _, err := os.Stat(path); err != nil {
		http.NotFound(w, r)
		return
	}
	file, err := os.Open(path)
	if err != nil {
		http.NotFound(w, r)
		return
	}
	defer file.Close()
	info, err := file.Stat()
	if err != nil || info.IsDir() {
		http.NotFound(w, r)
		return
	}
	http.ServeContent(w, r, filepath.Base(path), info.ModTime(), file)
}

func writeJSON(w http.ResponseWriter, status int, value any) {
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(status)
	_ = json.NewEncoder(w).Encode(value)
}

func loggingMiddleware(logger *log.Logger, next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("X-Content-Type-Options", "nosniff")
		w.Header().Set("Content-Security-Policy", "frame-ancestors 'none'")
		w.Header().Set("Referrer-Policy", "no-referrer")
		if !strings.HasPrefix(r.URL.Path, "/api/ws") && !strings.HasPrefix(r.URL.Path, "/api/agent/ws") {
			logger.Printf("%s %s", r.Method, r.URL.Path)
		}
		next.ServeHTTP(w, r)
	})
}
