# 从本机试用到多机部署

[返回首页](../README.md) · [English setup](../README.en.md)

一台 Linux 主机运行网关。每台想管理的 Linux 主机都运行一个连接器，包括网关本机。只需要管理远端机器时，网关本机可以省略连接器。以下命令使用普通用户和 Bash。

## 1. 准备程序

在项目根目录操作。正式部署前先停止试用脚本，避免端口冲突。

```bash
go build -o workbench ./cmd/workbench
tmux -V
```

网关需要 `workbench` 和 `web/`，连接器只需要同版本的 `workbench` 和系统工具。不同架构要分别编译。连接器会读取 `/proc`、运行 `ps` 和 `tmux`。NVIDIA 主机应能以该账号运行 `nvidia-smi`。

用 `openssl rand -hex 32` 生成一次随机令牌，保存到密码管理器，通过安全渠道交给各连接器。启动时要求至少 32 个字符。不要把真实令牌写在命令行参数、仓库、聊天记录或截图里。

## 2. 先在前台跑通

### 网关

```bash
read -rsp 'Shared token: ' WORKBENCH_TOKEN && echo
export WORKBENCH_TOKEN
./workbench gateway
```

浏览器与网关在同一台机器上时，访问 [http://127.0.0.1:8787](http://127.0.0.1:8787)。登录后还没有设备是正常的，启动连接器后会自动出现。

### 第二台机器

网关默认只监听本机回环地址。在第二台机器上开一个独立终端，把示例的 SSH 目标换成你的网关，保持转发运行。

```bash
ssh -NT -o ExitOnForwardFailure=yes \
  -L 127.0.0.1:8787:127.0.0.1:8787 user@gateway.example.org
```

在第二台机器的另一个终端进入项目目录，输入同一个令牌。设备 ID 要保持稳定且唯一，重复 ID 会替换先前的连接。

```bash
read -rsp 'Shared token: ' WORKBENCH_TOKEN && echo
export WORKBENCH_TOKEN
./workbench agent -id node-02 -gateway ws://127.0.0.1:8787/api/agent/ws
```

如果网关也要作为计算节点，在网关上省略 SSH 转发步骤，另开终端运行同一条连接器命令，把 ID 改成 `node-01`。测试结束后，在各自的 Shell 里执行 `unset WORKBENCH_TOKEN`。

### 从笔记本访问

在笔记本上运行同样的 SSH 转发命令，然后打开笔记本上的 `http://127.0.0.1:8787`。同一台机器上已有这条转发时可直接复用。若本地端口被占用，可把 `-L` 左侧的端口改成 `8788`，访问地址和使用该转发的连接器也要同步调整。

## 3. 设置长期运行的服务

示例使用 systemd 用户服务，假定仓库在 `~/compute-workbench`，且已完成编译。目录不同时，先调整用户服务副本里的 `WorkingDirectory` 和 `ExecStart`。每台机器只安装它需要的角色。使用 SSH 转发的机器还要单独保持隧道在线。

先创建私有配置目录。以下脚本不会覆盖已有的环境文件。

```bash
install -d -m 700 ~/.config/compute-workbench
mkdir -p ~/.config/systemd/user
role=agent    # 网关主机改为 gateway
config="$HOME/.config/compute-workbench/$role.env"
if [ ! -e "$config" ]; then
  install -m 600 "configs/$role.env.example" "$config"
fi
"${EDITOR:-vi}" "$config"
```

填入令牌和本机配置，保存后在同一个 Shell 运行以下命令。

```bash
unit="compute-workbench-$role.service"
install -m 644 "deploy/$unit" "$HOME/.config/systemd/user/$unit"
systemctl --user daemon-reload
systemctl --user enable --now "$unit"
systemctl --user status "$unit"
```

修改环境文件后运行 `systemctl --user restart "$unit"`，排错用 `journalctl --user -u "$unit" -n 50`。若希望退出 SSH 后仍运行，请检查主机对用户服务的登录和驻留策略。用户服务需要和目标 tmux 会话使用同一个账号及默认 socket。

| 环境变量 | 使用方 | 含义与默认值 |
| --- | --- | --- |
| `WORKBENCH_TOKEN` | 两者 | 必填。共享随机令牌，建议使用 32 字节随机数的十六进制表示。 |
| `WORKBENCH_LISTEN` | 网关 | 默认 `127.0.0.1:8787`。 |
| `WORKBENCH_WEB_DIR` | 网关 | 默认从当前工作目录读取 `web`。 |
| `WORKBENCH_DEVICES` | 网关 | 可选，用逗号分隔的设备 ID，提前显示离线设备。 |
| `WORKBENCH_TAB_FILE` | 网关 | 默认 `~/.local/state/compute-workbench/tabs.json`，记录共享标签，不记录终端输出。 |
| `WORKBENCH_GATEWAY` | 连接器 | 必填，例如 `wss://gateway.example.org/api/agent/ws`。 |
| `WORKBENCH_DEVICE_ID` | 连接器 | 省略时使用主机名。建议显式填写，如 `node-02`。 |
| `WORKBENCH_DEVICE_LABEL` | 连接器 | 连接日志中的显示名，默认同 ID。界面以 ID 区分设备。 |
| `WORKBENCH_FILE_ROOT` | 连接器 | 已存在的绝对目录，默认为该账号的家目录。 |
| `WORKBENCH_TCP_MSS` | 连接器 | 可选的 TCP 最大报文段长度，单位为字节，支持 536 至 9000。通常留空。 |

## 4. 通过内网域名访问

多人或多设备使用时，可以把网关放在受控内网的 TLS 反向代理后面。浏览器使用 HTTPS，连接器使用 WSS。后端仍可只监听回环。网关自身提供 HTTP，无内置 TLS 证书配置。

- 将独立域名的根路径转发至网关，保留浏览器的 `Host` 和 `Origin`，支持 WebSocket 升级和长连接。不要把其他应用部署在同一主机名上。
- 网页使用 `/api/login` 和 `/api/ws`，连接器使用 `/api/agent/ws` 和 `/api/agent/file`。文件连接需要保留 `Authorization` 请求头。不要记录认证头、Cookie 或登录请求体。
- TLS 在代理上终止时，代理应强制 HTTPS，并为 `wb_session` 添加 `Secure` 属性。只允许可信来源访问网关和代理。不要直接在共享网络使用明文 HTTP 或 WS。
- 所有登录者都具备连接器账号的 Shell 权限。用非管理员账号运行。令牌疑似泄露时，在网关和所有连接器更换令牌并重启，浏览器需重新登录。网关重启后若页面持续重连，刷新网页重新登录。

## 排错

| 现象 | 先检查 |
| --- | --- |
| 登录页打不开 | 在网关运行 `curl -fsS http://127.0.0.1:8787/api/health`，再检查 SSH 转发或反向代理。健康检查不会返回设备列表。 |
| 设备反复离线 | 检查令牌、设备 ID、网关 URL 和代理的 WebSocket 支持。连接器会自动重试。 |
| 找不到 tmux | 用连接器账号运行 `tmux list-sessions`。自定义 `-L` 或 `-S` socket 与默认服务分开。 |
| 能看到终端但没有 GPU 数据 | 用同一账号检查 `nvidia-smi` 的命令路径和驱动权限。CPU 进程表仅列出当前账号按 CPU 占用排序的前 20 项。 |
| 划选后没有复制 | 松手后留意右上角的「已复制到本机」提示。若浏览器阻止写入，请在终端选区中按 ⌘C 或 Ctrl+Shift+C，或在弹出的选区中按系统复制快捷键。使用 HTTPS 或 localhost 时也可检查网页剪贴板权限。 |
| Codex/Gemini `/copy` 没有复制 | 工作台会处理终端发出的 OSC 52 复制请求。浏览器允许写入时会直接复制，否则会打开文本框，可点击「复制到本机」或使用系统复制快捷键。tmux 需要继续把 OSC 52 转发给终端。 |
| 字体太小或太大 | 使用终端工具栏的 `A−` 和 `A+`，字号会保存在当前浏览器。支持 10–24px。 |
| tmux 把手缺失或拖动了其他窗格 | 竖线的把手在下端，横线的把手在右端。网页根据可见的终端单元格识别边框，支持单线、双线和粗线。若边框隐藏或使用数字、ASCII 样式，可用 `tmux set -gw pane-border-lines single` 恢复单线。建议开启 `tmux set -g mouse on` 并保留默认的 `MouseDrag1Border` 绑定。关闭鼠标时，网页退回 `Ctrl-B` 加 `Ctrl+方向键`，仅调整当前窗格，且依赖默认快捷键。 |
| 黄色 CPU 指标是什么意思 | 它是最近采样周期计算出的 CPU 使用率百分比。连接器第一次上报时需要等待一个采样间隔，之后会显示数值。 |
| 文件传输中断 | 保持网页打开，检查两端在线状态、目标目录权限、剩余空间以及文件通道。目标文件系统需要支持硬链接，同名文件不会覆盖。 |
