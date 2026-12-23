package protocol

// The wire protocol deliberately separates JSON control messages from binary
// terminal output. JSON is easy to inspect while binary frames keep the hot
// PTY path free of base64 and repeated JSON encoding.

import (
	"encoding/binary"
	"errors"
	"fmt"
)

const (
	TypeTerminalOutput byte = 1
	TypeTerminalExit   byte = 2
)

type Message struct {
	File       *FileSpec `json:"file,omitempty"`
	TabBefore  *TabRef   `json:"tab_before,omitempty"`
	Type       string    `json:"type"`
	RequestID  string    `json:"request_id,omitempty"`
	DeviceID   string    `json:"device_id,omitempty"`
	TerminalID string    `json:"terminal_id,omitempty"`
	Session    string    `json:"session,omitempty"`
	Mode       string    `json:"mode,omitempty"` // terminal_open: attach/create/shell. sessions_request: "" (list) or kill, with Session and Data (identity).
	Text       string    `json:"text,omitempty"`
	Data       string    `json:"data,omitempty"`
	Rows       uint16    `json:"rows,omitempty"`
	Cols       uint16    `json:"cols,omitempty"`
	Error      string    `json:"error,omitempty"`
	Payload    any       `json:"payload,omitempty"`
}

type TabRef struct {
	Device  string `json:"device_id"`
	Session string `json:"session"`
}

type FileSpec struct {
	Path   string `json:"path"`
	Target string `json:"target,omitempty"`
	Dir    string `json:"dir,omitempty"`
	Size   int64  `json:"size"`
}

// EncodeTerminalFrame adds a compact routing header to PTY bytes.
// Layout: kind(1) + terminal-id-length(2, big endian) + terminal-id + payload.
func EncodeTerminalFrame(kind byte, terminalID string, payload []byte) []byte {
	id := []byte(terminalID)
	if len(id) > 65535 {
		id = id[:65535]
	}
	frame := make([]byte, 3+len(id)+len(payload))
	frame[0] = kind
	binary.BigEndian.PutUint16(frame[1:3], uint16(len(id)))
	copy(frame[3:], id)
	copy(frame[3+len(id):], payload)
	return frame
}

func DecodeTerminalFrame(frame []byte) (kind byte, terminalID string, payload []byte, err error) {
	if len(frame) < 3 {
		return 0, "", nil, errors.New("terminal frame is shorter than header")
	}
	idLen := int(binary.BigEndian.Uint16(frame[1:3]))
	if len(frame) < 3+idLen {
		return 0, "", nil, fmt.Errorf("terminal frame id length %d exceeds frame size %d", idLen, len(frame))
	}
	return frame[0], string(frame[3 : 3+idLen]), frame[3+idLen:], nil
}
