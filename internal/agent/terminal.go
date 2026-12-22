package agent

import (
	"context"
	"fmt"
	"os"
	"os/exec"
	"path/filepath"
	"regexp"
	"strconv"
	"strings"
	"time"

	"compute-workbench/internal/protocol"
)

var sessionName = regexp.MustCompile(`^[\p{L}\p{N}_][\p{L}\p{N}_-]{0,63}$`)
var sessionIdentity = regexp.MustCompile(`^[0-9]+/(\$[0-9]+)/[0-9]+$`)

// Check a fresh snapshot and target tmux's immutable session ID. Never pass an
// untrusted name to kill-session, where tmux also accepts prefixes and patterns.
func killSession(name, identity string) error {
	if name == "compute-workbench-agent" || strings.HasPrefix(name, "cwb-tunnel-") {
		return fmt.Errorf("不能从工作台结束连接器或隧道")
	}
	sessions, problem := listSessions()
	if problem != "" {
		return fmt.Errorf("无法核对工作区，请刷新后重试")
	}
	for _, session := range sessions {
		if session.Name != name || session.Identity != identity {
			continue
		}
		match := sessionIdentity.FindStringSubmatch(session.Identity)
		if match == nil {
			return fmt.Errorf("无法确认 tmux 会话身份")
		}
		if _, err := runOutput(3*time.Second, "tmux", "kill-session", "-t", match[1]); err != nil {
			return fmt.Errorf("结束 tmux 未成功，请刷新列表核对")
		}
		return nil
	}
	return fmt.Errorf("工作区已结束或发生变化，请刷新后重新选择")
}

func loginShell() string {
	// User services do not necessarily inherit the user's SSH login shell.
	uid := strconv.Itoa(os.Getuid())
	passwd, _ := os.ReadFile("/etc/passwd")
	for _, line := range strings.Split(string(passwd), "\n") {
		fields := strings.Split(line, ":")
		if len(fields) == 7 && fields[2] == uid && filepath.IsAbs(fields[6]) {
			return fields[6]
		}
	}
	if shell := os.Getenv("SHELL"); filepath.IsAbs(shell) {
		return shell
	}
	return "/bin/sh"
}

func terminalEnv(shell string) []string {
	// In particular, never pass the connector token to a new tmux server.
	var env []string
	for _, pair := range os.Environ() {
		key, _, _ := strings.Cut(pair, "=")
		switch key {
		case "HOME", "USER", "LOGNAME", "PATH", "LANG", "LANGUAGE", "TZ",
			"XDG_RUNTIME_DIR", "DBUS_SESSION_BUS_ADDRESS", "WSL_DISTRO_NAME", "WSL_INTEROP", "WSLENV":
			env = append(env, pair)
		default:
			if strings.HasPrefix(key, "LC_") {
				env = append(env, pair)
			}
		}
	}
	return append(env, "TERM=xterm-256color", "COLORTERM=truecolor", "SHELL="+shell)
}

func terminalCommand(m protocol.Message) (*exec.Cmd, error) {
	home, err := os.UserHomeDir()
	if err != nil {
		return nil, err
	}
	shell := loginShell()
	command := func(cmd *exec.Cmd) *exec.Cmd {
		cmd.Dir = home
		cmd.Env = terminalEnv(shell)
		return cmd
	}
	switch m.Mode {
	case "shell":
		return command(exec.Command(shell, "-il")), nil
	case "create":
		if !sessionName.MatchString(m.Session) {
			return nil, fmt.Errorf("名称限 1–64 个中英文字符、数字、下划线或短横线，不能以短横线开头")
		}
		ctx, cancel := context.WithTimeout(context.Background(), 6*time.Second)
		defer cancel()
		args := []string{"tmux", "new-session", "-d", "-s", m.Session, "-x", strconv.Itoa(int(m.Cols)), "-y", strconv.Itoa(int(m.Rows)), "-c", home}
		// A first tmux server must outlive a subsequent systemd agent restart.
		if os.Getenv("SYSTEMD_EXEC_PID") == strconv.Itoa(os.Getpid()) {
			args = append([]string{"systemd-run", "--user", "--scope", "--quiet", "--"}, args...)
		}
		out, err := command(exec.CommandContext(ctx, args[0], args[1:]...)).CombinedOutput()
		if err != nil {
			if strings.Contains(string(out), "duplicate session") {
				return nil, fmt.Errorf("该名称已存在，请从工作区列表打开")
			}
			return nil, fmt.Errorf("新建 tmux 失败 (%v) %s", err, strings.TrimSpace(string(out)))
		}
	case "", "attach":
		if m.Session == "" || strings.ContainsAny(m.Session, "\x00\r\n") {
			return nil, fmt.Errorf("无效的 tmux 会话名")
		}
	default:
		return nil, fmt.Errorf("不支持的终端模式")
	}
	// Exact match prevents attaching to a different session by prefix.
	return command(exec.Command("tmux", "attach-session", "-t", "="+m.Session)), nil
}
