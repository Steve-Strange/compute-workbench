package agent

import (
	"crypto/sha256"
	"encoding/hex"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"os"
	"path/filepath"
	"sort"
	"strconv"
	"strings"
	"syscall"
	"time"
	"unicode/utf8"

	"compute-workbench/internal/protocol"
	"github.com/gorilla/websocket"
)

type fileEntry struct {
	Name      string `json:"name"`
	Directory bool   `json:"directory"`
	Size      int64  `json:"size"`
}

// Keep paths relative to the configured directory. Walk with O_NOFOLLOW so
// a directory cannot be swapped for a symlink between validation and open.
func fileRoot() string {
	if dir := os.Getenv("WORKBENCH_FILE_ROOT"); dir != "" {
		return dir
	}
	home, _ := os.UserHomeDir()
	return home
}
func visibleName(name string) bool {
	return name != "" && !strings.HasPrefix(name, ".") && !strings.ContainsAny(name, "/\x00\r\n") && utf8.ValidString(name)
}
func openWorkFile(path string, dir bool) (*os.File, error) {
	invalid := errors.New("路径不可用，仅支持传输目录内的普通文件和文件夹")
	root := fileRoot()
	if !filepath.IsAbs(root) {
		return nil, invalid
	}
	f, err := os.Open(root)
	if err != nil {
		return nil, invalid
	}
	if path != "" {
		parts := strings.Split(path, "/")
		for i, name := range parts {
			if !visibleName(name) {
				f.Close()
				return nil, invalid
			}
			flags := syscall.O_RDONLY | syscall.O_CLOEXEC | syscall.O_NOFOLLOW | syscall.O_NONBLOCK
			if dir || i < len(parts)-1 {
				flags |= syscall.O_DIRECTORY
			}
			fd, e := syscall.Openat(int(f.Fd()), name, flags, 0)
			f.Close()
			if e != nil {
				return nil, invalid
			}
			f = os.NewFile(uintptr(fd), name)
		}
	}
	info, err := f.Stat()
	if err != nil || dir && !info.IsDir() || !dir && !info.Mode().IsRegular() {
		f.Close()
		return nil, invalid
	}
	return f, nil
}

func listFiles(path string) ([]fileEntry, error) {
	dir, err := openWorkFile(path, true)
	if err != nil {
		return nil, err
	}
	defer dir.Close()
	entries := []fileEntry{}
	for {
		names, readErr := dir.Readdirnames(256)
		for _, name := range names {
			if !visibleName(name) {
				continue
			}
			st, e := os.Lstat(filepath.Join(fdDir(dir), name))
			if e != nil || !st.IsDir() && !st.Mode().IsRegular() {
				continue
			}
			entries = append(entries, fileEntry{name, st.IsDir(), st.Size()})
			if len(entries) > 8000 {
				return nil, errors.New("目录条目过多，请在路径栏直接输入子目录")
			}
		}
		if readErr == io.EOF {
			break
		}
		if readErr != nil {
			return nil, errors.New("无法读取目录")
		}
	}
	sort.Slice(entries, func(i, j int) bool {
		if entries[i].Directory != entries[j].Directory {
			return entries[i].Directory
		}
		return entries[i].Name < entries[j].Name
	})
	return entries, nil
}
func fdDir(f *os.File) string { return "/proc/self/fd/" + strconv.Itoa(int(f.Fd())) }

func (a *Agent) handleFile(m protocol.Message) {
	reply := protocol.Message{Type: "file_result", RequestID: m.RequestID}
	var err error
	switch {
	case m.File == nil:
		err = errors.New("文件请求无效")
	case m.Type == "file_list":
		reply.Payload, err = listFiles(m.File.Path)
	default:
		err = a.transfer(m)
		if err == nil && m.Type == "file_send" {
			return
		}
	}
	if err != nil {
		reply.Error = err.Error()
	}
	_ = a.send(reply)
}

func (a *Agent) transfer(m protocol.Message) error {
	spec := m.File
	u, err := url.Parse(a.cfg.GatewayURL)
	if err != nil || !strings.HasSuffix(u.Path, "/ws") || m.Data == "" || spec.Size < 0 {
		return errors.New("文件通道配置无效")
	}
	u.Path = strings.TrimSuffix(u.Path, "/ws") + "/file"
	dialer := gatewayDialer()
	conn, _, err := dialer.Dial(u.String(), http.Header{"Authorization": {"Bearer " + m.Data}})
	if err != nil {
		return errors.New("无法连接文件通道")
	}
	defer conn.Close()
	conn.SetReadLimit(512 << 10)
	if m.Type == "file_send" {
		return streamSource(conn, spec)
	}
	return receiveFile(conn, spec)
}

func streamSource(conn *websocket.Conn, spec *protocol.FileSpec) error {
	f, err := openWorkFile(spec.Path, false)
	if err != nil {
		return err
	}
	defer f.Close()
	st, err := f.Stat()
	if err != nil || st.Size() != spec.Size {
		return errors.New("源文件已变化，请刷新后重试")
	}
	hash := sha256.New()
	buf := make([]byte, 256<<10)
	for sent := int64(0); sent < spec.Size; {
		n, e := f.Read(buf[:min(int64(len(buf)), spec.Size-sent)])
		if n == 0 || e != nil {
			return errors.New("读取源文件失败")
		}
		hash.Write(buf[:n])
		conn.SetWriteDeadline(time.Now().Add(90 * time.Second))
		if conn.WriteMessage(websocket.BinaryMessage, buf[:n]) != nil {
			return errors.New("文件发送中断")
		}
		sent += int64(n)
	}
	end, err := f.Stat()
	if err != nil || end.Size() != st.Size() || !end.ModTime().Equal(st.ModTime()) {
		return errors.New("传输期间源文件变化，请重试")
	}
	return conn.WriteMessage(websocket.TextMessage, []byte(hex.EncodeToString(hash.Sum(nil))))
}

func receiveFile(conn *websocket.Conn, spec *protocol.FileSpec) error {
	dir, err := openWorkFile(spec.Dir, true)
	if err != nil {
		return err
	}
	defer dir.Close()
	name := filepath.Base(spec.Path)
	if !visibleName(name) {
		return errors.New("目标文件名无效")
	}
	dest := filepath.Join(fdDir(dir), name)
	duplicate := errors.New("目标目录已有同名文件，未覆盖")
	if _, err = os.Lstat(dest); err == nil {
		return duplicate
	}
	tmp, err := os.CreateTemp(fdDir(dir), ".cwb-part-*")
	if err != nil {
		return errors.New("无法在目标目录创建文件")
	}
	defer os.Remove(tmp.Name())
	defer tmp.Close()
	hash := sha256.New()
	var total int64
	for {
		conn.SetReadDeadline(time.Now().Add(90 * time.Second))
		kind, data, e := conn.ReadMessage()
		if e != nil {
			return errors.New("文件接收中断")
		}
		if kind == websocket.TextMessage {
			if total != spec.Size || string(data) != hex.EncodeToString(hash.Sum(nil)) {
				return errors.New("文件大小或校验值不一致")
			}
			break
		}
		total += int64(len(data))
		if total > spec.Size {
			return errors.New("传输大小不符")
		}
		if _, e = tmp.Write(data); e != nil {
			return errors.New("写入失败，请检查剩余空间")
		}
		hash.Write(data)
	}
	if tmp.Sync() != nil || tmp.Close() != nil {
		return errors.New("文件写入失败")
	}
	// An atomic link publishes the verified file only if no other writer won.
	if err = os.Link(tmp.Name(), dest); err != nil {
		if os.IsExist(err) {
			return duplicate
		}
		return fmt.Errorf("无法保存文件，请检查目标目录权限及硬链接支持")
	}
	return nil
}
