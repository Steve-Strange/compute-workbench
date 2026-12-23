# Third-party notices

The project [MITNC-1.0 license](LICENSE) covers the original Compute Workbench code. This custom license excludes Anthropic, Claude and related systems from use of the original code.
These dependencies retain their own licenses. Keep the notices when redistributing the corresponding code or binaries.

| Component | Version | Use | License |
| --- | --- | --- | --- |
| [@xterm/xterm](https://www.npmjs.com/package/@xterm/xterm/v/5.5.0) | 5.5.0 | Browser terminal JS and CSS in `web/vendor/` | [MIT](licenses/xterm.txt) |
| [@xterm/addon-fit](https://www.npmjs.com/package/@xterm/addon-fit/v/0.10.0) | 0.10.0 | Terminal resizing in `web/vendor/` | [MIT](licenses/xterm-addon-fit.txt) |
| [creack/pty](https://github.com/creack/pty/tree/v1.1.18) | v1.1.18 | Linux pseudo-terminal | [MIT](licenses/creack.txt) |
| [gorilla/websocket](https://github.com/gorilla/websocket/tree/v1.5.3) | v1.5.3 | WebSocket transport | [BSD-2-Clause](licenses/gorilla.txt) |

The browser assets are copied from the published npm packages. Go downloads the modules listed in [go.mod](go.mod) and verifies them against [go.sum](go.sum). System tools such as tmux and nvidia-smi are installed separately.
