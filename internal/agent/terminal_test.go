package agent

import (
	"os"
	"os/exec"
	"reflect"
	"strings"
	"testing"

	"compute-workbench/internal/protocol"
)

func TestTerminalCommand(t *testing.T) {
	t.Setenv("WORKBENCH_TOKEN", "test-only")
	t.Setenv("TMUX", "nested-agent")
	t.Setenv("TMUX_PANE", "%12")
	for _, mode := range []string{"attach", "shell"} {
		cmd, err := terminalCommand(protocol.Message{Mode: mode, Session: "exact target"})
		if err != nil {
			t.Fatal(err)
		}
		if cmd.Dir != os.Getenv("HOME") {
			t.Fatal(cmd.Dir)
		}
		if mode == "attach" && !reflect.DeepEqual(cmd.Args, []string{"tmux", "attach-session", "-t", "=exact target"}) {
			t.Fatal(cmd.Args)
		}
		for _, pair := range cmd.Env {
			if strings.HasPrefix(pair, "WORKBENCH_") || strings.HasPrefix(pair, "TMUX") {
				t.Fatal("connector environment leaked into terminal")
			}
		}
	}
	for _, name := range []string{"", "-f", "a:b", "a.b", "x; exit", "a\nb", strings.Repeat("a", 65)} {
		if _, err := terminalCommand(protocol.Message{Mode: "create", Session: name}); err == nil {
			t.Fatalf("accepted invalid name %q", name)
		}
	}
}

func TestIsolatedTmux(t *testing.T) {
	path, err := exec.LookPath("tmux")
	if err != nil {
		t.Skip("tmux not installed")
	}
	dir := t.TempDir()
	t.Setenv("SYSTEMD_EXEC_PID", "")
	t.Setenv("TMUX", "")
	t.Setenv("PATH", dir+":"+os.Getenv("PATH"))
	// Isolate the test server even when tests run inside an active tmux.
	script := "#!/bin/sh\nexec \"" + path + "\" -S \"" + dir + "/test.sock\" -f /dev/null \"$@\"\n"
	if err := os.WriteFile(dir+"/tmux", []byte(script), 0700); err != nil {
		t.Fatal(err)
	}
	if sessions, problem := listSessions(); len(sessions) != 0 || problem != "" {
		t.Fatal(sessions, problem)
	}
	m := protocol.Message{Mode: "create", Session: "测试_dev-1", Rows: 24, Cols: 90}
	if _, err := terminalCommand(m); err != nil {
		t.Fatal(err)
	}
	defer exec.Command(path, "-S", dir+"/test.sock", "kill-server").Run()
	if sessions, problem := listSessions(); len(sessions) != 1 || sessions[0].Name != m.Session || sessions[0].Windows != 1 || problem != "" {
		t.Fatal(sessions, problem)
	}
	if _, err := terminalCommand(m); err == nil {
		t.Fatal("duplicate session accepted")
	}
	find := func(name string) string {
		t.Helper()
		list, problem := listSessions()
		for _, session := range list {
			if session.Name == name && session.Identity != "" {
				return session.Identity
			}
		}
		t.Fatalf("missing %q: %v (%s)", name, list, problem)
		return ""
	}
	old := find(m.Session)
	for _, name := range []string{m.Session + "-other", "compute-workbench-agent", "cwb-tunnel-demo"} {
		if err := exec.Command("tmux", "new-session", "-d", "-s", name).Run(); err != nil {
			t.Fatal(err)
		}
	}
	for _, name := range []string{"compute-workbench-agent", "cwb-tunnel-demo"} {
		if killSession(name, find(name)) == nil {
			t.Fatal("killed a service", name)
		}
	}
	for _, pair := range [][2]string{{"测试", old}, {"*", old}, {m.Session, ""}, {m.Session, find(m.Session + "-other")}} {
		if killSession(pair[0], pair[1]) == nil {
			t.Fatal("accepted wrong target", pair)
		}
	}
	if err := killSession(m.Session, old); err != nil {
		t.Fatal(err)
	}
	if _, err := terminalCommand(m); err != nil {
		t.Fatal(err)
	}
	if killSession(m.Session, old) == nil || find(m.Session) == old {
		t.Fatal("stale request affected a replacement session")
	}
	find(m.Session + "-other")
}
