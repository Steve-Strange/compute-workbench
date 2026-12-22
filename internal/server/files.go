package server

import (
	"context"
	"crypto/rand"
	"encoding/hex"
	"net/http"
	"strings"
	"time"

	"compute-workbench/internal/protocol"
	"github.com/gorilla/websocket"
)

// Only metadata traverses the terminal socket. Each copy pairs two outbound
// file connections with one-use tickets issued to the corresponding agents.
type fileJob struct {
	client   *browserConn
	from, to *agentConn
	reply    chan protocol.Message
	cancel   context.CancelFunc
}

func newTicket() string {
	var buf [24]byte
	if _, err := rand.Read(buf[:]); err != nil {
		panic(err)
	}
	return hex.EncodeToString(buf[:])
}

func (s *Server) handleFileStream(w http.ResponseWriter, r *http.Request) {
	ticket := strings.TrimPrefix(r.Header.Get("Authorization"), "Bearer ")
	s.mu.Lock()
	ch := s.links[ticket]
	delete(s.links, ticket)
	s.mu.Unlock()
	if ch == nil {
		http.Error(w, "invalid transfer", http.StatusUnauthorized)
		return
	}
	conn, err := upgrader.Upgrade(w, r, nil)
	if err != nil {
		return
	}
	conn.SetReadLimit(512 << 10)
	select {
	case ch <- conn:
	case <-time.After(10 * time.Second):
		conn.Close()
	}
}

func (s *Server) fileResult(a *agentConn, m protocol.Message) {
	s.mu.RLock()
	j := s.files[m.RequestID]
	s.mu.RUnlock()
	if j == nil || (a != j.from && a != j.to) || (j.to != nil && a != j.to && m.Error == "") {
		return
	}
	m.DeviceID = a.deviceID
	select {
	case j.reply <- m:
	default:
	}
}

func (s *Server) fileRequest(client *browserConn, m protocol.Message) {
	id := m.RequestID
	if id == "" || len(id) > 128 {
		return
	}
	s.mu.Lock()
	if m.Type == "file_cancel" {
		if j := s.files[id]; j != nil && j.client == client {
			j.cancel()
		}
		s.mu.Unlock()
		return
	}
	src := s.agents[m.DeviceID]
	var dst *agentConn
	copyFile := m.Type == "file_copy"
	if copyFile && m.File != nil {
		dst = s.agents[m.File.Target]
	}
	problem := ""
	switch {
	case m.File == nil || m.File.Size < 0 || m.File.Size > 1<<53 || len(m.File.Path) > 4096 || len(m.File.Dir) > 4096:
		problem = "文件请求无效"
	case src == nil || copyFile && dst == nil:
		problem = "设备离线"
	case copyFile && src == dst:
		problem = "请选择两台不同的设备"
	case s.files[id] != nil || len(s.files) >= 32:
		problem = "已有文件请求正在处理，请稍后重试"
	}
	if problem != "" {
		s.mu.Unlock()
		_ = client.send(protocol.Message{Type: "file_result", RequestID: id, Error: problem})
		return
	}
	ctx, cancel := context.WithCancel(context.Background())
	j := &fileJob{client: client, from: src, to: dst, reply: make(chan protocol.Message, 1), cancel: cancel}
	s.files[id] = j
	s.mu.Unlock()
	go func() {
		result := s.runFileJob(ctx, j, m)
		cancel()
		s.mu.Lock()
		delete(s.files, id)
		s.mu.Unlock()
		result.Type = "file_result"
		result.RequestID = id
		_ = client.send(result)
	}()
}

func (s *Server) runFileJob(ctx context.Context, j *fileJob, m protocol.Message) protocol.Message {
	failure := func(text string) protocol.Message { return protocol.Message{Error: text} }
	deadline := time.NewTimer(25 * time.Second)
	defer deadline.Stop()
	var src, dst *websocket.Conn
	var incoming, outgoing chan *websocket.Conn
	var relay chan error
	defer func() {
		if src != nil {
			src.Close()
		}
		if dst != nil {
			dst.Close()
		}
	}()
	// Construct the request here. The browser cannot supply agent tickets.
	req := protocol.Message{Type: "file_list", RequestID: m.RequestID, File: m.File}
	if j.to != nil {
		incoming, outgoing = make(chan *websocket.Conn), make(chan *websocket.Conn)
		a, b := newTicket(), newTicket()
		s.mu.Lock()
		s.links[a], s.links[b] = incoming, outgoing
		s.mu.Unlock()
		defer func() { s.mu.Lock(); delete(s.links, a); delete(s.links, b); s.mu.Unlock() }()
		req.Type, req.Data = "file_receive", b
		if j.to.send(req) != nil {
			return failure("目标设备连接中断")
		}
		req.Type, req.Data = "file_send", a
	}
	if j.from.send(req) != nil {
		return failure("源设备连接中断")
	}
	for {
		select {
		case <-ctx.Done():
			return failure("传输已取消，请核对目标目录")
		case <-deadline.C:
			return failure("文件请求超时，请刷新目录")
		case res := <-j.reply:
			return res
		case src = <-incoming:
			incoming = nil
		case dst = <-outgoing:
			outgoing = nil
		case err := <-relay:
			if err != nil {
				return failure("文件流中断，请检查设备连接")
			}
			relay = nil
			deadline.Reset(30 * time.Second)
			continue
		}
		if src != nil && dst != nil && relay == nil && !deadline.Stop() {
			return failure("文件连接超时")
		}
		if src != nil && dst != nil && relay == nil {
			relay = make(chan error, 1)
			go func(done chan error) { done <- relayFile(src, dst, j.client, m.RequestID, m.File.Size) }(relay)
		}
	}
}

func relayFile(src, dst *websocket.Conn, client *browserConn, id string, size int64) error {
	var done int64
	last := time.Now()
	for {
		src.SetReadDeadline(time.Now().Add(90 * time.Second))
		kind, data, err := src.ReadMessage()
		if err != nil {
			return err
		}
		if kind == websocket.BinaryMessage {
			done += int64(len(data))
			if done > size {
				return websocket.ErrReadLimit
			}
		}
		dst.SetWriteDeadline(time.Now().Add(90 * time.Second))
		if err = dst.WriteMessage(kind, data); err != nil {
			return err
		}
		if kind == websocket.TextMessage {
			return nil
		}
		if time.Since(last) > 300*time.Millisecond {
			_ = client.send(protocol.Message{Type: "file_progress", RequestID: id, Payload: done})
			last = time.Now()
		}
	}
}
