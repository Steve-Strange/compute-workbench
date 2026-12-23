<p align="center">
  <img src="web/mark.svg" width="66" alt="">
</p>
<h1 align="center">Compute Workbench</h1>
<p align="center"><strong>在一个浏览器窗口里管理多台 Linux 主机的 tmux、GPU 和文件</strong></p>
<p align="center">
  <a href="https://github.com/Steve-Strange/compute-workbench/actions/workflows/ci.yml"><img alt="CI" src="https://github.com/Steve-Strange/compute-workbench/actions/workflows/ci.yml/badge.svg?branch=main"></a>
  <a href="LICENSE"><img alt="License MITNC-1.0" src="https://img.shields.io/badge/license-MITNC--1.0-148572"></a>
  <img alt="Go 1.21.13+" src="https://img.shields.io/badge/Go-1.21.13%2B-007d9c">
  <img alt="Linux" src="https://img.shields.io/badge/platform-Linux-34435a">
</p>
<p align="center">简体中文 · <a href="README.en.md">English</a> · <a href="docs/deployment.md">多机部署</a> · <a href="configs">配置示例</a></p>

训练跑在一台机器，评测放在另一台，临时还要回开发机改一行命令。打开 Compute Workbench，搜索工作区就能接回原来的 tmux。看完显卡占用，可以直接把训练好的权重复制到评测机。

[![多机终端工作区，左侧选择设备和 tmux 会话，右侧实时操作终端](docs/images/workspace.png)](docs/images/workspace.png)

*截图来自实际界面。主机、任务、文件、指标与延迟均为演示数据。*

## 本机试用

用普通 Linux 账号运行。需要 Bash 4.3+、Go 1.21.13 或更新版本、tmux、OpenSSL 和 procps。首次编译需要下载 Go 依赖。没有显卡也可以使用终端和文件功能。

```bash
git clone https://github.com/Steve-Strange/compute-workbench.git
cd compute-workbench
./scripts/quickstart.sh
```

1. 打开 [http://127.0.0.1:8787](http://127.0.0.1:8787)，输入脚本在本地终端打印的随机令牌。
2. 选中 `node-01`，接入现有会话，或点 **新建 tmux**。试着运行 `date`，刷新网页后再接回。
3. 在启动脚本的终端按 `Ctrl+C` 停止试用。tmux 会话会保留，试用令牌和临时标签记录随网关退出失效。端口被占用时可用 `PORT=8788 ./scripts/quickstart.sh`。

> [!WARNING]
> 登录后可以用连接器账号执行真实命令。请像保管 SSH 私钥一样保护令牌。只在可信设备上使用，通过 SSH 隧道、受控 VPN 或 HTTPS/WSS 接入。不要把网关直接暴露到公网。

## 常用操作

| 想做什么 | 在哪里操作 |
| --- | --- |
| 接回昨天的任务 | 在搜索框按主机名或会话名查找。关闭 tmux 标签会保留任务，手动结束工作区需要再次确认。 |
| 整理终端标签 | 左右拖动顶部标签，拖到栏边可以继续滚动。聚焦标签后也可按 `Alt+←/→` 换序。中键关闭标签，tmux 会话继续运行。 |
| 手机翻页 | 两指保持间距，在终端内向下滑看历史，向上滑看较新的输出。两指张开或捏合可以缩放网页。单手操作时，点底栏的「上页」或「下页」。tmux 需开启 `tmux set -g mouse on`。 |
| 手机查看设备详情 | 手机默认收起性能指标。点设备栏右侧的「概览」展开设备信息、性能指标和工作区详情。手机和桌面分别记住展开状态。 |
| 复制终端里的文字 | 双击选词、三击选行，拖选松手后自动复制到本机。跨行拖选只复制起始窗格里的文字。Codex 或 Gemini 通过 OSC 52 发出的复制请求也会尝试写入本机剪贴板，浏览器拒绝时会弹出文本框。 |
| 跨页选择 | 按住鼠标左键，用滚轮、`Page Up` / `Page Down` 翻页，或拖到窗格上边缘、下边缘自动滚动。tmux 需要开启鼠标支持，可执行 `tmux set -g mouse on`。 |
| 调整 tmux 分屏 | 左右拖动竖线下端的把手，或上下拖动横线右端的把手。网页按终端单元格定位分隔线，中文宽字符不会挤偏把手。建议用 `tmux set -g mouse on`，这样能直接拖动指定分隔线。 |
| 临时执行命令 | 点击 **打开终端**。临时 Shell 会随连接结束，长期任务建议放在 tmux 里。 |
| 找一张空闲显卡 | 点击顶部指标，按卡查看利用率、显存、温度和功耗。黄色的 **CPU 利用率** 卡显示最近采样周期的 CPU 使用百分比。进程表可以按名称或 PID 筛选。 |
| 把结果送到另一台机器 | 打开 **文件互传**，左侧多选文件，右侧选目标目录。网关转发文件流，目标端校验 SHA-256，同名文件不会被覆盖。 |
| 换设备继续工作 | 同一网关的浏览器共享打开的 tmux 标签和标签顺序。侧栏设备与会话的顺序、栏宽和主题保存在当前浏览器。 |
| 调整终端字体 | 点击工具栏的 `A−` 或 `A+`，已打开和新建的终端都会使用新的字号。 |

| [逐卡监控与进程列表](docs/images/monitor.png) | [跨主机复制文件](docs/images/transfer.png) |
| :---: | :---: |
| [![资源监控浅色界面](docs/images/monitor.png)](docs/images/monitor.png) | [![双栏文件互传界面](docs/images/transfer.png)](docs/images/transfer.png) |

## 接入更多主机

同一个 Go 程序有两种运行方式。选一台机器运行网关，每台需要管理的机器运行一个连接器。连接器主动连接网关，浏览器只需访问网关。主机之间无需互通 SSH。

```mermaid
flowchart LR
  B["Browser · xterm.js"] <-->|WebSocket| G["Go gateway"]
  A["Agent · node-01"] -->|outbound| G
  C["Agent · node-02"] -->|outbound| G
  A --- T["tmux · PTY · GPU"]
  C --- U["tmux · PTY · GPU"]
```

- **终端**使用 WebSocket 二进制帧传输 PTY 输出。键盘输入直接发给目标终端，无需等下一次资源采样。
- **监控**默认每 5 秒采样一次。Linux 指标来自 `/proc` 和 `ps`，NVIDIA 数据需要 `nvidia-smi`。快照反映采样时的负载，工作台不会预留或调度显卡。
- **文件**走独立的 WebSocket 连接。默认根目录是连接器账号的家目录，可用 `WORKBENCH_FILE_ROOT` 修改。仅支持可见的普通文件，不递归复制目录，不跟随符号链接。

按 [多机部署指南](docs/deployment.md) 设置一份共享令牌和每台机器各自的 ID。示例包含 SSH 转发、TLS 反向代理注意事项、systemd 用户服务和排错步骤。仓库只提供通用模板，无需预先登记设备。

## 使用边界

当前版本面向一个人或完全互信的小组。所有持有令牌的人都能操作所有连接器，浏览器共享标签列表。文件面板的目录限制不约束终端权限。网关重启后需要重新登录。暂未提供多用户权限隔离、历史监控或高可用切换。

## 开发与测试

```bash
go build -o workbench ./cmd/workbench
go test -race ./...
go vet ./...
node --check web/app.js
```

前端是原生 JavaScript，xterm.js 随仓库提供。运行服务无需 Node.js。终端、资源采集和文件读写在 [internal/agent](internal/agent)，网关路由和共享标签在 [internal/server](internal/server)，界面在 [web](web)。

在装有 tmux、Node.js 和 Playwright（含 Chromium）的 Linux 环境中，构建后可运行 `node --test scripts/test-dividers.cjs`，检查中文、多层分屏、拖动和跨行复制。也可用 `CHROME_BIN` 指定 Chrome 路径。测试会启动独立的临时网关和 tmux 服务。

## 许可

原创代码采用 [MITNC-1.0 许可证](LICENSE)，允许一般用户修改、分发和商用，但排除 Anthropic、Claude 及其关联系统的使用。再分发时需保留许可证中的声明和排除条款。MITNC-1.0 是项目采用的自定义许可证，可能不会被所有开源平台识别为标准开源许可证。第三方组件继续遵守各自的许可证，详见[第三方组件许可](THIRD_PARTY_NOTICES.md)。
