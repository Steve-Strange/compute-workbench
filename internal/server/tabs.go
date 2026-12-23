package server

import (
	"encoding/json"
	"os"
	"path/filepath"
	"slices"
	"strings"

	"compute-workbench/internal/protocol"
)

type tabState struct {
	Version uint64            `json:"version"`
	Items   []protocol.TabRef `json:"items"`
}

func loadTabs(cfg Config) tabState {
	var state tabState
	if cfg.TabFile == "" {
		return state
	}
	data, err := os.ReadFile(cfg.TabFile)
	if os.IsNotExist(err) {
		return state
	}
	if err != nil || json.Unmarshal(data, &state) != nil {
		cfg.Logger.Printf("cannot read saved tmux tabs")
		return tabState{}
	}
	return state
}
func saveTabs(path string, state tabState) error {
	if path == "" {
		return nil
	}
	dir := filepath.Dir(path)
	if err := os.MkdirAll(dir, 0700); err != nil {
		return err
	}
	f, err := os.CreateTemp(dir, ".tabs-*")
	if err != nil {
		return err
	}
	defer os.Remove(f.Name())
	err = json.NewEncoder(f).Encode(state)
	if closeErr := f.Close(); err == nil {
		err = closeErr
	}
	if err != nil {
		return err
	}
	return os.Rename(f.Name(), path)
}

// Mutations target a single tab so a stale browser cannot overwrite another
// browser's open list. Published slices are immutable and revisions are ordered.
func (s *Server) updateTabs(client *browserConn, m protocol.Message) {
	key := protocol.TabRef{Device: m.DeviceID, Session: m.Session}
	if key.Device == "" || key.Session == "" || len(key.Session) > 1024 || strings.ContainsAny(key.Session, "\x00\r\n") {
		return
	}
	s.mu.Lock()
	items := s.tabs.Items
	index := slices.Index(items, key)
	next := tabState{Version: s.tabs.Version + 1}
	switch m.Type {
	case "tab_add":
		if index < 0 && s.agents[key.Device] != nil {
			next.Items = append(slices.Clone(items), key)
		}
	case "tab_remove":
		if index >= 0 {
			next.Items = slices.Delete(slices.Clone(items), index, index+1)
		}
	case "tab_move":
		before := len(items)
		if m.TabBefore != nil {
			before = slices.Index(items, *m.TabBefore)
		}
		if index >= 0 && before >= 0 && before != index && before != index+1 {
			next.Items = slices.Delete(slices.Clone(items), index, index+1)
			if before > index {
				before--
			}
			next.Items = slices.Insert(next.Items, before, key)
		}
	}
	if next.Items == nil {
		current := s.tabs
		s.mu.Unlock()
		if m.Type == "tab_move" {
			_ = client.send(protocol.Message{Type: "tabs", Payload: current})
		}
		return
	}
	if err := saveTabs(s.cfg.TabFile, next); err != nil {
		current := s.tabs
		s.mu.Unlock()
		_ = client.send(protocol.Message{Type: "tab_error", Error: "标签同步失败，请检查网关存储"})
		if m.Type == "tab_move" {
			_ = client.send(protocol.Message{Type: "tabs", Payload: current})
		}
		return
	}
	s.tabs = next
	s.mu.Unlock()
	s.broadcast(protocol.Message{Type: "tabs", Payload: next})
}
