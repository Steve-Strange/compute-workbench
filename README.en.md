<p align="center">
  <img src="web/mark.svg" width="66" alt="">
</p>
<h1 align="center">Compute Workbench</h1>
<p align="center"><strong>One browser for tmux sessions, GPU metrics and file transfers across Linux hosts</strong></p>
<p align="center">
  <a href="https://github.com/Steve-Strange/compute-workbench/actions/workflows/ci.yml"><img alt="CI" src="https://github.com/Steve-Strange/compute-workbench/actions/workflows/ci.yml/badge.svg?branch=main"></a>
  <a href="LICENSE"><img alt="License MITNC-1.0" src="https://img.shields.io/badge/license-MITNC--1.0-148572"></a>
  <img alt="Go 1.21.13+" src="https://img.shields.io/badge/Go-1.21.13%2B-007d9c">
  <img alt="Linux" src="https://img.shields.io/badge/platform-Linux-34435a">
</p>
<p align="center"><a href="README.md">简体中文</a> · English · <a href="configs">Example settings</a></p>

Train on one machine, evaluate on another and keep a development shell open on a third. Search for an existing tmux session, attach to it, check which GPUs are busy, then copy a checkpoint straight to the evaluation host.

[![Browser terminal connected to a tmux session on a GPU node](docs/images/workspace.png)](docs/images/workspace.png)

*The current UI is in Simplified Chinese. Screenshots show the working interface with simulated hosts, files, terminal output and metrics, including latency.*

## Try it locally

Use a regular Linux account with Bash 4.3+, Go 1.21.13 or newer, tmux, OpenSSL and procps. The first build downloads Go modules. NVIDIA hardware is optional.

```bash
git clone https://github.com/Steve-Strange/compute-workbench.git
cd compute-workbench
./scripts/quickstart.sh
```

Open [http://127.0.0.1:8787](http://127.0.0.1:8787) and enter the random token printed in your terminal. Select **node-01** and choose an existing session or **新建 tmux** (create a session). Run a command, refresh the page and resume your work.

Press `Ctrl+C` in the startup shell to stop the gateway and connector. tmux sessions survive. The trial token and temporary list of tabs only last for this run. Set `PORT=8788` before the command to use another port.

> [!WARNING]
> Anyone with the shared token can run commands as the connector account on **every** connected host. Run on trusted machines and networks only. Use SSH forwarding, a private VPN or an authenticated TLS endpoint. Never expose the gateway directly to the public internet.

## From the browser

| Control | What it does |
| --- | --- |
| **终端工作区** · Sessions | Search hosts and sessions, open several terminals, resize panes or drag items to reorder them. Closing a tmux tab leaves the session running. Ending the session requires confirmation. |
| **终端标签** · Tabs | Drag tabs left or right. Hold near the edge to scroll the tab bar. Use `Alt+←/→` on a focused tab to move it, or middle-click to close it. |
| **手机翻页** · Mobile scrolling | Swipe down with two fingers to see earlier output, or up for newer output. Pinch to zoom the page. For one-handed use, tap **上页** or **下页** in the footer. In tmux, enable mouse support with `tmux set -g mouse on`. |
| **概览** · Mobile overview | Phones start with metrics collapsed. Tap **概览** beside the device list to see hardware, metrics and session details. The browser remembers this setting separately for mobile and desktop layouts. |
| **划选即复制** · Copy on select | Drag to copy to the local clipboard on release. Multiline selections stay inside the starting pane. Double-click a word or triple-click a line. Codex and Gemini OSC 52 requests also try to write to the local clipboard, with a text fallback if the browser blocks a write. |
| **跨页选择** · Select across pages | While dragging, scroll the wheel, press `Page Up` or `Page Down`, or hold the pointer near the top or bottom of the pane to scroll automatically. In tmux, enable mouse support with `tmux set -g mouse on`. |
| **分屏** · Resize panes | Drag the grip at the bottom of a vertical divider or the right end of a horizontal one. Grips follow terminal cells, including when text contains wide characters. Enable `tmux set -g mouse on` to move the specific divider you grab. |
| **字体大小** · Font size | Use `A−` and `A+` in the terminal toolbar. The 10–24px choice is saved in this browser and applies to open and new terminals. |
| **打开终端** · Shell | Start a temporary login shell. Use tmux for long-running jobs. |
| **资源监控** · Metrics | Inspect per-GPU utilization, VRAM, temperature and power. The yellow **CPU utilization** card shows the CPU usage percentage from the latest sampling interval. Filter processes by name or PID. Metrics are sampled every five seconds. |
| **文件互传** · Transfer | Select files on the left and a destination on the right. Transfers use a separate stream, verify SHA-256 and refuse overwrites. |

| [GPU and process view](docs/images/monitor.png) | [Host-to-host file copy](docs/images/transfer.png) |
| :---: | :---: |
| [![Per-GPU telemetry](docs/images/monitor.png)](docs/images/monitor.png) | [![File selection](docs/images/transfer.png)](docs/images/transfer.png) |

## Connect another host

```mermaid
flowchart LR
  B["Browser · xterm.js"] <-->|WebSocket| G["Go gateway"]
  A["Agent · node-01"] -->|outbound| G
  C["Agent · node-02"] -->|outbound| G
  A --- T["tmux · PTY · GPU"]
  C --- U["tmux · PTY · GPU"]
```

One binary runs in two modes. The gateway serves the UI, routes WebSocket messages and saves the shared list of tmux tabs. Each agent opens an outbound connection to the gateway. Terminal output travels as binary PTY frames independently of metric sampling. File bytes flow through the gateway without a browser download.

1. Clone the repo on each Linux host and build with `go build -o workbench ./cmd/workbench`. Stop the trial first. Run commands from the project root.
2. Generate a random token once with `openssl rand -hex 32` and store it in a password manager. On the gateway, enter it at the prompt below.

```bash
read -rsp 'Shared token: ' WORKBENCH_TOKEN && echo
export WORKBENCH_TOKEN
./workbench gateway
```

3. On another machine, run `ssh -NT -o ExitOnForwardFailure=yes -L 127.0.0.1:8787:127.0.0.1:8787 user@gateway.example.org` in a separate shell. Substitute your actual SSH destination and keep the tunnel open. Skip this step for an agent on the gateway itself.
4. Run the following on that machine. Enter the same token and assign a unique ID to each agent.

```bash
read -rsp 'Shared token: ' WORKBENCH_TOKEN && echo
export WORKBENCH_TOKEN
./workbench agent -id node-02 -gateway ws://127.0.0.1:8787/api/agent/ws
```

The UI is available at the same loopback URL on the gateway or a machine with the SSH forward. For persistent services, see [environment templates](configs), [systemd user units](deploy) and the [deployment guide in Chinese](docs/deployment.md). Build once per target architecture. The gateway needs the `web/` directory alongside the executable.

## Boundaries

- One trust domain, one shared token, one gateway. The session cookie expires when the gateway restarts. All logged-in browsers share open tmux tabs and their order. Each browser saves its own theme, column widths and sidebar order.
- Agents use the account's default tmux socket. Linux provides process and memory data. GPU metrics require `nvidia-smi`. The UI shows current use and does not reserve GPUs.
- The file pane starts in the agent user's home directory or `WORKBENCH_FILE_ROOT`. Hidden entries, symlinks and recursive directory copies are excluded. This setting does not restrict shell access. Keep the page open during a transfer.
- There is no per-user authorization, automatic failover or historical metrics database.

## Development

```bash
go test -race ./...
go vet ./...
node --check web/app.js
```

The browser assets are checked in. Node.js is optional for development. See [agent](internal/agent), [gateway](internal/server), [protocol](internal/protocol) and [web UI](web).

On Linux with tmux, Node.js and Playwright (including Chromium), run `go build -o workbench ./cmd/workbench` followed by `node --test scripts/test-dividers.cjs`. Set `CHROME_BIN` to use a local Chrome installation. The test starts an isolated gateway and tmux server to check wide text, nested splits, dragging and multiline copying.

## License

[MITNC-1.0](LICENSE) for original code. It permits broad reuse, modification, distribution and commercial use, while excluding Anthropic, Claude and related systems. Redistributions must retain the license notice and exclusion terms. MITNC-1.0 is a custom license and may not be recognized as a standard open-source license by every platform. Bundled dependencies retain their own licenses as listed in [third-party notices](THIRD_PARTY_NOTICES.md).
