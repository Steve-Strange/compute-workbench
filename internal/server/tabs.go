package server

import (
	"encoding/json"
	"os"
	"path/filepath"
	"strings"

	"compute-workbench/internal/protocol"
)

type tab struct {
	Device  string `json:"device_id"`
	Session string `json:"session"`
}
type tabState struct {
	Version uint64 `json:"version"`
	Items   []tab  `json:"items"`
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
	key := tab{m.DeviceID, m.Session}
	if key.Device == "" || key.Session == "" || len(key.Session) > 1024 || strings.ContainsAny(key.Session, "\x00\r\n") {
		return
	}
	s.mu.Lock()
	next := tabState{Version: s.tabs.Version + 1, Items: make([]tab, 0, len(s.tabs.Items)+1)}
	found := false
	for _, item := range s.tabs.Items {
		if item == key {
			found = true
			if m.Type == "tab_remove" {
				continue
			}
		}
		next.Items = append(next.Items, item)
	}
	if m.Type == "tab_add" && !found && s.agents[key.Device] != nil {
		next.Items = append(next.Items, key)
	}
	if len(next.Items) == len(s.tabs.Items) {
		s.mu.Unlock()
		return
	}
	if err := saveTabs(s.cfg.TabFile, next); err != nil {
		s.mu.Unlock()
		_ = client.send(protocol.Message{Type: "tab_error", Error: "标签同步失败，请检查网关存储"})
		return
	}
	s.tabs = next
	s.mu.Unlock()
	s.broadcast(protocol.Message{Type: "tabs", Payload: next})
}
