package agent

import (
	"context"
	"encoding/json"
	"fmt"
	"net"
	"os"
	"os/exec"
	"runtime"
	"strconv"
	"strings"
	"sync"
	"syscall"
	"time"

	"compute-workbench/internal/protocol"
	"github.com/creack/pty"
	"github.com/gorilla/websocket"
)

type Config struct {
	GatewayURL string
	DeviceID   string
	Label      string
	Token      string
}

type Agent struct {
	cfg       Config
	startedAt time.Time
	writeMu   sync.Mutex
	conn      *websocket.Conn
	termMu    sync.Mutex
	terminals map[string]*terminal
	cpuMu     sync.Mutex
	cpuPrev   cpuTicks
}

type terminal struct {
	id      string
	session string
	cmd     *exec.Cmd
	pty     *os.File
	writeMu sync.Mutex
}

type Snapshot struct {
	DeviceID     string       `json:"device_id"`
	Label        string       `json:"label"`
	Hostname     string       `json:"hostname"`
	Platform     string       `json:"platform"`
	Collected    time.Time    `json:"collected_at"`
	CPUPercent   *float64     `json:"cpu_percent,omitempty"`
	Memory       Memory       `json:"memory"`
	GPUs         []GPU        `json:"gpus"`
	GPUProcesses []GPUProcess `json:"gpu_processes"`
	Sessions     []Session    `json:"sessions"`
	SessionError string       `json:"session_error,omitempty"`
	Processes    []Process    `json:"processes"`
	AgentUptime  int64        `json:"agent_uptime_seconds"`
}

type Memory struct {
	TotalBytes uint64 `json:"total_bytes"`
	UsedBytes  uint64 `json:"used_bytes"`
}

type GPU struct {
	Index       int     `json:"index"`
	Name        string  `json:"name"`
	Utilization float64 `json:"utilization_percent"`
	MemoryUsed  uint64  `json:"memory_used_bytes"`
	MemoryTotal uint64  `json:"memory_total_bytes"`
	Temperature float64 `json:"temperature_celsius"`
	PowerWatts  float64 `json:"power_watts"`
}

type GPUProcess struct {
	GPUUUID     string `json:"gpu_uuid"`
	PID         int    `json:"pid"`
	Name        string `json:"name"`
	MemoryBytes uint64 `json:"memory_bytes"`
}

type Session struct {
	Name     string `json:"name"`
	Identity string `json:"identity"`
	Windows  int    `json:"windows"`
	Attached int    `json:"attached"`
}

type Process struct {
	PID     int     `json:"pid"`
	CPU     float64 `json:"cpu_percent"`
	Memory  float64 `json:"memory_percent"`
	Command string  `json:"command"`
}

func New(cfg Config) *Agent {
	if cfg.DeviceID == "" {
		cfg.DeviceID = hostname()
	}
	if cfg.Label == "" {
		cfg.Label = cfg.DeviceID
	}
	return &Agent{cfg: cfg, startedAt: time.Now(), terminals: make(map[string]*terminal)}
}

func (a *Agent) Run(ctx context.Context) error {
	if a.cfg.GatewayURL == "" {
		return fmt.Errorf("gateway URL is required")
	}
	backoff := time.Second
	for {
		// Scope terminal readers and writers to a single WebSocket.
		connection := New(a.cfg)
		connection.startedAt = a.startedAt
		since := time.Now()
		if err := connection.runConnection(ctx); err != nil && ctx.Err() == nil {
			fmt.Fprintf(os.Stderr, "gateway connection lost: %v\n", err)
		}
		if ctx.Err() != nil {
			return nil
		}
		if time.Since(since) > time.Minute {
			backoff = time.Second
		}
		t := time.NewTimer(backoff)
		select {
		case <-ctx.Done():
			t.Stop()
			return nil
		case <-t.C:
		}
		backoff = min(backoff*2, 15*time.Second)
	}
}

// Limit segment size on paths that drop large packets, without changing
// host-wide MTU, SSH sessions or other applications.
func gatewayDialer() *websocket.Dialer {
	dialer := *websocket.DefaultDialer
	dialer.HandshakeTimeout = 12 * time.Second
	if mss, err := strconv.Atoi(os.Getenv("WORKBENCH_TCP_MSS")); err == nil && mss >= 536 && mss <= 9000 {
		netDialer := net.Dialer{Timeout: 10 * time.Second, Control: func(_, _ string, c syscall.RawConn) error {
			var setErr error
			if err := c.Control(func(fd uintptr) {
				setErr = syscall.SetsockoptInt(int(fd), syscall.IPPROTO_TCP, syscall.TCP_MAXSEG, mss)
			}); err != nil {
				return err
			}
			return setErr
		}}
		dialer.NetDialContext = netDialer.DialContext
	}
	return &dialer
}

func (a *Agent) runConnection(ctx context.Context) error {
	dialer := gatewayDialer()
	conn, _, err := dialer.DialContext(ctx, a.cfg.GatewayURL, nil)
	if err != nil {
		return err
	}
	a.conn = conn
	// A dead VPN path may leave TCP established for many minutes. Require a
	// round trip and bound all writes, including PTY output.
	refreshDeadline := func(string) error { return conn.SetReadDeadline(time.Now().Add(30 * time.Second)) }
	conn.SetPongHandler(refreshDeadline)
	_ = refreshDeadline("")
	defer func() {
		conn.Close()
		a.closeTerminals()
	}()

	if err := a.send(protocol.Message{Type: "hello", DeviceID: a.cfg.DeviceID, Text: a.cfg.Label, Data: a.cfg.Token}); err != nil {
		return err
	}
	if err := a.sendSnapshot(); err != nil {
		return err
	}
	readErr := make(chan error, 1)
	go func() {
		for {
			messageType, data, err := conn.ReadMessage()
			if err != nil {
				readErr <- err
				return
			}
			if messageType == websocket.TextMessage {
				var message protocol.Message
				if err := json.Unmarshal(data, &message); err != nil {
					fmt.Fprintf(os.Stderr, "invalid gateway command: %v\n", err)
					continue
				}
				a.handle(message)
			}
		}
	}()

	ticker := time.NewTicker(5 * time.Second)
	defer ticker.Stop()
	for {
		select {
		case <-ctx.Done():
			return nil
		case err := <-readErr:
			return err
		case <-ticker.C:
			if err := conn.WriteControl(websocket.PingMessage, nil, time.Now().Add(5*time.Second)); err != nil {
				return err
			}
			if err := a.sendSnapshot(); err != nil {
				return err
			}
		}
	}
}

func (a *Agent) handle(message protocol.Message) {
	switch message.Type {
	case "snapshot_request":
		go func() { _ = a.sendSnapshot() }()
	case "sessions_request":
		go a.handleSessions(message)
	case "file_list", "file_send", "file_receive":
		go a.handleFile(message)
	case "terminal_open":
		a.openTerminal(message)
	case "terminal_input":
		if message.TerminalID != "" {
			a.termMu.Lock()
			t := a.terminals[message.TerminalID]
			a.termMu.Unlock()
			if t != nil {
				t.writeMu.Lock()
				_, _ = t.pty.Write([]byte(message.Data))
				t.writeMu.Unlock()
			}
		}
	case "terminal_resize":
		a.termMu.Lock()
		t := a.terminals[message.TerminalID]
		a.termMu.Unlock()
		if t != nil && message.Rows > 0 && message.Cols > 0 {
			_ = pty.Setsize(t.pty, &pty.Winsize{Rows: message.Rows, Cols: message.Cols})
		}
	case "terminal_close":
		a.closeTerminal(message.TerminalID)
	}
}

func (a *Agent) openTerminal(message protocol.Message) {
	if message.TerminalID == "" {
		return
	}
	if message.Rows == 0 || message.Cols == 0 {
		message.Rows, message.Cols = 30, 100
	}
	a.termMu.Lock()
	if _, exists := a.terminals[message.TerminalID]; exists {
		a.termMu.Unlock()
		return
	}
	cmd, err := terminalCommand(message)
	if err != nil {
		a.termMu.Unlock()
		_ = a.send(protocol.Message{Type: "terminal_error", TerminalID: message.TerminalID, Error: err.Error()})
		return
	}
	file, err := pty.StartWithSize(cmd, &pty.Winsize{Rows: message.Rows, Cols: message.Cols})
	if err != nil {
		a.termMu.Unlock()
		_ = a.send(protocol.Message{Type: "terminal_error", TerminalID: message.TerminalID, Error: err.Error()})
		return
	}
	t := &terminal{id: message.TerminalID, session: message.Session, cmd: cmd, pty: file}
	a.terminals[message.TerminalID] = t
	a.termMu.Unlock()
	_ = a.send(protocol.Message{Type: "terminal_opened", TerminalID: message.TerminalID, Session: message.Session, Mode: message.Mode})
	go a.readTerminal(t)
}

func (a *Agent) readTerminal(t *terminal) {
	buffer := make([]byte, 32*1024)
	for {
		n, err := t.pty.Read(buffer)
		if n > 0 {
			frame := protocol.EncodeTerminalFrame(protocol.TypeTerminalOutput, t.id, buffer[:n])
			if sendErr := a.sendBinary(frame); sendErr != nil {
				break
			}
		}
		if err != nil {
			break
		}
	}
	a.termMu.Lock()
	if a.terminals[t.id] == t {
		delete(a.terminals, t.id)
	}
	a.termMu.Unlock()
	_ = t.pty.Close()
	status := ""
	if err := t.cmd.Wait(); err != nil {
		status = err.Error()
	}
	_ = a.sendBinary(protocol.EncodeTerminalFrame(protocol.TypeTerminalExit, t.id, []byte(status)))
}

func (a *Agent) closeTerminal(id string) {
	a.termMu.Lock()
	t := a.terminals[id]
	delete(a.terminals, id)
	a.termMu.Unlock()
	if t != nil {
		_ = t.pty.Close()
		if t.cmd.Process != nil {
			_ = t.cmd.Process.Kill()
		}
	}
}

func (a *Agent) closeTerminals() {
	a.termMu.Lock()
	ids := make([]string, 0, len(a.terminals))
	for id := range a.terminals {
		ids = append(ids, id)
	}
	a.termMu.Unlock()
	for _, id := range ids {
		a.closeTerminal(id)
	}
}

func (a *Agent) sendSnapshot() error {
	snapshot := a.collectSnapshot(a.cfg.DeviceID, a.cfg.Label, int64(time.Since(a.startedAt).Seconds()))
	return a.send(protocol.Message{Type: "heartbeat", DeviceID: a.cfg.DeviceID, Payload: snapshot})
}

func (a *Agent) handleSessions(m protocol.Message) {
	var actionErr error
	switch m.Mode {
	case "":
	case "kill":
		if m.DeviceID != a.cfg.DeviceID || m.RequestID == "" {
			actionErr = fmt.Errorf("无效的工作区请求")
		} else {
			actionErr = killSession(m.Session, m.Data)
		}
	default:
		actionErr = fmt.Errorf("不支持的工作区操作")
	}
	sessions, problem := listSessions()
	if actionErr != nil {
		problem = actionErr.Error()
	}
	_ = a.send(protocol.Message{Type: "sessions", RequestID: m.RequestID, DeviceID: a.cfg.DeviceID, Payload: sessions, Error: problem})
}

func (a *Agent) send(message protocol.Message) error {
	a.writeMu.Lock()
	defer a.writeMu.Unlock()
	if a.conn == nil {
		return fmt.Errorf("gateway connection is not ready")
	}
	_ = a.conn.SetWriteDeadline(time.Now().Add(10 * time.Second))
	return a.conn.WriteJSON(message)
}

func (a *Agent) sendBinary(data []byte) error {
	a.writeMu.Lock()
	defer a.writeMu.Unlock()
	if a.conn == nil {
		return fmt.Errorf("gateway connection is not ready")
	}
	_ = a.conn.SetWriteDeadline(time.Now().Add(10 * time.Second))
	return a.conn.WriteMessage(websocket.BinaryMessage, data)
}

func hostname() string {
	host, _ := os.Hostname()
	return host
}

func listSessions() ([]Session, string) {
	output, err := runOutput(2*time.Second, "tmux", "list-sessions", "-F", "#{pid}/#{session_id}/#{session_created}\t#{session_windows}\t#{session_attached}\t#{session_name}")
	if err != nil {
		if exit, ok := err.(*exec.ExitError); ok {
			detail := strings.TrimSpace(string(exit.Stderr))
			if strings.HasPrefix(detail, "no server running") || strings.HasPrefix(detail, "no sessions") ||
				(strings.HasPrefix(detail, "error connecting to ") && strings.Contains(detail, "No such file or directory")) {
				return []Session{}, ""
			}
			if detail != "" {
				return []Session{}, detail
			}
		}
		return []Session{}, err.Error()
	}
	sessions := []Session{}
	for _, line := range strings.Split(strings.TrimSuffix(output, "\n"), "\n") {
		parts := strings.SplitN(line, "\t", 4)
		if len(parts) != 4 || parts[3] == "" {
			continue
		}
		windows, _ := strconv.Atoi(parts[1])
		attached, _ := strconv.Atoi(parts[2])
		sessions = append(sessions, Session{Name: parts[3], Identity: parts[0], Windows: windows, Attached: attached})
	}
	return sessions, ""
}

func (a *Agent) collectSnapshot(deviceID, label string, uptime int64) Snapshot {
	host := hostname()
	sessions, problem := listSessions()
	snapshot := Snapshot{
		DeviceID:     deviceID,
		Label:        label,
		Hostname:     host,
		Platform:     runtime.GOOS + "/" + runtime.GOARCH,
		Collected:    time.Now().UTC(),
		CPUPercent:   a.cpuPercent(),
		Memory:       memoryInfo(),
		GPUs:         gpuInfo(),
		GPUProcesses: gpuProcesses(),
		Sessions:     sessions,
		SessionError: problem,
		Processes:    interestingProcesses(),
		AgentUptime:  uptime,
	}
	return snapshot
}

func runOutput(timeout time.Duration, name string, args ...string) (string, error) {
	ctx, cancel := context.WithTimeout(context.Background(), timeout)
	defer cancel()
	cmd := exec.CommandContext(ctx, name, args...)
	if name == "tmux" {
		// Keep no-server diagnostics consistent on Chinese and English hosts.
		cmd.Env = append(os.Environ(), "LC_ALL=C.UTF-8")
	}
	output, err := cmd.Output()
	if ctx.Err() == context.DeadlineExceeded {
		return "", ctx.Err()
	}
	return string(output), err
}

type cpuTicks struct {
	total uint64
	idle  uint64
}

func readCPUTicks() (cpuTicks, bool) {
	data, err := os.ReadFile("/proc/stat")
	if err != nil {
		return cpuTicks{}, false
	}
	for _, line := range strings.Split(string(data), "\n") {
		fields := strings.Fields(line)
		if len(fields) < 9 || fields[0] != "cpu" {
			continue
		}
		var values [8]uint64
		for i := range values {
			value, err := strconv.ParseUint(fields[i+1], 10, 64)
			if err != nil {
				return cpuTicks{}, false
			}
			values[i] = value
		}
		var total uint64
		for _, value := range values {
			total += value
		}
		return cpuTicks{total: total, idle: values[3] + values[4]}, true
	}
	return cpuTicks{}, false
}

func cpuUsage(previous, current cpuTicks) (float64, bool) {
	if current.total <= previous.total || current.idle < previous.idle {
		return 0, false
	}
	totalDelta := current.total - previous.total
	idleDelta := current.idle - previous.idle
	if totalDelta == 0 || idleDelta > totalDelta {
		return 0, false
	}
	return 100 * float64(totalDelta-idleDelta) / float64(totalDelta), true
}

func (a *Agent) cpuPercent() *float64 {
	current, ok := readCPUTicks()
	if !ok {
		return nil
	}
	a.cpuMu.Lock()
	previous := a.cpuPrev
	a.cpuPrev = current
	a.cpuMu.Unlock()
	value, ok := cpuUsage(previous, current)
	if !ok {
		return nil
	}
	return &value
}

func memoryInfo() Memory {
	output, err := runOutput(time.Second, "cat", "/proc/meminfo")
	if err != nil {
		return Memory{}
	}
	var total, available uint64
	for _, line := range strings.Split(output, "\n") {
		parts := strings.Fields(line)
		if len(parts) < 2 {
			continue
		}
		value, _ := strconv.ParseUint(parts[1], 10, 64)
		value *= 1024
		switch parts[0] {
		case "MemTotal:":
			total = value
		case "MemAvailable:":
			available = value
		}
	}
	return Memory{TotalBytes: total, UsedBytes: total - available}
}

func gpuInfo() []GPU {
	output, err := runOutput(2*time.Second, "nvidia-smi", "--query-gpu=index,name,utilization.gpu,memory.used,memory.total,temperature.gpu,power.draw", "--format=csv,noheader,nounits")
	if err != nil {
		return []GPU{}
	}
	var gpus []GPU
	for _, line := range strings.Split(strings.TrimSpace(output), "\n") {
		parts := strings.Split(line, ",")
		if len(parts) < 7 {
			continue
		}
		index, _ := strconv.Atoi(strings.TrimSpace(parts[0]))
		utilization, _ := strconv.ParseFloat(strings.TrimSpace(parts[2]), 64)
		usedMiB, _ := strconv.ParseFloat(strings.TrimSpace(parts[3]), 64)
		totalMiB, _ := strconv.ParseFloat(strings.TrimSpace(parts[4]), 64)
		temperature, _ := strconv.ParseFloat(strings.TrimSpace(parts[5]), 64)
		power, _ := strconv.ParseFloat(strings.TrimSpace(parts[6]), 64)
		gpus = append(gpus, GPU{Index: index, Name: strings.TrimSpace(parts[1]), Utilization: utilization, MemoryUsed: uint64(usedMiB * 1024 * 1024), MemoryTotal: uint64(totalMiB * 1024 * 1024), Temperature: temperature, PowerWatts: power})
	}
	return gpus
}

func gpuProcesses() []GPUProcess {
	output, err := runOutput(2*time.Second, "nvidia-smi", "--query-compute-apps=gpu_uuid,pid,process_name,used_memory", "--format=csv,noheader,nounits")
	if err != nil {
		return []GPUProcess{}
	}
	var processes []GPUProcess
	for _, line := range strings.Split(strings.TrimSpace(output), "\n") {
		parts := strings.Split(line, ",")
		if len(parts) < 4 {
			continue
		}
		pid, _ := strconv.Atoi(strings.TrimSpace(parts[1]))
		memoryMiB, _ := strconv.ParseUint(strings.TrimSpace(parts[3]), 10, 64)
		processes = append(processes, GPUProcess{GPUUUID: strings.TrimSpace(parts[0]), PID: pid, Name: strings.TrimSpace(parts[2]), MemoryBytes: memoryMiB * 1024 * 1024})
	}
	return processes
}

func interestingProcesses() []Process {
	// Command lines can contain credentials. Show only the process name.
	output, err := runOutput(2*time.Second, "ps", "-u", strconv.Itoa(os.Getuid()), "-o", "pid,pcpu,pmem,comm", "--sort=-pcpu")
	if err != nil {
		return []Process{}
	}
	var processes []Process
	for _, line := range strings.Split(output, "\n")[1:] {
		fields := strings.Fields(line)
		if len(fields) < 4 {
			continue
		}
		command := strings.Join(fields[3:], " ")
		pid, _ := strconv.Atoi(fields[0])
		cpu, _ := strconv.ParseFloat(fields[1], 64)
		memory, _ := strconv.ParseFloat(fields[2], 64)
		processes = append(processes, Process{PID: pid, CPU: cpu, Memory: memory, Command: command})
		if len(processes) == 20 {
			break
		}
	}
	return processes
}
