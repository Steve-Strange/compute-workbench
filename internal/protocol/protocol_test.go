package protocol

import "testing"

func TestTerminalFrameRoundTrip(t *testing.T) {
	want := []byte("hello\x1b[31mworld")
	frame := EncodeTerminalFrame(TypeTerminalOutput, "term-1", want)
	kind, id, got, err := DecodeTerminalFrame(frame)
	if err != nil {
		t.Fatal(err)
	}
	if kind != TypeTerminalOutput || id != "term-1" || string(got) != string(want) {
		t.Fatalf("round trip mismatch kind=%d id=%q data=%q", kind, id, got)
	}
}

func TestTerminalFrameRejectsShortHeader(t *testing.T) {
	if _, _, _, err := DecodeTerminalFrame([]byte{1, 0}); err == nil {
		t.Fatal("expected short frame error")
	}
}
