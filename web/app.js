const state = {
  ws: null,
  connected: false,
  devices: new Map(),
  selectedDevice: null,
  terminals: new Map(),
  activeTerminal: null,
};

const $ = (id) => document.getElementById(id);
const deviceList = $('device-list');
const phoneLayout = matchMedia('(max-width:680px), (pointer:coarse) and (max-height:500px)');
const terminalStack = $('terminal-stack');
const current = () => state.devices.get(state.selectedDevice);
const available = (device) => state.connected && device?.online;
const sessionsOf = (device) => device?.snapshot?.sessions || [];
const isService = (session) => session.name === 'compute-workbench-agent' || session.name.startsWith('cwb-tunnel-');

// randomUUID requires a secure context. getRandomValues also works on LAN HTTP.
function newID() {
  return Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, '0')).join('');
}

function element(tag, className, text) {
  const node = document.createElement(tag);
  node.className = className;
  if (text != null) node.textContent = text;
  return node;
}

function formatBytes(value) {
  if (!value) return '—';
  const units = ['B', 'KiB', 'MiB', 'GiB', 'TiB'];
  let n = Number(value), i = 0;
  while (n >= 1024 && i < units.length - 1) { n /= 1024; i++; }
  return `${n.toFixed(n >= 10 ? 0 : 1)} ${units[i]}`;
}

function send(message) {
  if (state.ws?.readyState === WebSocket.OPEN) state.ws.send(JSON.stringify(message));
}

function setConnection(online, text) {
  state.connected = online;
  $('connection-state').textContent = text;
  $('connection-state').className = `connection ${online ? 'online' : 'offline'}`;
}

function refreshSessions() {
  const device = current();
  if (!available(device)) return;
  device.requestID = newID();
  send({ type: 'sessions_request', device_id: device.device_id, request_id: device.requestID });
}

const paths = {
  files:'M3 6h7l2 3h9v11H3z M3 6V4h7l2 2h7v3',
  file:'M6 3h8l5 5v13H6zM14 3v6h5',
  swap:'M3 7h17l-4-4m5 14H4l4 4',
  up:'M12 21V4m-7 7 7-7 7 7',
  stop:'M9 4a9 9 0 1 0 6 0M12 2v10',
  collapse: 'M4 4h16a1 1 0 0 1 1 1v14a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V5a1 1 0 0 1 1-1ZM3 9h18m-12 7 3-3 3 3',
  check: 'm4 12 5 5L20 6',
  copy: 'M8 8h12v13H8z M4 16H3V3h12v1',
  grip: 'M9 5h.1M9 12h.1M9 19h.1M15 5h.1M15 12h.1M15 19h.1',
  terminal: 'M4 4h16a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2ZM7 9l3 3-3 3m6 0h4',
  layers: 'm12 3 10 5-10 5L2 8zM2 12l10 5 10-5M2 16l10 5 10-5',
  server: 'M4 3h16q1 0 1 1v6H3V4q0-1 1-1Zm-1 11h18v6q0 1-1 1H4q-1 0-1-1Zm4-7.5h.2M7 17.5h.2M16 6.5h1.5M16 17.5h1.5',
  cloud: 'M6 18a4.5 4.5 0 0 1-1-8.9 7 7 0 0 1 13.4.6A4.2 4.2 0 1 1 18 18Z',
  desktop: 'M4 4h16q2 0 2 2v10H2V6q0-2 2-2ZM12 16v4m-4 0h8',
  search: 'M17 10a7 7 0 1 0-14 0 7 7 0 0 0 14 0ZM15 15l6 6',
  chart: 'M3 3v18h18M8 16v-5m5 5V5m5 11V8',
  gpu: 'M5 5h14v14H5zM9 9h6v6H9zM9 2v3m6-3v3M9 19v3m6-3v3M2 9h3m-3 6h3M19 9h3m-3 6h3',
  memory: 'M2 6h20v11H2zM6 10v3m4-3v3m4-3v3m4-3v3M5 17v2m14-2v2m-9-2v2m4-2v2',
  drive: 'M2 13 5 5h14l3 8v6H2zm0 0h20M6 16h.2m3.8 0h.2',
  activity: 'M2 12h5l3-9 4 18 3-9h5',
  plus: 'M12 5v14M5 12h14',
  refresh: 'M20 5v5h-5m5 0A8 8 0 0 0 5 7m-1 12v-5h5m-5 0a8 8 0 0 0 15 3',
  close: 'm6 6 12 12M18 6 6 18',
  expand: 'M8 4H4v4m12-4h4v4M4 16v4h4m8 0h4v-4',
  restore: 'M4 8h4V4m8 0v4h4M4 16h4v4m8 0v-4h4',
  sun: 'M16 12a4 4 0 1 1-8 0 4 4 0 1 1 8 0ZM12 2v2m0 16v2M2 12h2m16 0h2M5 5l1.4 1.4M19 5l-1.4 1.4M5 19l1.4-1.4M19 19l-1.4-1.4',
  moon: 'M21 13A9 9 0 1 1 11 3a7.6 7.6 0 0 0 10 10Z',
  key: 'M21 8a6 6 0 0 1-7.5 5.8L11 16v2H8v3H3v-4l6-6A6 6 0 1 1 21 8ZM16 7h.2',
  network: 'M9 3h6v5H9zM3 16h6v5H3zm12 0h6v5h-6zM12 8v4m-6 4v-4h12v4',
  eye: 'M2 12s3-7 10-7 10 7 10 7-3 7-10 7S2 12 2 12ZM15 12a3 3 0 1 1-6 0 3 3 0 1 1 6 0',
  eyeOff: 'M3 3l18 18M9 5.5Q17 3 22 12l-2 3M5 7l-3 5q5 10 15 6m-8-8q-1 6 5 5',
  arrow:'M4 12h16m-7-7 7 7-7 7',
  next:'m9 6 6 6-6 6',
  prompt:'m5 6 6 6-6 6m8-1h6',
  clock:'M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0ZM12 7v5l3 2',
};

function icon(key) {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('aria-hidden', 'true');
  const path = document.createElementNS(svg.namespaceURI, 'path');
  path.setAttribute('d', paths[key]);
  svg.append(path);
  return svg;
}
document.querySelectorAll('[data-icon]').forEach((node) => node.replaceWith(icon(node.dataset.icon)));

const themeButton = $('toggle-theme');
function setTheme(light) {
  document.documentElement.dataset.theme = light ? 'light' : 'dark';
  themeButton.replaceChildren(icon(light ? 'moon' : 'sun'));
  themeButton.title = light ? '切换到深色' : '切换到浅色';
}
function preference(key, value) {
  try {
    if (value === undefined) return localStorage.getItem('cwb-' + key);
    localStorage.setItem('cwb-' + key, value);
  } catch { /* Storage may be unavailable in private browsing. */ }
}
setTheme(preference('theme') === 'light');
themeButton.onclick = () => {
  setTheme(document.documentElement.dataset.theme !== 'light');
  preference('theme', document.documentElement.dataset.theme);
};

const terminalFontMin = 10;
const terminalFontMax = 24;
const terminalFontDefault = matchMedia('(max-width: 700px)').matches ? 12 : 14;
const savedTerminalFont = Number(preference('font-size'));
let terminalFontSize = Number.isInteger(savedTerminalFont) && savedTerminalFont >= terminalFontMin && savedTerminalFont <= terminalFontMax
  ? savedTerminalFont : terminalFontDefault;
const fontSizeLabel = $('font-size-label');
const fontSmaller = $('font-smaller');
const fontLarger = $('font-larger');
function renderFontSize() {
  fontSizeLabel.textContent = terminalFontSize + 'px';
  fontSmaller.disabled = terminalFontSize <= terminalFontMin;
  fontLarger.disabled = terminalFontSize >= terminalFontMax;
}
function setTerminalFontSize(size) {
  terminalFontSize = Math.max(terminalFontMin, Math.min(terminalFontMax, Math.round(size)));
  preference('font-size', terminalFontSize);
  renderFontSize();
  for (const terminal of state.terminals.values()) {
    terminal.xterm.options.fontSize = terminalFontSize;
    if (terminal.outputNode.isConnected) {
      terminal.fit.fit();
      renderTerminalSelection(terminal);
      refreshTerminalLinkHover(terminal, true);
      scheduleTmuxResizeUpdate(terminal);
    }
  }
}
fontSmaller.onclick = () => setTerminalFontSize(terminalFontSize - 1);
fontLarger.onclick = () => setTerminalFontSize(terminalFontSize + 1);
renderFontSize();

const tmuxResizeHandles = $('tmux-resize-handles');
const tmuxResizeKeys = {
  left: '\x1b[1;5D',
  right: '\x1b[1;5C',
  up: '\x1b[1;5A',
  down: '\x1b[1;5B',
};
function sendTmuxResize(t, direction, cells) {
  if (!t || t.ended || !t.session || cells === 0) return;
  const key = tmuxResizeKeys[direction];
  if (!key) return;
  const step = '\x02' + key;
  send({type:'terminal_input', terminal_id:t.id, data:step.repeat(Math.min(24, Math.abs(cells)))});
}
// A terminal column is a cell, not a Unicode character or a DOM text offset.
// Read xterm's parsed buffer so wide glyphs, combining marks and repaints
// cannot move a border. Normalize light, heavy and double tmux borders.
function tmuxBorderRows(xterm, includePlainRules = false) {
  const buffer = xterm.buffer.active;
  const cell = buffer.getNullCell();
  const rows = [];
  for (let y = 0; y < xterm.rows; y++) {
    const line = buffer.getLine(buffer.viewportY + y);
    let row = '';
    if (line && /[·←→↑↓\u2500-\u257f]/.test(line.translateToString(true))) {
      for (let x = 0; x < xterm.cols; x++) {
        const code = line.getCell(x, cell)?.getCode();
        row += code === 0xb7 || (code >= 0x2500 && code <= 0x257f) || (code >= 0x2190 && code <= 0x2193)
          ? String.fromCharCode(code) : ' ';
      }
      row = row.replace(/[┃║┆┇┊┋╎╏←→]/g,'│').replace(/[━═╌╍┄┅┈┉↑↓]/g,'─')
        .replace(/[┝-┣╞-╠]/g,'├').replace(/[┥-┫╡-╣]/g,'┤')
        .replace(/[┭-┳╤-╦]/g,'┬').replace(/[┵-┻╧-╩]/g,'┴').replace(/[┽-╋╪-╬]/g,'┼');
      // A plain rule printed by an application has no junctions or styling.
      // Keep unstyled rules if they bound tmux's dotted filler instead.
      if (!includePlainRules && /^─+$/.test(row) && cell.isAttributeDefault() &&
          buffer.getLine(buffer.viewportY+y+1)?.getCell(0, cell)?.getCode() !== 0xb7) row = '';
    }
    rows.push(row.padEnd(xterm.cols));
  }
  return rows;
}

// A tmux split spans its parent rectangle, even when it only occupies a
// few rows of the terminal. Recurse into each side to find nested splits.
// Bounds are inclusive. A status line may occupy either outer edge.
function tmuxDividers(rows) {
  const splits = [];
  if (!rows.length) return splits;
  // Another attached client can keep the tmux window smaller than the
  // browser. The frame next to tmux's dotted padding is not a divider.
  const edge = rows.findIndex((row,y) => /^[─┴┼]+[┘┛╝]?·*$/.test(row) && /^·+$/.test(rows[y+1]));
  let first = 0, last = edge < 0 ? rows.length - 1 : edge - 1;
  const padding = rows[Math.floor(last / 2)]?.match(/[│┤┐┓╗]·+$/);
  const rightEdge = padding ? padding.index - 1 : rows[0].length - 1;
  const title = row => /^──.*──$/.test(row.slice(0, rightEdge+1));
  // A title with an outward-facing junction can follow up to five
  // status rows. Never skip over another border to reach a title.
  for (let i = 0; i <= Math.min(5,last); i++) {
    if (!rows[i].trim()) continue;
    if (title(rows[i]) && rows[i].includes('┬')) first = i;
    break;
  }
  for (let i = last; i >= Math.max(first,last-5); i--) {
    if (!rows[i].trim()) continue;
    if (title(rows[i]) && rows[i].includes('┴')) last = i;
    break;
  }
  const hasTitles = [rows[first],rows[first+1],rows[last-1],rows[last]].some(row => row && title(row));
  function visit(left, top, right, bottom) {
    for (let x = left + 1; x < right; x++) {
      let from = top, to = bottom;
      if (top === first && !'│├┤┼'.includes(rows[top][x])) from++;
      if (bottom === last && !'│├┤┼'.includes(rows[bottom][x])) to--;
      if (rows[from]?.[x] === '┬') from++;
      if (rows[to]?.[x] === '┴') to--;
      // A pane title can cover a T junction, but a short segment still
      // needs at least one vertical stroke, not just a row of crosses.
      if (from > to) continue;
      let y = from;
      let stroke = false;
      while (y <= to && '│├┤┼'.includes(rows[y][x])) {
        if (rows[y][x] === '│') stroke = true;
        y++;
      }
      if (y <= to || !stroke) continue;
      // At a cross, the upper and lower borders may belong to different
      // splits even though they are perfectly aligned on screen.
      for (let i = from; i <= to; i++) {
        if (rows[i][x] !== '┼') continue;
        if (i > from) splits.push({vertical:true, at:x, from, to:i-1});
        from = i+1;
      }
      if (from <= to) splits.push({vertical:true, at:x, from, to});
      visit(left, top, x - 1, bottom);
      visit(x + 1, top, right, bottom);
      return;
    }
    for (let y = top + 1; y < bottom; y++) {
      const row = rows[y];
      if (left && !'├┼'.includes(row[left-1])) continue;
      if (right < rightEdge && !'┤┼'.includes(row[right+1])) continue;
      const part = row.slice(left, right+1);
      // With pane-border-status enabled, tmux embeds titles between strokes.
      if (!/^[─┬┴┼]+$/.test(part) && !(hasTitles && /^──.*──$/.test(part))) continue;
      // Skip the outer pane title next to a top or bottom status bar.
      if (y === first+1 || y === last-1) continue;
      splits.push({vertical:false, at:y, from:left, to:right});
      visit(left, top, right, y - 1);
      visit(left, y + 1, right, bottom);
      return;
    }
  }
  visit(0, first, rightEdge, last);
  return splits;
}

let tmuxResizeFrame = 0;
let tmuxHandleLayout = '';
let stopTmuxDrag;

function bindTmuxResizeHandle(handle, t, split, cellSize) {
  const {vertical,at,from,to} = split;
  handle.onpointerdown = event => {
    if (event.button !== 0 || stopTmuxDrag || t.id !== state.activeTerminal || t.ended) return;
    event.preventDefault();
    handle.setPointerCapture(event.pointerId);
    handle.classList.add('dragging');
    const pos = e => vertical ? e.clientX : e.clientY;
    const limit = (vertical ? t.xterm.cols : t.xterm.rows) - 2;
    const tracking = ['drag','any'].includes(t.xterm.modes.mouseTrackingMode);
    // Press on a straight stroke close to the grip. The midpoint may be
    // a junction with another split, or part of a pane title.
    const grid = tmuxBorderRows(t.xterm);
    let anchor = to;
    while (anchor > from && (vertical ? grid[anchor]?.[at] !== '│' : grid[at]?.[anchor] !== '─')) anchor--;
    const mouse = (code, n, end = 'M') => '\x1b[<' + code + ';' +
      (vertical ? n+1 : anchor+1) + ';' + (vertical ? anchor+1 : n+1) + end;
    const input = data => send({type:'terminal_input', terminal_id:t.id, data});
    let target = at, sent = at, frame = 0, pressed = false;
    const flush = () => {
      frame = 0;
      if (target === sent || t.ended || t.id !== state.activeTerminal) return;
      if (tracking) {
        input((pressed ? '' : mouse(0,at)) + mouse(32,target));
        pressed = true;
      } else {
        const direction = vertical ? (target > sent ? 'right' : 'left') : (target > sent ? 'down' : 'up');
        sendTmuxResize(t, direction, target - sent);
      }
      sent = target;
    };
    function move(next) {
      if (next.pointerId !== event.pointerId) return;
      target = Math.min(limit, Math.max(1, at + Math.round((pos(next) - pos(event)) / cellSize)));
      const offset = (target - at) * cellSize;
      handle.style.transform = (vertical ? 'translateX(' : 'translateY(') + offset + 'px)';
      if (!frame) frame = requestAnimationFrame(flush);
    }
    function finish(next) {
      if (next?.pointerId != null && next.pointerId !== event.pointerId) return;
      if (next?.type === 'pointerup') move(next);
      cancelAnimationFrame(frame);
      if (next?.type === 'pointerup') flush();
      if (pressed && !t.ended) input(mouse(0,sent,'m'));
      handle.onpointermove = handle.onpointerup = handle.onpointercancel = handle.onlostpointercapture = null;
      window.removeEventListener('blur', finish);
      handle.classList.remove('dragging');
      handle.style.transform = '';
      if (handle.hasPointerCapture(event.pointerId)) handle.releasePointerCapture(event.pointerId);
      stopTmuxDrag = null;
      scheduleTmuxResizeUpdate(t);
    }
    stopTmuxDrag = finish;
    handle.onpointermove = move;
    handle.onpointerup = handle.onpointercancel = handle.onlostpointercapture = finish;
    window.addEventListener('blur', finish);
  };
}

function updateTmuxResizeHandles() {
  const t = state.terminals.get(state.activeTerminal);
  if (stopTmuxDrag) return;
  const screen = t?.outputNode.querySelector('.xterm-screen');
  const rect = screen?.getBoundingClientRect();
  const splits = t?.session && !t.ended && rect?.width && rect.height ?
    tmuxDividers(tmuxBorderRows(t.xterm)) : [];
  if (!splits.length) {
    tmuxHandleLayout = '';
    tmuxResizeHandles.replaceChildren();
    tmuxResizeHandles.classList.add('hidden');
    return;
  }
  tmuxResizeHandles.classList.remove('hidden');
  const host = tmuxResizeHandles.getBoundingClientRect();
  const dx = rect.left - host.left, dy = rect.top - host.top;
  const w = rect.width / t.xterm.cols, h = rect.height / t.xterm.rows;
  const key = JSON.stringify([t.id,dx,dy,w,h,splits]);
  if (key === tmuxHandleLayout) return;
  tmuxHandleLayout = key;
  tmuxResizeHandles.replaceChildren();
  for (const split of splits) {
    const {vertical,at,from,to} = split;
    const handle = element('button', 'tmux-resize-handle ' + (vertical ? 'vertical' : 'horizontal'));
    handle.type = 'button';
    handle.setAttribute('aria-label', '拖动调整第 ' + (at+1) + (vertical ? ' 列' : ' 行') + '的 tmux 分隔线');
    handle.title = '拖动调整这条 tmux 分隔线';
    const length = Math.min(42, (to-from+1) * (vertical ? h : w));
    handle.style[vertical ? 'height' : 'width'] = length + 'px';
    handle.style.left = dx + (vertical ? (at+.5)*w - 4.5 : (to+1)*w - length) + 'px';
    handle.style.top = dy + (vertical ? (to+1)*h - length : (at+.5)*h - 4.5) + 'px';
    bindTmuxResizeHandle(handle, t, split, vertical ? w : h);
    tmuxResizeHandles.append(handle);
  }
}

function scheduleTmuxResizeUpdate(t = state.terminals.get(state.activeTerminal)) {
  if (!t?.session || t.id !== state.activeTerminal || tmuxResizeFrame) return;
  tmuxResizeFrame = requestAnimationFrame(() => {
    tmuxResizeFrame = 0;
    updateTmuxResizeHandles();
  });
}

const hostID = (d) => d.device_id;
const userSessions = (d) => sessionsOf(d).filter((s) => !isService(s));
const gpuList = (d) => available(d) ? d.snapshot?.gpus || [] : [];
const number = (n) => Number.isFinite(n) ? n.toLocaleString('en-US', {maximumFractionDigits: 1}) : '—';
const percent = (n) => (Number.isFinite(n) ? Math.round(n) + '%' : '—');
const gib = (n) => n / 1073741824;
const gpuName = (name) => name.replace(/^NVIDIA (GeForce )?/, '').replace(/ Generation$/, '');
const clock = (date) => date ? new Date(date).toLocaleTimeString('zh-CN', { hour12: false }) : '';
function hardware(d) {
  const gpus = gpuList(d);
  if (!gpus.length) return available(d) ? (d.snapshot ? '无 GPU 数据' : '等待 GPU 数据') : '设备离线';
  const models = [...new Set(gpus.map((g) => gpuName(g.name)))];
  return models.length === 1 ? gpus.length + ' × ' + models[0] : gpus.length + ' 张 GPU';
}

const devicePriority = new Map();
function rememberOrder(ids) {
  devicePriority.clear();
  ids.forEach((id, i) => devicePriority.set(id, i));
}
let initialOrder;
try { initialOrder = JSON.parse(preference('order')); } catch {}
rememberOrder(Array.isArray(initialOrder) ? initialOrder : []);
function deviceOrder(a, b) {
  return (devicePriority.get(hostID(a)) ?? devicePriority.size) - (devicePriority.get(hostID(b)) ?? devicePriority.size)
    || hostID(a).localeCompare(hostID(b));
}
function renderDevices() {
  const devices = [...state.devices.values()].sort(deviceOrder);
  const online = devices.filter(available);
  $('device-count').textContent = online.length + ' / ' + devices.length + ' 在线';
  $('gpu-total').textContent = online.reduce((sum, d) => sum + gpuList(d).length, 0) + ' 张 GPU';
  $('session-total').textContent = online.reduce((sum, d) => sum + userSessions(d).length, 0) + ' 个工作区';
  for (const [index,d] of devices.entries()) {
    const id = hostID(d);
    if (!d.item) {
      const item = element('button', 'device-item');
      item.dataset.device = id;
      const machine = element('span', 'machine');
      machine.append(icon('server'));
      const text = element('span', 'device-text');
      text.append(element('strong', 'device-name', id), element('small', 'device-meta'));
      const grip = element('span','grip');
      grip.append(icon('grip'));
      grip.title = '拖动排序，或按 Alt + ↑ / ↓';
      item.append(grip, machine, text, element('span', 'count'));
      item.onclick = () => selectDevice(id);
      d.item = item;
    }
    if (deviceList.children[index] !== d.item) deviceList.insertBefore(d.item, deviceList.children[index] || null);
    const selected = id === state.selectedDevice;
    d.item.classList.toggle('active', selected);
    d.item.classList.toggle('offline', !available(d));
    d.item.setAttribute('aria-pressed', selected);
    const meta = d.item.querySelector('.device-meta');
    meta.textContent = hardware(d);
    const count = d.item.querySelector('.count');
    count.textContent = !available(d) || !d.snapshot || d.snapshot.session_error ? '—' : userSessions(d).length;
    count.title = '用户工作区数量';
    d.item.title = [id, meta.textContent, count.textContent + ' 个工作区', '拖动排序'].join(' · ');
  }
}

// Keep the order in the DOM and in the device comparator used by snapshots and search.
function sortable(list, selector, breakpoint, save, onDragEnd) {
  const controls = '.end-session, .close-tab';
  function moveItem(item, before) {
    if (before === item || before === item.nextElementSibling || before && before.parentElement !== list) return;
    list.insertBefore(item, before);
    save([...list.children].filter(node => node.matches(selector)), item);
    item.scrollIntoView({block:'nearest', inline:'nearest'});
  }
  list.addEventListener('keydown', (event) => {
    const item = event.target.closest(selector);
    if (!item || item.parentNode !== list || event.target.closest(controls) || !event.altKey || !['ArrowUp','ArrowDown','ArrowLeft','ArrowRight'].includes(event.key)) return;
    event.preventDefault();
    if (['ArrowUp','ArrowLeft'].includes(event.key)) moveItem(item, item.previousElementSibling || item);
    else if (item.nextElementSibling?.matches(selector)) moveItem(item, item.nextElementSibling.nextElementSibling);
    (item.querySelector('.session-open') || item).focus();
  });

  list.addEventListener('pointerdown', (event) => {
    const item = event.target.closest(selector);
    if (!item || item.parentNode !== list || event.target.closest(controls) || event.button || !event.isPrimary) return;
    // Keep a finger swipe on the rest of the card free for scrolling.
    if (event.pointerType !== 'mouse' && !event.target.closest('.grip')) return;
    const horizontal = breakpoint === null || phoneLayout.matches || matchMedia('(max-width:'+breakpoint+'px)').matches;
    const {pointerId,clientX,clientY} = event;
    const rect = item.getBoundingClientRect();
    const cancel = new AbortController();
    const options = {signal:cancel.signal};
    let ghost, marker, before, position, frame, edgeStep;
    function mark() {
      marker?.classList.remove('drop-before', 'drop-after');
      const others = [...list.children].filter(node => node !== item && node.matches(selector));
      before = others.find(node => {
        const box = node.getBoundingClientRect();
        return position < (horizontal ? box.left + box.width / 2 : box.top + box.height / 2);
      });
      marker = before || others.at(-1);
      marker?.classList.add(before ? 'drop-before' : 'drop-after');
    }
    function scroll() {
      frame = 0;
      if (!edgeStep) return;
      const old = list.scrollLeft;
      list.scrollLeft += edgeStep;
      if (list.scrollLeft === old) return;
      mark();
      frame = requestAnimationFrame(scroll);
    }
    function move(e) {
      if (e.pointerId !== pointerId) return;
      if (!ghost) {
        if (Math.hypot(e.clientX-clientX, e.clientY-clientY) < 5) return;
        list.setPointerCapture(pointerId);
        ghost = item.cloneNode(true);
        ghost.removeAttribute('data-device');
        ghost.removeAttribute('data-session');
        ghost.setAttribute('aria-hidden','true');
        ghost.classList.add('drag-preview');
        Object.assign(ghost.style, {width:rect.width+'px',height:rect.height+'px'});
        document.body.append(ghost);
        item.classList.add('being-moved');
      }
      ghost.style.left = rect.left + e.clientX - clientX + 'px';
      ghost.style.top = rect.top + (breakpoint === null ? 0 : e.clientY - clientY) + 'px';
      const edge = list.getBoundingClientRect();
      position = horizontal ? rect.left + rect.width / 2 + e.clientX - clientX : rect.top + rect.height / 2 + e.clientY - clientY;
      if (breakpoint === null) {
        edgeStep = e.clientX < edge.left + 24 ? -10 : e.clientX > edge.right - 24 ? 10 : 0;
        if (edgeStep && !frame) frame = requestAnimationFrame(scroll);
      } else if (horizontal) {
        list.scrollLeft += e.clientX < edge.left+24 ? -14 : e.clientX > edge.right-24 ? 14 : 0;
      } else {
        list.scrollTop += e.clientY < edge.top+24 ? -14 : e.clientY > edge.bottom-24 ? 14 : 0;
      }
      mark();
    }
    function finish(e) {
      if (e.pointerId != null && e.pointerId !== pointerId) return;
      cancel.abort();
      if (!ghost) return;
      cancelAnimationFrame(frame);
      marker?.classList.remove('drop-before', 'drop-after');
      item.classList.remove('being-moved');
      ghost.remove();
      if (list.hasPointerCapture(pointerId)) list.releasePointerCapture(pointerId);
      if (e.type === 'pointerup' && item.isConnected) moveItem(item, before || list.querySelector("details"));
      onDragEnd?.();
    }
    window.addEventListener('pointermove', move, options);
    for (const type of ['pointerup','pointercancel','blur']) window.addEventListener(type, finish, options);
    list.addEventListener('lostpointercapture', event => {
      if (event.target === list) finish(event);
    }, options);
  });
}
sortable(deviceList, '.device-item', 810, items => {
  const ids = items.map(node => node.dataset.device);
  rememberOrder(ids);
  preference('order', JSON.stringify(ids));
});
sortable($('session-list'), '.session-item', 680, items => {
  preference('sessions-'+state.selectedDevice, JSON.stringify(items.map(node=>node.dataset.session)));
});

// The saved value is the user's preferred width. Fit it to the current viewport
// without overwriting it on a temporary resize or on a narrow screen.
function setupDivider(id, variable, defaultWidth, min, max) {
  const grip = $(id);
  let choice = Number(preference(id)) || 0;
  let width;
  function resize(w) {
    const limit = Math.max(min, Math.round(max()));
    width = Math.min(limit, Math.max(min, Math.round(w || defaultWidth())));
    document.documentElement.style.setProperty(variable, width+'px');
    grip.setAttribute('aria-valuenow', width);
    grip.setAttribute('aria-valuemin', min);
    grip.setAttribute('aria-valuemax', limit);
  }
  function save(value) {
    resize(value);
    choice = value === 0 ? 0 : width;
    preference(id, choice);
  }
  grip.ondblclick = () => save(0);
  grip.onkeydown = (event) => {
    const step = event.shiftKey ? 32 : 8;
    const sizes = {ArrowLeft:width-step, ArrowRight:width+step, Home:min, End:max(), Enter:0};
    if (!Object.hasOwn(sizes,event.key)) return;
    event.preventDefault();
    save(sizes[event.key]);
  };
  grip.onpointerdown = (event) => {
    if (event.button || !event.isPrimary) return;
    const start = width;
    grip.setPointerCapture(event.pointerId);
    grip.classList.add('resizing');
    grip.onpointermove = (e) => {
      if (e.pointerId === event.pointerId) resize(start + e.clientX - event.clientX);
    };
    grip.onpointerup = () => { if (width !== start) save(width); };
    grip.onlostpointercapture = () => {
      grip.onpointermove = grip.onpointerup = null;
      grip.classList.remove('resizing');
      resize(choice);
      focusTerminal();
    };
  };
  resize(choice);
  window.addEventListener('resize', () => resize(choice));
  return () => resize(choice);
}
setupDivider('resize-devices', '--rail',
  () => Math.min(232, Math.max(166, innerWidth * .16)), 144, () => Math.min(380, innerWidth * .28));
const fitSessions = setupDivider('resize-sessions', '--sessions',
  () => Math.min(242, Math.max(172, innerWidth * .16)), 142,
  () => Math.min(460, ($('workspace').clientWidth || innerWidth) - 390));
new ResizeObserver(fitSessions).observe($('workspace'));

function setMetrics(visible) {
  $('metrics').classList.toggle('hidden', !visible);
  $('device-detail').classList.toggle('compact', phoneLayout.matches && !visible);
  const button = $('toggle-metrics');
  button.setAttribute('aria-expanded', visible);
  button.title = (visible ? '收起' : '展开') + (phoneLayout.matches ? '设备概览' : '指标');
  button.setAttribute('aria-label', button.title);
}
function applyOverviewLayout() {
  const button = $('toggle-metrics');
  if (phoneLayout.matches) deviceList.after(button);
  else $('open-shell').before(button);
  setMetrics(phoneLayout.matches ? preference('metrics-mobile') === 'visible' : preference('metrics') !== 'hidden');
}
applyOverviewLayout();
phoneLayout.addEventListener('change', applyOverviewLayout);
// The active chips can move off screen when a phone rotates or the overview opens.
const mobileLists = new ResizeObserver(entries => {
  if (!phoneLayout.matches) return;
  for (const {target} of entries) {
    const active = target.querySelector('.active');
    if (!active || !target.clientWidth) continue;
    const item = active.getBoundingClientRect();
    const bar = target.getBoundingClientRect();
    if (item.left < bar.left) target.scrollLeft += item.left - bar.left;
    else if (item.right > bar.right) target.scrollLeft += item.right - bar.right;
  }
});
mobileLists.observe(deviceList);
mobileLists.observe($('session-list'));
mobileLists.observe($('terminal-tabs'));
$('toggle-metrics').onclick = () => {
  const visible = $('metrics').classList.contains('hidden');
  setMetrics(visible);
  preference(phoneLayout.matches ? 'metrics-mobile' : 'metrics', visible ? 'visible' : 'hidden');
  focusTerminal();
};

function selectDevice(deviceID) {
  const tab = [...state.terminals.values()].reverse().find((t) => t.deviceID === deviceID && !t.ended);
  state.selectedDevice = deviceID;
  $('process-filter').value = '';
  showTerminal(tab, false);
  $('session-list').scrollTop = 0;
  if (!tab || !phoneLayout.matches) $('session-list').scrollLeft = 0;
  $('monitor').scrollTop = 0;
  refreshSessions();
}

function meter(value) {
  const node = element('div', 'meter');
  const fill = element('span', '');
  fill.style.width = Math.min(100, Math.max(0, value || 0)) + '%';
  node.append(fill);
  return node;
}

function renderMetrics(snap, gpus) {
  const memory = snap.memory || {};
  const cpu = typeof snap.cpu_percent === 'number' && Number.isFinite(snap.cpu_percent)
    ? Math.min(100, Math.max(0, snap.cpu_percent)) : NaN;
  const avg = gpus.reduce((n,g) => n + g.utilization_percent, 0) / gpus.length;
  const used = gpus.reduce((n,g) => n + g.memory_used_bytes, 0);
  const total = gpus.reduce((n,g) => n + g.memory_total_bytes, 0);
  const cards = [
    ['gpu','GPU 利用率',percent(avg), '', avg, gpus.map((g) => g.utilization_percent)],
    ['memory','显存占用',total ? number(gib(used)) : '—',total ? '/ ' + number(gib(total)) + ' GiB' : '',100*used/total],
    ['drive','系统内存',memory.total_bytes ? number(gib(memory.used_bytes)) : '—',memory.total_bytes ? '/ ' + number(gib(memory.total_bytes)) + ' GiB' : '',100*memory.used_bytes/memory.total_bytes],
    ['activity','CPU 利用率',percent(cpu),Number.isFinite(cpu) ? '' : '等待采样', cpu, Number.isFinite(cpu) ? [cpu] : []],
  ];
  const grid = $('metrics');
  if (!grid.children.length) {
    for (const [key, label] of cards) {
      const item = element('button', 'metric-card ' + key);
      const heading = element('span', 'metric-label', label);
      heading.prepend(icon(key));
      const body = element('span', 'metric-value');
      body.append(element('strong',''),element('small',''));
      item.append(heading, body, element('span', 'plot'));
      item.onclick = () => showMonitor(true);
      grid.append(item);
    }
  }
  cards.forEach(([key, label, main, unit, ratio, samples], index) => {
    const item = grid.children[index];
    item.querySelector('strong').textContent = main;
    item.querySelector('small').textContent = unit;
    const plot = item.querySelector('.plot');
    plot.replaceChildren();
    item.querySelector('.metric-label > span')?.remove();
    item.title = label + ' · 点击查看资源监控';
    if (key === 'activity') {
      if (!Number.isFinite(cpu)) {
        item.title = '等待 CPU 使用率采样';
        return;
      }
      samples.forEach((n,i) => {
        if (!Number.isFinite(n)) return;
        const bar = meter(n);
        bar.title = 'CPU 使用率 · ' + percent(n);
        plot.append(bar);
      });
      item.title = '最近采样周期的 CPU 使用率 · ' + percent(cpu);
    } else if (samples) {
      item.title = gpus.map((g) => 'GPU ' + g.index + ' · ' + percent(g.utilization_percent)).join('\n');
      for (const n of samples) plot.append(meter(n));
    } else if (Number.isFinite(ratio)) {
      item.title = label + ' · ' + main + ' ' + unit + ' · ' + percent(ratio);
      plot.append(meter(ratio));
      item.querySelector('.metric-label').append(element('span', '', percent(ratio)));
    }
  });
}
function showMonitor(monitoring) {
  preference('view', monitoring ? 'monitor' : 'workspace');
  $('monitor-tab').setAttribute('aria-pressed', monitoring);
  $('workspace-tab').setAttribute('aria-pressed', !monitoring);
  $('workspace').classList.toggle('hidden', monitoring);
  $('monitor').classList.toggle('hidden', !monitoring);
  if (monitoring) renderMonitor();
  else focusTerminal();
}

function renderDevice() {
  const device = current();
  $('empty-state').classList.toggle('hidden', !!device);
  $('device-detail').classList.toggle('hidden', !device);
  if (!device) return;
  const snap = available(device) && device.snapshot || {};
  const id = hostID(device);
  document.title = id + ' · Compute Workbench';
  $('device-title').textContent = id;
  $('device-status').className = available(device) ? 'online' : 'offline';
  $('device-status').textContent = available(device) ? '在线' : '离线';
  $('device-subtitle').textContent = [hardware(device), snap.platform, snap.hostname].filter(Boolean).join('   /   ');
  $('device-subtitle').title = $('device-subtitle').textContent;
  $('footer-host').textContent = id;
  $('last-update').textContent = snap.collected_at ? '更新于 ' + clock(snap.collected_at) : '暂无数据';
  $('terminal-empty').querySelector('h2').textContent = available(device)
    ? userSessions(device).length ? '选择一个工作区' : '开始新的会话' : '设备已离线';
  $('terminal-empty').querySelector('p').textContent = !available(device)
    ? '切换到在线设备，或等待连接器重新上线'
    : userSessions(device).length ? '接入已有的 tmux 会话，或直接打开临时终端' : '新建 tmux 保留任务，或打开终端临时执行命令';
  for (const key of ['new-tmux','add-session','open-shell','add-shell','refresh-sessions']) $(key).disabled = !available(device);
  renderMetrics(snap, gpuList(device));
  renderSessions();
  if (!$('monitor').classList.contains('hidden')) renderMonitor();
}

function renderSessions() {
  const device = current();
  if (!device) return;
  const list = $('session-list');
  const sessions = sessionsOf(device);
  const active = state.terminals.get(state.activeTerminal);
  const problem = !available(device) ? '设备已离线' : !device.snapshot ? '正在读取工作区…'
    : device.snapshot.session_error ? '无法读取 tmux · ' + device.snapshot.session_error : '';
  const key = JSON.stringify([hostID(device), problem, sessions, active?.session, active?.ended]);
  if (key === list.dataset.key) return;
  list.dataset.key = key;
  const expanded = list.querySelector('details')?.open;
  const normal = userSessions(device);
  let order;
  try { order = JSON.parse(preference('sessions-'+hostID(device))); } catch {}
  if (Array.isArray(order)) {
    const rank = new Map(order.map((name,i)=>[name,i]));
    normal.sort((a,b)=>(rank.get(a.name) ?? order.length) - (rank.get(b.name) ?? order.length));
  }
  $('session-count').textContent = problem ? '—' : normal.length;
  if (problem) {
    list.replaceChildren(element('p', 'empty-list', problem));
    return;
  }
  const items = new Map([...list.querySelectorAll('[data-session]')].map((node) => [node.dataset.session,node]));
  function sessionItem(session) {
    const item = items.get(session.name) || element('div','session-item');
    item.dataset.session = session.name;
    item.classList.toggle('active', !active?.ended && session.name === active?.session);
    const label = element('span','session-text');
    const meta = element('small','session-meta');
    meta.append(session.windows + ' 个窗口',element('span',session.attached ? 'attached' : '',session.attached ? '已连接' : '未连接'));
    label.append(element('strong','',session.name),meta);
    const open = element('button','session-open');
    open.title = session.name;
    open.append(label);
    open.onclick = () => openTerminal('attach',session.name);
    item.replaceChildren(open);
    if (!isService(session)) {
      const grip = element('span','grip');
      grip.title = '拖动排序，或按 Alt + ↑ / ↓';
      grip.append(icon('grip'));
      const end = element('button','end-session icon-button');
      end.append(icon('stop'));
      end.title = session.identity ? '结束 tmux 工作区' : '等待连接器更新';
      end.setAttribute('aria-label','结束工作区 ' + session.name);
      end.disabled = !session.identity;
      end.onclick = () => confirmEnd(device,session);
      item.prepend(grip);
      item.append(end);
    }
    return item;
  }
  const nodes = normal.map(sessionItem);
  if (!normal.length) {
    const btn = element('button','start-workspace','新建首个工作区');
    btn.prepend(icon('plus'));
    btn.onclick = () => $('new-tmux').click();
    nodes.push(btn);
  }
  const services = sessions.filter(isService);
  if (services.length) {
    const details = element('details','services');
    details.open = !!expanded;
    details.append(element('summary','','工作台服务 (' + services.length + ')'),...services.map(sessionItem));
    nodes.push(details);
  }
  list.replaceChildren(...nodes);
}

function renderMonitor() {
  const snap = available(current()) && current().snapshot || {};
  const cards = $('gpu-cards');
  const gpus = snap.gpus || [];
  $('gpu-count').textContent = gpus.length;
  $('sample-time').textContent = snap.collected_at ? clock(snap.collected_at) + ' 采样' : '暂无采样';
  cards.replaceChildren();
  if (!gpus.length) cards.append(element('p','muted','暂时没有显卡数据'));
  for (const gpu of gpus) {
    const card = element('section', 'panel gpu-card');
    const head = element('div', 'gpu-heading');
    head.append(element('strong','','GPU ' + gpu.index), element('small','',gpuName(gpu.name)));
    card.append(head);
    const ratio = 100 * gpu.memory_used_bytes / gpu.memory_total_bytes;
    for (const [label, value, n, cls] of [
      ['计算',percent(gpu.utilization_percent),gpu.utilization_percent,'gpu'],
      ['显存',number(gib(gpu.memory_used_bytes)) + ' / ' + number(gib(gpu.memory_total_bytes)) + ' GiB',ratio,'memory'],
    ]) {
      const row = element('div', 'gpu-row',label);
      row.append(element('strong','',value));
      const bar = meter(n);
      bar.classList.add(cls);
      card.append(row,bar);
    }
    const stats = element('div','stats');
    stats.append('温度 ',element('strong','',number(gpu.temperature_celsius) + ' °C'),'功耗 ',element('strong','',number(gpu.power_watts) + ' W'));
    card.append(stats);
    cards.append(card);
  }
  renderProcesses();
}

function renderProcesses() {
  const snap = available(current()) && current().snapshot || {};
  const filter = $('process-filter').value.trim().toLowerCase();
  const rows = [
    ...(snap.gpu_processes || []).map((p) => ['GPU', p.pid, p.name, formatBytes(p.memory_bytes), '—', '—', p.gpu_uuid]),
    ...(snap.processes || []).map((p) => ['CPU', p.pid, p.command, '—', number(p.cpu_percent)+'%', number(p.memory_percent)+'%', '']),
  ].filter((r) => r.join(' ').toLowerCase().includes(filter));
  const list = $('process-list');
  $('process-count').textContent = rows.length;
  if (!rows.length) {
    list.replaceChildren(element('p','empty-list',filter ? '没有匹配的进程' : '暂无进程数据'));
    return;
  }
  const table = document.createElement('table');
  const header = table.createTHead().insertRow();
  for (const title of ['类型','PID','进程 / 命令','显存','CPU','内存']) header.append(element('th','',title));
  const body = table.createTBody();
  for (const row of rows) {
    const tr = body.insertRow();
    row.slice(0,6).forEach((value, i) => {
      const cell = tr.insertCell();
      if (i === 0) cell.append(element('span',value === 'GPU' ? 'gpu-badge':'cpu-badge',value));
      else cell.textContent = value;
      if (i === 2) cell.title = [value,row[6]].filter(Boolean).join(' · ');
    });
  }
  list.replaceChildren(table);
}

function focusTerminal() {
  const t = state.terminals.get(state.activeTerminal);
  if (!t || !t.outputNode.isConnected || $('workspace').classList.contains('hidden')) return;
  requestAnimationFrame(() => {
    if (state.activeTerminal !== t.id || !t.outputNode.clientWidth) return;
    t.fit.fit();
    if (!t.ended) t.xterm.focus();
  });
}

function showTerminal(terminal, reveal = true) {
  stopTmuxDrag?.();
  clearTerminalLinkHover();
  resumeTab = null;
  try {
    if (terminal?.session) sessionStorage.setItem('cwb-active-tab',JSON.stringify({deviceID:terminal.deviceID,session:terminal.session}));
    else sessionStorage.removeItem('cwb-active-tab');
  } catch {}
  if (terminal) state.selectedDevice = terminal.deviceID;
  if (state.selectedDevice) preference('device', state.selectedDevice);
  state.activeTerminal = terminal?.id || null;
  terminalStack.replaceChildren();
  $('terminal-empty').classList.toggle('hidden', !!terminal);
  $('expand-terminal').disabled = !terminal;
  if (!terminal) expandTerminal(false);
  if (terminal) {
    terminalStack.append(terminal.view);
    if (reveal) showMonitor(false);
    else focusTerminal();
  }
  renderTabs();
  renderDevices();
  renderDevice();
  current()?.item?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  if (phoneLayout.matches) $('session-list').querySelector('.active')?.scrollIntoView({block:'nearest',inline:'nearest'});
}

function expandTerminal(expanded) {
  terminalStack.parentElement.classList.toggle('expanded', expanded);
  $('expand-terminal').setAttribute('aria-pressed', String(expanded));
  $('expand-terminal').replaceChildren(icon(expanded ? 'restore' : 'expand'));
  $('expand-terminal').title = expanded ? '还原布局' : '放大终端';
  $('expand-terminal').setAttribute('aria-label',$('expand-terminal').title);
  state.terminals.get(state.activeTerminal)?.xterm.focus();
}

const macKeyboard = /Mac|iPhone|iPad/.test(navigator.platform);
let statusTimer;
function terminalNotice(text) {
  clearTimeout(statusTimer);
  $('copy-status').textContent = text;
  statusTimer = setTimeout(() => { $('copy-status').textContent = ''; }, 1650);
}
function showCopyResult(copied) {
  if (copied) terminalNotice('已复制到本机');
}
const manualCopy = $('manual-copy');
manualCopy.querySelector('.primary').onclick = () => manualCopy.close();
manualCopy.querySelector('#manual-copy-now').onclick = async () => {
  const field = manualCopy.querySelector('textarea');
  const text = field.value;
  let copied = false;
  if (navigator.clipboard?.writeText) {
    try { await navigator.clipboard.writeText(text); copied = true; } catch {}
  }
  if (!copied) copied = copyViaEvent(text, field);
  if (copied) {
    manualCopy.close();
    terminalNotice('已复制到本机');
  }
};
manualCopy.onclose = () => {
  manualCopy.querySelector('textarea').value = '';
  focusTerminal();
  manualCopy.querySelector('textarea').value = '';
  focusTerminal();
};

// A LAN HTTP page usually has no navigator.clipboard. Write during the
// user's copy gesture, without moving focus away from xterm or reading the clipboard.
function copyViaEvent(text, field) {
  let written = false;
  function onCopy(event) {
    if (!event.clipboardData) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    event.clipboardData.setData('text/plain', text);
    written = true;
  }
  // WebKit needs a native selection to dispatch copy. xterm renders the
  // highlight itself, so briefly select text in its focused input without
  // blurring the terminal or overwriting pending keyboard/IME input.
  const useField = field && document.activeElement === field && !field.value;
  document.addEventListener('copy', onCopy, true);
  try {
    if (useField) {
      field.value = text;
      field.select();
    }
    return document.execCommand('copy') && written;
  }
  catch { return false; }
  finally {
    document.removeEventListener('copy', onCopy, true);
    if (useField) field.value = '';
  }
}
function showManualCopy(text, message = '浏览器未允许直接复制。请用系统复制快捷键复制下方文字。') {
  manualCopy.querySelector('p').textContent = message;
  const field = manualCopy.querySelector('textarea');
  field.value = text;
  manualCopy.showModal();
  field.focus();
  field.select();
}
function decodeOsc52(value) {
  try {
    const binary = atob(value.replace(/\s/g, ''));
    const bytes = Uint8Array.from(binary, (char) => char.charCodeAt(0));
    return new TextDecoder().decode(bytes);
  } catch {
    return '';
  }
}
async function handleOsc52(t, value) {
  const text = decodeOsc52(value);
  if (!text) return;
  let copied = false;
  if (navigator.clipboard?.writeText) {
    try { await navigator.clipboard.writeText(text); copied = true; } catch {}
  }
  if (!copied) copied = copyViaEvent(text, t.xterm.textarea);
  if (copied) terminalNotice('终端内容已复制到本机');
  else showManualCopy(text, '终端请求复制。浏览器未授权自动写入，请点击「复制到本机」或使用系统复制快捷键。');
}
function stripOsc52(t, payload) {
  const decoder = t.oscDecoder || (t.oscDecoder = new TextDecoder());
  t.oscPending = (t.oscPending || '') + decoder.decode(payload, {stream:true});
  const prefix = '\x1b]52;';
  let visible = '';
  while (t.oscPending) {
    const start = t.oscPending.indexOf(prefix);
    if (start < 0) {
      let keep = '';
      for (let length = 1; length < prefix.length; length++) {
        if (t.oscPending.endsWith(prefix.slice(0, length))) keep = prefix.slice(0, length);
      }
      visible += t.oscPending.slice(0, t.oscPending.length - keep.length);
      t.oscPending = keep;
      break;
    }
    visible += t.oscPending.slice(0, start);
    const bodyStart = start + prefix.length;
    const bel = t.oscPending.indexOf('\x07', bodyStart);
    const st = t.oscPending.indexOf('\x1b\\', bodyStart);
    let end = -1;
    let terminatorLength = 0;
    if (bel >= 0 && (st < 0 || bel < st)) {
      end = bel;
      terminatorLength = 1;
    } else if (st >= 0) {
      end = st;
      terminatorLength = 2;
    }
    if (end < 0) {
      t.oscPending = t.oscPending.slice(start);
      break;
    }
    const body = t.oscPending.slice(bodyStart, end);
    t.oscPending = t.oscPending.slice(end + terminatorLength);
    const separator = body.indexOf(';');
    const value = separator < 0 ? '' : body.slice(separator + 1);
    if (value && value !== '?') void handleOsc52(t, value);
  }
  return visible;
}
function isStyledStatusRow(xterm, y, rightEdge) {
  if (rightEdge < 0) return false;
  const buffer = xterm.buffer.active;
  const line = buffer.getLine(buffer.viewportY + y);
  if (!line) return false;
  const cell = buffer.getNullCell();
  for (let x = 0; x <= rightEdge; x++) {
    if (!line.getCell(x, cell)) return false;
    if (cell.getWidth() === 0) continue;
    if (cell.isAttributeDefault() || (cell.getBgColorMode() === 0 && !cell.isInverse())) return false;
  }
  return true;
}
function cellFromPointer(t, event) {
  const screen = t.outputNode.querySelector('.xterm-screen');
  if (!screen) return null;
  const rect = screen.getBoundingClientRect();
  if (!rect.width || !rect.height) return null;
  return {
    column: Math.max(0, Math.min(t.xterm.cols - 1, Math.floor((event.clientX - rect.left) / (rect.width / t.xterm.cols)))),
    row: Math.max(0, Math.min(t.xterm.rows - 1, Math.floor((event.clientY - rect.top) / (rect.height / t.xterm.rows)))),
  };
}
function tmuxSelectionRegion(t, origin, includePlainRules = false) {
  if (!t.session || t.xterm.buffer.active.type !== 'alternate') return null;
  const rows = tmuxBorderRows(t.xterm, includePlainRules);
  if (!rows.length) return null;
  const edge = rows.findIndex((row, y) => /^[─┴┼]+[┘┛╝]?·*$/.test(row) && /^·+$/.test(rows[y + 1]));
  const last = edge < 0 ? rows.length - 1 : edge - 1;
  const padding = rows[Math.floor(Math.max(0, last) / 2)]?.match(/[│┤┐┓╗]·+$/);
  const rightEdge = padding ? padding.index - 1 : t.xterm.cols - 1;
  if (last < 0 || rightEdge < 0 || origin.column > rightEdge || origin.row > last) return null;
  const region = {left:0, right:rightEdge, top:0, bottom:last};
  const splits = tmuxDividers(rows);
  let verticalBounded = false;
  for (const {vertical, at, from, to} of splits) {
    const across = vertical ? origin.row : origin.column;
    if (across < from || across > to) continue;
    if (vertical) {
      if (origin.column <= at) region.right = Math.min(region.right, at - 1);
      else region.left = Math.max(region.left, at + 1);
      region.top = Math.max(region.top, from);
      region.bottom = Math.min(region.bottom, to);
      verticalBounded = true;
    } else {
      if (origin.row <= at) region.bottom = Math.min(region.bottom, at - 1);
      else region.top = Math.max(region.top, at + 1);
    }
  }
  if (!verticalBounded) {
    for (let y = region.top; y <= Math.min(region.bottom - 1, 2); y++) {
      if (y < origin.row && /^──.*──$/.test(rows[y].slice(region.left, region.right + 1))) region.top = y + 1;
    }
    if (region.bottom === last && origin.row < region.bottom && isStyledStatusRow(t.xterm, region.bottom, rightEdge)) {
      region.bottom--;
    }
    if (origin.row < region.bottom && /^──.*──$/.test(rows[region.bottom].slice(region.left, region.right + 1))) {
      region.bottom--;
    }
  }
  return region.left <= region.right && region.top <= region.bottom &&
    origin.row >= region.top && origin.row <= region.bottom ? region : null;
}
function sameSelectionRegion(a, b) {
  if (!a && !b) return true;
  return Boolean(a && b && a.left === b.left && a.right === b.right && a.top === b.top && a.bottom === b.bottom);
}
function capturePaneSnapshot(xterm, region) {
  const buffer = xterm.buffer.active;
  const cell = buffer.getNullCell();
  const left = region ? region.left : 0;
  const right = region ? region.right : xterm.cols - 1;
  const top = region ? region.top : 0;
  const bottom = region ? region.bottom : xterm.rows - 1;
  const width = Math.max(1, right - left + 1);
  const height = Math.max(1, bottom - top + 1);
  const rows = new Array(height);
  let copyMode = null;
  for (let i = 0; i < height; i++) {
    const line = buffer.getLine(buffer.viewportY + top + i);
    const cells = new Array(width);
    const widths = new Array(width);
    for (let c = 0; c < width; c++) {
      if (line?.getCell(left + c, cell)) {
        const w = cell.getWidth();
        widths[c] = w;
        cells[c] = w === 0 ? '' : (cell.getChars() || ' ');
      } else {
        widths[c] = 1;
        cells[c] = ' ';
      }
    }
    if (widths[0] === 0) {
      widths[0] = 1;
      cells[0] = ' ';
    }
    let validCols = width;
    let hasBadge = false;
    // tmux overlays [pos/total] (optionally prefixed with HH:MM:SS) in mode-style
    // at the top-right corner of a pane in copy-mode. Read its offset and strip it.
    // A tmux pane-border-status line can occupy the first row. In that layout
    // copy-mode's position badge is rendered on the next row, so inspect the
    // small header area instead of assuming it is always row zero.
    if (i <= 2 && line?.getCell(right, cell) && !cell.isAttributeDefault() && cells[width - 1] === ']') {
      const fg = cell.getFgColor(), fgMode = cell.getFgColorMode();
      const bg = cell.getBgColor(), bgMode = cell.getBgColorMode(), inv = cell.isInverse();
      let b = width - 1;
      while (b >= 0 && line.getCell(left + b, cell) &&
        cell.getFgColor() === fg && cell.getFgColorMode() === fgMode &&
        cell.getBgColor() === bg && cell.getBgColorMode() === bgMode &&
        cell.isInverse() === inv) {
        b--;
      }
      const badgeStart = b + 1;
      const badgeText = cells.slice(badgeStart).join('');
      const match = badgeText.match(/^(?:\d\d:\d\d:\d\d )?\[(\d+)\/(\d+)\]$/);
      if (match) {
        copyMode = {pos:Number(match[1]), total:Number(match[2]), badgeCols:badgeStart};
        validCols = badgeStart;
        hasBadge = true;
        for (let c = badgeStart; c < width; c++) {
          cells[c] = ' ';
          widths[c] = 1;
        }
      }
    }
    rows[i] = {cells, widths, raw:cells.slice(0, validCols).join(''), validCols, hasBadge};
  }
  return {rows, copyMode, width, height};
}
function computePaneScrollDelta(prev, next, expectedDir) {
  const H = next.height;
  if (!prev || prev.height !== H || prev.width !== next.width) return null;
  const rowsEqual = (a, b) => {
    const len = Math.min(a.validCols, b.validCols);
    return a.raw.slice(0, len) === b.raw.slice(0, len);
  };
  const overlap = (d, trim = 0) => {
    const fromY = Math.max(trim, -d + trim);
    const toY = Math.min(H - 1 - trim, H - 1 - d - trim);
    if (toY < fromY) return {ok:false, count:0, nonBlank:0};
    let nonBlank = 0;
    for (let y = fromY; y <= toY; y++) {
      const a = prev.rows[y + d], b = next.rows[y];
      if (!rowsEqual(a, b)) return {ok:false, count:0, nonBlank:0};
      const len = Math.min(a.validCols, b.validCols);
      if (/\S/.test(b.raw.slice(0, len))) nonBlank++;
    }
    return {ok:true, count:toY - fromY + 1, nonBlank};
  };
  if (prev.copyMode?.pos === next.copyMode?.pos && overlap(0).ok) return 0;
  let hint = null;
  if (prev.copyMode && next.copyMode) {
    hint = (next.copyMode.total - next.copyMode.pos) - (prev.copyMode.total - prev.copyMode.pos);
  } else if (!prev.copyMode && next.copyMode) {
    hint = -next.copyMode.pos;
  } else if (prev.copyMode && !next.copyMode) {
    hint = prev.copyMode.pos;
  }
  if (hint !== null) {
    if (hint === 0 && overlap(0).ok) return 0;
    if (Math.abs(hint) < H - 1 && overlap(hint).ok) return hint;
    if (Math.abs(hint) >= H - 1) return hint;
  }
  const candidates = [];
  const primary = expectedDir < 0 ? -1 : 1;
  for (let step = 1; step <= H - 2; step++) candidates.push(primary * step);
  for (let step = 1; step <= H - 2; step++) candidates.push(-primary * step);
  for (const d of candidates) {
    const res = overlap(d, 0);
    if (res.ok && (res.nonBlank > 0 || hint === d)) return d;
  }
  if (H >= 6) {
    for (const d of candidates) {
      const res = overlap(d, 1);
      if (res.ok && res.count >= 3 && res.nonBlank > 0) return d;
    }
  }
  if (hint !== null) return hint;
  return overlap(0).ok ? 0 : null;
}
function mergeVirtualSnapshot(sel, snap) {
  for (let i = 0; i < snap.rows.length; i++) {
    const v = sel.vOffset + i;
    const nextRow = snap.rows[i];
    if (nextRow.hasBadge) {
      const existing = sel.vRows.get(v);
      if (existing && !existing.hasBadge &&
          existing.raw.slice(0, nextRow.validCols) === nextRow.raw.slice(0, nextRow.validCols)) {
        continue;
      }
    }
    sel.vRows.set(v, nextRow);
  }
  sel.lastSnap = snap;
}
function rowWidthsForSelection(t, sel, row) {
  const minCol = sel.region ? sel.region.left : 0;
  const maxCol = sel.region ? sel.region.right : t.xterm.cols - 1;
  const width = maxCol - minCol + 1;
  if (sel.alt) {
    const vrow = sel.vRows.get(row);
    return vrow ? {cells:vrow.cells, widths:vrow.widths, minCol, width} : null;
  }
  const buffer = t.xterm.buffer.active;
  const line = buffer.getLine(row);
  if (!line) return null;
  const cell = buffer.getNullCell();
  const cells = new Array(width);
  const widths = new Array(width);
  for (let c = 0; c < width; c++) {
    if (line.getCell(minCol + c, cell)) {
      const w = cell.getWidth();
      widths[c] = w;
      cells[c] = w === 0 ? '' : (cell.getChars() || ' ');
    } else {
      widths[c] = 1;
      cells[c] = ' ';
    }
  }
  return {cells, widths, minCol, width};
}
function wordBoundsAt(t, sel, row, col) {
  const info = rowWidthsForSelection(t, sel, row);
  const minCol = sel.region ? sel.region.left : 0;
  const maxCol = (sel.region ? sel.region.right : t.xterm.cols - 1) + 1;
  if (!info || info.width <= 0) {
    const c = Math.max(minCol, Math.min(maxCol - 1, col));
    return [c, Math.min(maxCol, c + 1)];
  }
  let idx = Math.max(0, Math.min(info.width - 1, col - minCol));
  if (info.widths[idx] === 0 && idx > 0) idx--;
  const kind = (ch) => {
    if (!ch || /^\s+$/.test(ch)) return 0;
    if (/^[\u3040-\u30ff\u3400-\u9fff\uf900-\ufaff]+$/.test(ch)) return 2;
    if (/^[()[\]{}'"`,;:|<>│┃║─━═]+$/.test(ch)) return 3;
    return 1;
  };
  const target = kind(info.cells[idx]);
  let start = idx;
  while (start > 0) {
    let prev = start - 1;
    if (info.widths[prev] === 0 && prev > 0) prev--;
    if (kind(info.cells[prev]) !== target) break;
    start = prev;
  }
  let end = idx + (info.widths[idx] === 2 ? 2 : 1);
  while (end < info.width) {
    if (kind(info.cells[end]) !== target) break;
    end += info.widths[end] === 2 ? 2 : 1;
  }
  return [minCol + start, Math.min(maxCol, minCol + end)];
}
function snapBoundaryColumn(t, sel, row, col, isEnd) {
  const minCol = sel.region ? sel.region.left : 0;
  const maxCol = (sel.region ? sel.region.right : t.xterm.cols - 1) + 1;
  const clamped = Math.max(minCol, Math.min(maxCol, col));
  if (clamped <= minCol || clamped >= maxCol) return clamped;
  const info = rowWidthsForSelection(t, sel, row);
  if (!info) return clamped;
  const idx = clamped - minCol;
  if (info.widths[idx] === 0) return isEnd ? Math.min(maxCol, clamped + 1) : Math.max(minCol, clamped - 1);
  return clamped;
}
function resolveSelectionRange(t, sel = t.sel) {
  if (!sel?.active || !sel.anchor || !sel.focus) return null;
  const minCol = sel.region ? sel.region.left : 0;
  const maxCol = (sel.region ? sel.region.right : t.xterm.cols - 1) + 1;
  if (sel.mode === 'line') {
    const r1 = Math.min(sel.anchor.row, sel.focus.row);
    const r2 = Math.max(sel.anchor.row, sel.focus.row);
    return {start:{row:r1, col:minCol}, end:{row:r2, col:maxCol}};
  }
  if (sel.mode === 'word') {
    const [a0, a1] = sel.anchor.word || wordBoundsAt(t, sel, sel.anchor.row, sel.anchor.col);
    const [f0, f1] = wordBoundsAt(t, sel, sel.focus.row, sel.focus.col);
    if (sel.focus.row > sel.anchor.row || (sel.focus.row === sel.anchor.row && f0 >= a0)) {
      return {start:{row:sel.anchor.row, col:a0}, end:{row:sel.focus.row, col:f1}};
    }
    return {start:{row:sel.focus.row, col:f0}, end:{row:sel.anchor.row, col:a1}};
  }
  const forward = sel.focus.row > sel.anchor.row ||
    (sel.focus.row === sel.anchor.row && sel.focus.col >= sel.anchor.col);
  const rawStart = forward ? sel.anchor : sel.focus;
  const rawEnd = forward ? sel.focus : sel.anchor;
  const start = {row:rawStart.row, col:snapBoundaryColumn(t, sel, rawStart.row, rawStart.col, false)};
  const end = {row:rawEnd.row, col:snapBoundaryColumn(t, sel, rawEnd.row, rawEnd.col, true)};
  if (start.row === end.row && start.col >= end.col) return null;
  return {start, end};
}
function hasTerminalSelection(t) {
  return Boolean(t && resolveSelectionRange(t));
}
function renderTerminalSelection(t) {
  const layer = t?.selectionLayer;
  if (!layer) return;
  layer.replaceChildren();
  const range = resolveSelectionRange(t);
  if (!range) return;
  const screen = t.outputNode.querySelector('.xterm-screen');
  const rect = screen?.getBoundingClientRect();
  if (!rect?.width || !rect.height) return;
  const sel = t.sel;
  const cellW = rect.width / t.xterm.cols;
  const cellH = rect.height / t.xterm.rows;
  const minCol = sel.region ? sel.region.left : 0;
  const maxCol = (sel.region ? sel.region.right : t.xterm.cols - 1) + 1;
  const minSr = sel.region ? sel.region.top : 0;
  const maxSr = sel.region ? sel.region.bottom : t.xterm.rows - 1;
  const frag = document.createDocumentFragment();
  let block = null;
  const flushBlock = () => {
    if (!block) return;
    const box = document.createElement('div');
    box.style.left = (block.c1 * cellW) + 'px';
    box.style.top = (block.sr * cellH) + 'px';
    box.style.width = ((block.c2 - block.c1) * cellW) + 'px';
    box.style.height = (block.rows * cellH) + 'px';
    frag.append(box);
    block = null;
  };
  for (let sr = minSr; sr <= maxSr; sr++) {
    const r = sel.alt ? sel.vOffset + (sr - minSr) : t.xterm.buffer.active.viewportY + sr;
    if (r < range.start.row || r > range.end.row) {
      flushBlock();
      continue;
    }
    const c1 = r === range.start.row ? Math.max(minCol, range.start.col) : minCol;
    const c2 = r === range.end.row ? Math.min(maxCol, range.end.col) : maxCol;
    if (c2 <= c1) {
      flushBlock();
      continue;
    }
    if (block && block.c1 === c1 && block.c2 === c2 && block.sr + block.rows === sr) {
      block.rows++;
    } else {
      flushBlock();
      block = {sr, rows:1, c1, c2};
    }
  }
  flushBlock();
  layer.append(frag);
}
function stopSelectionAutoScroll(sel) {
  if (!sel) return;
  clearTimeout(sel.autoTimer);
  sel.autoTimer = 0;
  sel.autoDir = 0;
  sel.autoOver = 0;
}
function clearTerminalSelection(t) {
  const sel = t?.sel;
  if (!sel) return;
  stopSelectionAutoScroll(sel);
  clearTimeout(sel.scrollTimer);
  clearTimeout(sel.snapshotTimer);
  sel.snapshotTimer = 0;
  sel.scrollTimer = 0;
  sel.scrollInFlight = false;
  sel.finishScroll = null;
  sel.copyOrigin = null;
  sel.queuedScrollTicks = 0;
  sel.active = false;
  sel.dragging = false;
  sel.anchor = null;
  sel.focus = null;
  sel.vRows?.clear();
  sel.lastSnap = null;
  t.xterm.clearSelection();
  t.selectionLayer?.replaceChildren();
  flushDeferredTerminalWrites(t);
}
function selectedTerminalText(t) {
  const range = resolveSelectionRange(t);
  if (!range) return '';
  const sel = t.sel;
  const minCol = sel.region ? sel.region.left : 0;
  const maxCol = (sel.region ? sel.region.right : t.xterm.cols - 1) + 1;
  const lines = [];
  if (sel.alt) {
    for (let v = range.start.row; v <= range.end.row; v++) {
      const c1 = v === range.start.row ? Math.max(minCol, range.start.col) : minCol;
      const c2 = v === range.end.row ? Math.min(maxCol, range.end.col) : maxCol;
      if (c2 <= c1) continue;
      const vrow = sel.vRows.get(v);
      if (vrow) lines.push(vrow.cells.slice(c1 - minCol, c2 - minCol).join('').replace(/\u00a0/g, ' ').replace(/ +$/, ''));
    }
    return lines.join('\n');
  }
  const buffer = t.xterm.buffer.active;
  for (let y = range.start.row; y <= range.end.row; y++) {
    const c1 = y === range.start.row ? Math.max(minCol, range.start.col) : minCol;
    const c2 = y === range.end.row ? Math.min(maxCol, range.end.col) : maxCol;
    if (c2 <= c1) continue;
    const line = buffer.getLine(y);
    if (!line) continue;
    const joinPrev = !sel.region && y > range.start.row && line.isWrapped && lines.length > 0;
    const trimRight = Boolean(sel.region) || !(y < range.end.row && buffer.getLine(y + 1)?.isWrapped);
    let part = line.translateToString(trimRight, c1, c2).replace(/\u00a0/g, ' ');
    if (trimRight) part = part.replace(/ +$/, '');
    if (joinPrev) lines[lines.length - 1] += part;
    else lines.push(part);
  }
  return lines.join('\n');
}
function writeTerminalOutput(t, visible) {
  const sel = t.sel;
  if (sel?.dragging && !sel.scrollInFlight && performance.now() > sel.allowWritesUntil &&
      sel.deferredBytes + visible.length <= 2097152) {
    sel.deferredChunks.push(visible);
    sel.deferredBytes += visible.length;
    return;
  }
  t.xterm.write(visible, () => onTerminalWriteParsed(t));
}
function flushDeferredTerminalWrites(t) {
  const sel = t?.sel;
  if (!sel?.deferredChunks.length) return;
  const merged = sel.deferredChunks.join('');
  sel.deferredChunks.length = 0;
  sel.deferredBytes = 0;
  if (!t.ended) t.xterm.write(merged, () => onTerminalWriteParsed(t));
}
function pointerSelectionPoint(t, sel, point) {
  const screen = t.outputNode.querySelector('.xterm-screen');
  const rect = screen?.getBoundingClientRect();
  if (!rect?.width || !rect.height) return null;
  const cellW = rect.width / t.xterm.cols;
  const cellH = rect.height / t.xterm.rows;
  const minCol = sel.region ? sel.region.left : 0;
  const maxCol = sel.region ? sel.region.right : t.xterm.cols - 1;
  const minRow = sel.region ? sel.region.top : 0;
  const maxRow = sel.region ? sel.region.bottom : t.xterm.rows - 1;
  const paneTop = rect.top + minRow * cellH;
  const paneBottom = rect.top + (maxRow + 1) * cellH;
  const paneLeft = rect.left + minCol * cellW;
  const paneRight = rect.left + (maxCol + 1) * cellW;
  const rawRow = Math.floor((point.clientY - rect.top) / cellH);
  const screenRow = Math.max(minRow, Math.min(maxRow, rawRow));
  let col;
  if (point.clientY < paneTop) col = minCol;
  else if (point.clientY > paneBottom) col = maxCol + 1;
  else if (point.clientX <= paneLeft) col = minCol;
  else if (point.clientX >= paneRight) col = maxCol + 1;
  else col = Math.max(minCol, Math.min(maxCol + 1, minCol + Math.round((point.clientX - paneLeft) / cellW)));
  const cellCol = Math.max(minCol, Math.min(maxCol, minCol + Math.floor((point.clientX - paneLeft) / cellW)));
  const row = sel.alt ? sel.vOffset + (screenRow - minRow) : t.xterm.buffer.active.viewportY + screenRow;
  return {row, col, cellCol, screenRow, paneTop, paneBottom, cellH};
}
function requestPaneScroll(t, dir, ticks = 1) {
  const sel = t.sel;
  if (!sel?.active || t.ended || !dir || ticks <= 0) return false;
  if (!sel.alt) {
    const before = t.xterm.buffer.active.viewportY;
    t.xterm.scrollLines(dir * ticks);
    if (t.xterm.buffer.active.viewportY === before) return false;
    if (sel.dragging && sel.lastPointer) {
      const pt = pointerSelectionPoint(t, sel, sel.lastPointer);
      if (pt) sel.focus = {row:pt.row, col:sel.mode === 'word' ? pt.cellCol : pt.col};
    }
    renderTerminalSelection(t);
    return true;
  }
  if (t.xterm.modes.mouseTrackingMode === 'none') {
    if (t.session && !sel.warnedAboutMouse) {
      sel.warnedAboutMouse = true;
      terminalNotice('当前 tmux 未接收滚轮，开启 mouse 后可跨页划选');
    }
    return false;
  }
  flushDeferredTerminalWrites(t);
  const H = sel.region ? (sel.region.bottom - sel.region.top + 1) : t.xterm.rows;
  const maxBatch = Math.max(1, Math.floor((H - 2) / 5));
  if (sel.scrollInFlight) {
    sel.queuedScrollTicks = Math.min(maxBatch * 2, (sel.queuedScrollDir === dir ? sel.queuedScrollTicks : 0) + ticks);
    sel.queuedScrollDir = dir;
    return true;
  }
  const batch = Math.min(maxBatch, Math.max(1, ticks));
  if (ticks > batch) {
    sel.queuedScrollDir = dir;
    sel.queuedScrollTicks = Math.min(maxBatch * 2, ticks - batch);
  }
  const col = (sel.region ? Math.floor((sel.region.left + sel.region.right) / 2) : Math.floor(t.xterm.cols / 2)) + 1;
  const row = (sel.region ? Math.floor((sel.region.top + sel.region.bottom) / 2) : Math.floor(t.xterm.rows / 2)) + 1;
  const encoding = t.xterm._core?.coreMouseService?.activeEncoding || 'SGR';
  let seq = '';
  if (encoding === 'DEFAULT') {
    if (col <= 223 && row <= 223) seq = '\x1b[M' + String.fromCharCode(dir < 0 ? 96 : 97, 32 + col, 32 + row);
  } else {
    seq = '\x1b[<' + (dir < 0 ? 64 : 65) + ';' + col + ';' + row + 'M';
  }
  if (!seq) return false;
  sel.expectedDir = dir;
  sel.scrollInFlight = true;
  sel.allowWritesUntil = performance.now() + 220;
  clearTimeout(sel.scrollTimer);
  sel.scrollTimer = setTimeout(() => {
    sel.scrollInFlight = false;
    if (sel.finishScroll) sel.finishScroll();
    else if (sel.dragging && sel.queuedScrollTicks > 0) {
      const qd = sel.queuedScrollDir, qt = sel.queuedScrollTicks;
      sel.queuedScrollTicks = 0;
      requestPaneScroll(t, qd, qt);
    }
  }, 240);
  send({type:'terminal_input', terminal_id:t.id, data:seq.repeat(batch)});
  return true;
}
function updateSelectionAutoScroll(t, point) {
  const sel = t.sel;
  if (!sel?.dragging || t.ended || t.id !== state.activeTerminal) return stopSelectionAutoScroll(sel);
  const pt = pointerSelectionPoint(t, sel, point);
  if (!pt) return stopSelectionAutoScroll(sel);
  const lip = Math.min(6, pt.cellH * 0.35);
  let dir = 0, over = 0;
  if (point.clientY < pt.paneTop || (sel.movedRow && point.clientY <= pt.paneTop + lip)) {
    dir = -1;
    over = Math.max(1, pt.paneTop + lip - point.clientY);
  } else if (point.clientY > pt.paneBottom || (sel.movedRow && point.clientY >= pt.paneBottom - lip)) {
    dir = 1;
    over = Math.max(1, point.clientY - (pt.paneBottom - lip));
  }
  if (!dir || (sel.alt && t.xterm.modes.mouseTrackingMode === 'none')) {
    return stopSelectionAutoScroll(sel);
  }
  sel.autoDir = dir;
  sel.autoOver = over;
  if (sel.autoTimer) return;
  const step = () => {
    sel.autoTimer = 0;
    if (!sel.dragging || !sel.autoDir || t.ended || t.id !== state.activeTerminal) return;
    if (sel.alt) {
      const ticks = sel.autoOver > 56 ? 2 : 1;
      const delay = sel.autoOver > 36 ? 65 : sel.autoOver > 14 ? 90 : 135;
      requestPaneScroll(t, sel.autoDir, ticks);
      sel.autoTimer = setTimeout(step, delay);
    } else {
      const lines = sel.autoOver > 42 ? 6 : sel.autoOver > 18 ? 3 : 1;
      requestPaneScroll(t, sel.autoDir, lines);
      sel.autoTimer = setTimeout(step, 45);
    }
  };
  sel.autoTimer = setTimeout(step, 45);
}
function onTerminalWriteParsed(t) {
  scheduleTmuxResizeUpdate(t);
  if (t.hoveredLink) refreshTerminalLinkHover(t, true);
  const sel = t.sel;
  if (!sel?.active) return;
  if (!sel.alt) {
    if (sel.dragging && sel.lastPointer) {
      const pt = pointerSelectionPoint(t, sel, sel.lastPointer);
      if (pt) sel.focus = {row:pt.row, col:sel.mode === 'word' ? pt.cellCol : pt.col};
    }
    renderTerminalSelection(t);
    return;
  }
  if (t.xterm.buffer.active.type !== 'alternate') {
    clearTerminalSelection(t);
    return;
  }
  if (sel.dragging && (sel.scrollInFlight || sel.expectedDir)) {
    // A tmux redraw can span several PTY writes. Sample once the burst settles.
    clearTimeout(sel.snapshotTimer);
    sel.snapshotTimer = setTimeout(() => {
      sel.snapshotTimer = 0;
      updateScrolledSelection(t, sel);
    }, 28);
    return;
  }
  updateScrolledSelection(t, sel);
}
function updateScrolledSelection(t, sel) {
  const nextSnap = capturePaneSnapshot(t.xterm, sel.region);
  const prevSnap = sel.lastSnap;
  const justEnteredCopyModeAtZero = !prevSnap?.copyMode && nextSnap.copyMode?.pos === 0;
  const wasScrolling = sel.scrollInFlight;
  const expectedDir = (wasScrolling || performance.now() <= sel.trackWheelUntil) ? sel.expectedDir : 1;
  let delta = computePaneScrollDelta(prevSnap, nextSnap, expectedDir);
  if (nextSnap.copyMode) {
    const position = nextSnap.copyMode.total - nextSnap.copyMode.pos;
    sel.copyOrigin ??= position - sel.vOffset - (delta ?? 0);
    delta = position - sel.copyOrigin - sel.vOffset;
  } else if (prevSnap?.copyMode && wasScrolling && expectedDir < 0) {
    // The badge can disappear briefly between packets of an upward redraw.
    return;
  } else if (prevSnap?.copyMode && delta !== null) {
    sel.copyOrigin = null;
  }
  if (wasScrolling && !delta && !justEnteredCopyModeAtZero) return;
  clearTimeout(sel.scrollTimer);
  sel.scrollTimer = 0;
  sel.scrollInFlight = false;
  if (delta === null) {
    if (!sel.dragging) {
      clearTerminalSelection(t);
      return;
    }
    mergeVirtualSnapshot(sel, nextSnap);
  } else {
    sel.vOffset += delta;
    mergeVirtualSnapshot(sel, nextSnap);
  }
  if (sel.dragging && sel.lastPointer) {
    const pt = pointerSelectionPoint(t, sel, sel.lastPointer);
    if (pt) sel.focus = {row:pt.row, col:sel.mode === 'word' ? pt.cellCol : pt.col};
  }
  renderTerminalSelection(t);
  if (sel.finishScroll) {
    sel.finishScroll();
  } else if (sel.dragging && justEnteredCopyModeAtZero && sel.expectedDir < 0) {
    requestPaneScroll(t, -1, 1);
  } else if (sel.dragging && sel.queuedScrollTicks > 0) {
    const qd = sel.queuedScrollDir, qt = sel.queuedScrollTicks;
    sel.queuedScrollTicks = 0;
    requestPaneScroll(t, qd, qt);
  }
}
async function copySelection(t, automatic = false) {
  const text = selectedTerminalText(t);
  if (!text) {
    if (!automatic) terminalNotice('请先在终端里拖选文字');
    return;
  }
  let copied = false;
  if (navigator.clipboard?.writeText) {
    try { await navigator.clipboard.writeText(text); copied = true; } catch {}
  }
  if (t.id !== state.activeTerminal) return;
  if (!copied) copied = copyViaEvent(text, t.xterm.textarea);
  showCopyResult(copied);
  if (copied) {
    if (!automatic && selectedTerminalText(t) === text) clearTerminalSelection(t);
  } else if (automatic) {
    terminalNotice('浏览器限制了自动复制，请用系统复制快捷键');
  } else {
    showManualCopy(text);
  }
}
// Reuse xterm's wheel encoding for tmux and mouse-aware terminal applications.
// With mouse tracking off, only scroll local history. A wheel event in an
// alternate buffer could otherwise send arrow keys to the running program.
function scrollTouchTerminal(t, screen, point, steps) {
  if (t.xterm.modes.mouseTrackingMode === 'none') {
    if (t.xterm.buffer.active.type === 'normal') t.xterm.scrollLines(steps);
    else terminalNotice(t.session ? '请先在 tmux 中执行 tmux set -g mouse on' : '当前程序未启用滚轮');
    return;
  }
  for (let i = 0; i < Math.abs(steps); i++) {
    screen.dispatchEvent(new WheelEvent('wheel', {
      bubbles:true, cancelable:true, clientX:point.x, clientY:point.y,
      deltaY:Math.sign(steps), deltaMode:WheelEvent.DOM_DELTA_LINE,
    }));
  }
}

function pageTerminal(direction) {
  const t = state.terminals.get(state.activeTerminal);
  if (!t || t.ended) return;
  // A full-screen client such as Codex can consume wheel reports itself.
  // The footer buttons are explicit tmux history controls, so enter
  // copy-mode through the attached client's prefix and send one page key.
  if (t.session) {
    const prefix = t.pageCopyMode ? '' : '\x02[';
    t.pageCopyMode = true;
    send({type:'terminal_input', terminal_id:t.id,
      data:prefix + (direction < 0 ? '\x1b[5~' : '\x1b[6~')});
    clearTimeout(t.pageModeTimer);
    if (direction > 0) {
      t.pageModeTimer = setTimeout(() => {
        const snap = capturePaneSnapshot(t.xterm, null);
        if (t.pageCopyMode && snap.copyMode?.pos === 0) {
          t.pageCopyMode = false;
          send({type:'terminal_input', terminal_id:t.id, data:'q'});
        }
      }, 420);
    }
    return;
  }
  const screen = t.outputNode.querySelector('.xterm-screen');
  const rect = screen.getBoundingClientRect();
  const {cols, rows, buffer, modes} = t.xterm;
  const {cursorX, cursorY} = buffer.active;
  // A plain horizontal rule may be a split. Prefer a shorter page over skipping text.
  const pane = tmuxSelectionRegion(t, {column:cursorX, row:cursorY}, true);
  const height = pane ? pane.bottom - pane.top + 1 : rows;
  const point = {
    x:rect.left + (Math.min(cursorX, cols - 1) + 0.5) * rect.width / cols,
    y:rect.top + (cursorY + 0.5) * rect.height / rows,
  };
  // Leave some overlap between pages. Default tmux bindings move five lines per tick.
  const linesPerStep = modes.mouseTrackingMode === 'none' ? 1 : 5;
  const steps = Math.max(1, Math.floor((height - 2) / linesPerStep));
  scrollTouchTerminal(t, screen, point, direction * steps);
}
$('page-up').onclick = () => pageTerminal(-1);
$('page-down').onclick = () => pageTerminal(1);

function bindTerminalTouch(t) {
  const {outputNode, xterm} = t;
  const screen = outputNode.querySelector('.xterm-screen');
  let gesture;
  function center([a, b]) {
    return {
      x:(a.clientX + b.clientX) / 2,
      y:(a.clientY + b.clientY) / 2,
      distance:Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY),
    };
  }
  outputNode.addEventListener('touchstart', event => {
    gesture = null;
    if (event.touches.length !== 2 || t.ended || t.id !== state.activeTerminal || stopTmuxDrag) return;
    const touches = Array.from(event.touches);
    if (!touches.every(touch => outputNode.contains(touch.target))) return;
    const start = center(touches);
    const height = screen.getBoundingClientRect().height / xterm.rows;
    if (!height) return;
    const step = xterm.modes.mouseTrackingMode === 'none' ? 0.6 * height : Math.max(18, 1.2 * height);
    gesture = {start, lastY:start.y, step, scrolling:false, native:false, remainder:0};
    event.stopPropagation();
  }, {capture:true, passive:true});

  outputNode.addEventListener('touchmove', event => {
    if (!gesture || t.ended || t.id !== state.activeTerminal) return;
    // xterm's native touch handler follows just one finger, even during a pinch.
    event.stopPropagation();
    if (event.touches.length !== 2 || !event.cancelable || gesture.native) return;
    const point = center(event.touches);
    const {start, step} = gesture;
    const delta = gesture.lastY - point.y;
    if (!gesture.scrolling) {
      // Decide on the first move. After that Chrome may hand the gesture to the browser.
      const spread = Math.abs(point.distance - start.distance);
      if (Math.abs(delta) <= Math.max(spread, Math.abs(point.x - start.x))) {
        gesture.native = true;
        return;
      }
      gesture.scrolling = true;
      gesture.remainder = Math.sign(delta) * Math.max(0, step - 8);
    }
    event.preventDefault();
    gesture.lastY = point.y;
    if (delta * gesture.remainder < 0) gesture.remainder = 0;
    gesture.remainder += delta;
    const steps = Math.trunc(gesture.remainder / step);
    if (!steps) return;
    gesture.remainder -= steps * step;
    // Keep scrolling the starting pane even after crossing a split.
    scrollTouchTerminal(t, screen, start, steps);
  }, {capture:true, passive:false});

  const finish = event => {
    if (!event.touches.length || event.type === 'touchcancel') gesture = null;
  };
  outputNode.addEventListener('touchend', finish, true);
  outputNode.addEventListener('touchcancel', finish, true);
}

const terminalLinkModifierState = { ctrl: false, meta: false, alt: false, shift: false };
const terminalUrlPattern = /https?:\/\/[A-Za-z0-9\-._~:/?#[\]@!$&()*+,;=%]+/gi;
const terminalUrlCharPattern = /^[A-Za-z0-9\-._~:/?#[\]@!$&()*+,;=%]$/;
const terminalUrlTrailingTrim = new Set(['.', ',', ';', ':', '!', '?']);
let terminalLinkTooltip = null;

function isLinkModifierEvent(event) {
  if (!event || event.altKey || event.shiftKey) return false;
  return macKeyboard ? Boolean(event.metaKey || event.ctrlKey) : Boolean(event.ctrlKey && !event.metaKey);
}
function isLinkModifierHeld() {
  return !terminalLinkModifierState.alt && !terminalLinkModifierState.shift && (
    macKeyboard
      ? (terminalLinkModifierState.meta || terminalLinkModifierState.ctrl)
      : (terminalLinkModifierState.ctrl && !terminalLinkModifierState.meta)
  );
}
function syncLinkModifierFromEvent(event, keyPhase = '') {
  if (!event) return;
  terminalLinkModifierState.ctrl = Boolean(event.ctrlKey);
  terminalLinkModifierState.meta = Boolean(event.metaKey);
  terminalLinkModifierState.alt = Boolean(event.altKey);
  terminalLinkModifierState.shift = Boolean(event.shiftKey);
  if (keyPhase === 'down') {
    if (event.key === 'Control') terminalLinkModifierState.ctrl = true;
    else if (event.key === 'Meta') terminalLinkModifierState.meta = true;
    else if (event.key === 'Alt') terminalLinkModifierState.alt = true;
    else if (event.key === 'Shift') terminalLinkModifierState.shift = true;
  } else if (keyPhase === 'up') {
    if (event.key === 'Control') terminalLinkModifierState.ctrl = false;
    else if (event.key === 'Meta') terminalLinkModifierState.meta = false;
    else if (event.key === 'Alt') terminalLinkModifierState.alt = false;
    else if (event.key === 'Shift') terminalLinkModifierState.shift = false;
  }
}
function resetLinkModifierState() {
  terminalLinkModifierState.ctrl = false;
  terminalLinkModifierState.meta = false;
  terminalLinkModifierState.alt = false;
  terminalLinkModifierState.shift = false;
}
function normalizeTerminalLinkUrl(raw) {
  if (typeof raw !== 'string') return '';
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > 4096) return '';
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return '';
    if (!parsed.hostname || parsed.hostname === '.') return '';
    return parsed.href;
  } catch {
    return '';
  }
}
function trimTerminalUrlMatch(raw) {
  let end = raw.length;
  while (end > 0) {
    const ch = raw[end - 1];
    if (terminalUrlTrailingTrim.has(ch)) {
      end--;
      continue;
    }
    if (ch === ')' || ch === ']') {
      const open = ch === ')' ? '(' : '[';
      let opens = 0, closes = 0;
      for (let i = 0; i < end; i++) {
        if (raw[i] === open) opens++;
        else if (raw[i] === ch) closes++;
      }
      if (closes > opens) {
        end--;
        continue;
      }
    }
    break;
  }
  return raw.slice(0, end);
}
function openTerminalLink(rawUrl) {
  const url = normalizeTerminalLinkUrl(rawUrl);
  if (!url) return false;
  window.open(url, '_blank', 'noopener,noreferrer');
  return true;
}
function oscLinkAt(t, origin, minCol, maxCol, minBufY, maxBufY) {
  const xterm = t.xterm;
  const buffer = xterm.buffer.active;
  const service = xterm._core?._oscLinkService;
  if (!service?.getLinkData) return null;
  const originBufY = buffer.viewportY + origin.row;
  const originLine = buffer.getLine(originBufY);
  if (!originLine) return null;
  const cell = buffer.getNullCell();
  let col = origin.column;
  if (!originLine.getCell(col, cell)) return null;
  if (cell.getWidth() === 0 && col > minCol) {
    col--;
    if (!originLine.getCell(col, cell)) return null;
  }
  const urlId = cell.extended?.urlId || 0;
  if (!urlId) return null;
  const url = normalizeTerminalLinkUrl(service.getLinkData(urlId)?.uri);
  if (!url) return null;

  const matchesUrlId = (line, c) => {
    if (!line || !line.getCell(c, cell)) return false;
    if (cell.getWidth() === 0) return c > minCol && line.getCell(c - 1, cell) && (cell.extended?.urlId || 0) === urlId;
    return (cell.extended?.urlId || 0) === urlId;
  };
  const scanRowRange = (bufY, seedCol) => {
    const line = buffer.getLine(bufY);
    if (!line || !matchesUrlId(line, seedCol)) return null;
    let start = seedCol;
    while (start > minCol && matchesUrlId(line, start - 1)) start--;
    let end = seedCol + 1;
    while (end <= maxCol && matchesUrlId(line, end)) end++;
    return { bufY, startCol: start, endCol: end };
  };
  const originSpan = scanRowRange(originBufY, col);
  if (!originSpan) return null;
  const spans = [originSpan];
  for (let y = originBufY - 1; y >= minBufY && originBufY - y <= 8; y--) {
    if (spans[0].startCol !== minCol) break;
    const span = scanRowRange(y, maxCol);
    if (!span || span.endCol !== maxCol + 1) break;
    spans.unshift(span);
  }
  for (let y = originBufY + 1; y <= maxBufY && y - originBufY <= 8; y++) {
    if (spans[spans.length - 1].endCol !== maxCol + 1) break;
    const span = scanRowRange(y, minCol);
    if (!span || span.startCol !== minCol) break;
    spans.push(span);
  }
  const viewportY = buffer.viewportY;
  const segments = spans
    .filter((s) => s.bufY >= viewportY && s.bufY < viewportY + xterm.rows)
    .map((s) => ({ row: s.bufY - viewportY, startCol: s.startCol, endCol: s.endCol }));
  return segments.length ? { url, segments, osc: true } : null;
}
function terminalLinkAt(t, origin) {
  if (!t?.xterm || !origin) return null;
  const xterm = t.xterm;
  const buffer = xterm.buffer.active;
  const alt = buffer.type === 'alternate';
  const region = alt ? tmuxSelectionRegion(t, origin) : null;
  const minCol = region ? region.left : 0;
  const maxCol = region ? region.right : xterm.cols - 1;
  if (origin.column < minCol || origin.column > maxCol) return null;
  const minBufY = region ? buffer.viewportY + region.top : 0;
  const maxBufY = region ? buffer.viewportY + region.bottom : Math.max(0, buffer.length - 1);
  const originBufY = buffer.viewportY + origin.row;
  if (originBufY < minBufY || originBufY > maxBufY) return null;

  const oscLink = oscLinkAt(t, origin, minCol, maxCol, minBufY, maxBufY);
  if (oscLink) return oscLink;

  const cell = buffer.getNullCell();
  const isUrlCellAt = (bufY, c) => {
    const line = buffer.getLine(bufY);
    if (!line || !line.getCell(c, cell) || cell.getWidth() !== 1) return false;
    const ch = cell.getChars();
    return ch.length === 1 && terminalUrlCharPattern.test(ch);
  };
  const fullWidth = minCol === 0 && maxCol === xterm.cols - 1;
  let startBufY = originBufY;
  while (startBufY > minBufY && originBufY - startBufY < 8) {
    const curLine = buffer.getLine(startBufY);
    if (!curLine) break;
    const wrapped = fullWidth && curLine.isWrapped;
    const continued = (alt || Boolean(region)) && isUrlCellAt(startBufY, minCol) && isUrlCellAt(startBufY - 1, maxCol);
    if (!wrapped && !continued) break;
    startBufY--;
  }
  let endBufY = originBufY;
  while (endBufY < maxBufY && endBufY - originBufY < 8) {
    const nextLine = buffer.getLine(endBufY + 1);
    if (!nextLine) break;
    const wrapped = fullWidth && nextLine.isWrapped;
    const continued = (alt || Boolean(region)) && isUrlCellAt(endBufY, maxCol) && isUrlCellAt(endBufY + 1, minCol);
    if (!wrapped && !continued) break;
    endBufY++;
  }

  let text = '';
  const posMap = [];
  for (let y = startBufY; y <= endBufY; y++) {
    const line = buffer.getLine(y);
    if (!line) break;
    for (let c = minCol; c <= maxCol; ) {
      if (!line.getCell(c, cell)) {
        text += ' ';
        posMap.push({ bufY: y, col: c, width: 1 });
        c++;
        continue;
      }
      const width = cell.getWidth();
      if (width === 0) {
        c++;
        continue;
      }
      const ch = cell.getChars() || ' ';
      for (let k = 0; k < ch.length; k++) posMap.push({ bufY: y, col: c, width });
      text += ch;
      c += width;
    }
  }

  terminalUrlPattern.lastIndex = 0;
  let match;
  while ((match = terminalUrlPattern.exec(text)) !== null) {
    const candidate = trimTerminalUrlMatch(match[0]);
    if (!candidate) continue;
    const matchStart = match.index;
    const matchEnd = matchStart + candidate.length;
    let hit = false;
    for (let i = matchStart; i < matchEnd; i++) {
      const p = posMap[i];
      if (p.bufY === originBufY && origin.column >= p.col && origin.column < p.col + p.width) {
        hit = true;
        break;
      }
    }
    if (!hit) continue;
    const url = normalizeTerminalLinkUrl(candidate);
    if (!url) continue;
    const byRow = new Map();
    const viewportY = buffer.viewportY;
    for (let i = matchStart; i < matchEnd; i++) {
      const p = posMap[i];
      const vr = p.bufY - viewportY;
      if (vr < 0 || vr >= xterm.rows) continue;
      const seg = byRow.get(vr);
      if (!seg) byRow.set(vr, { row: vr, startCol: p.col, endCol: p.col + p.width });
      else {
        seg.startCol = Math.min(seg.startCol, p.col);
        seg.endCol = Math.max(seg.endCol, p.col + p.width);
      }
    }
    const segments = [...byRow.values()].sort((a, b) => a.row - b.row);
    if (segments.length) return { url, segments, osc: false };
  }
  return null;
}
function ensureTerminalLinkTooltip() {
  if (terminalLinkTooltip && terminalLinkTooltip.isConnected) return terminalLinkTooltip;
  const panel = terminalStack.parentElement;
  if (!panel) return null;
  terminalLinkTooltip = element('div', 'cwb-link-tip hidden');
  terminalLinkTooltip.setAttribute('aria-hidden', 'true');
  panel.append(terminalLinkTooltip);
  return terminalLinkTooltip;
}
function clearTerminalLinkHover(t = null) {
  const targets = t ? [t] : [...state.terminals.values()];
  for (const term of targets) {
    if (!term) continue;
    term.hoveredLink = null;
    term.hoveredLinkCell = null;
    if (term.linkLayer) term.linkLayer.replaceChildren();
    const screen = term.screenEl?.isConnected ? term.screenEl : term.outputNode?.querySelector('.xterm-screen');
    screen?.classList.remove('cwb-link-ready');
  }
  if (!t || t.id === state.activeTerminal) {
    terminalLinkTooltip?.classList.add('hidden');
  }
}
function renderTerminalLinkHover(t, link, pointer) {
  const screen = t.screenEl?.isConnected ? t.screenEl : (t.screenEl = t.outputNode.querySelector('.xterm-screen'));
  if (!screen || !t.linkLayer || !link?.segments?.length) {
    clearTerminalLinkHover(t);
    return;
  }
  const rect = screen.getBoundingClientRect();
  if (!rect.width || !rect.height || !t.xterm.cols || !t.xterm.rows) {
    clearTerminalLinkHover(t);
    return;
  }
  const cellW = rect.width / t.xterm.cols;
  const cellH = rect.height / t.xterm.rows;
  const frag = document.createDocumentFragment();
  for (const seg of link.segments) {
    const bar = document.createElement('div');
    bar.style.left = (seg.startCol * cellW) + 'px';
    bar.style.top = ((seg.row + 1) * cellH - 2) + 'px';
    bar.style.width = Math.max(2, (seg.endCol - seg.startCol) * cellW) + 'px';
    frag.append(bar);
  }
  t.linkLayer.replaceChildren(frag);
  screen.classList.add('cwb-link-ready');

  const tip = ensureTerminalLinkTooltip();
  if (!tip) return;
  const hint = macKeyboard ? '⌘ / Ctrl + 点击打开' : 'Ctrl + 点击打开';
  tip.replaceChildren(element('strong', '', hint), element('span', '', link.url));
  tip.classList.remove('hidden');

  const panelRect = tip.parentElement.getBoundingClientRect();
  const anchorSeg = link.segments[0];
  const lastSeg = link.segments[link.segments.length - 1];
  const anchorX = pointer ? pointer.clientX : (rect.left + anchorSeg.startCol * cellW);
  const topEdge = rect.top + anchorSeg.row * cellH;
  const bottomEdge = rect.top + (lastSeg.row + 1) * cellH;
  const tipRect = tip.getBoundingClientRect();
  const pad = 8;
  const left = Math.max(pad, Math.min(panelRect.width - tipRect.width - pad, anchorX - panelRect.left));
  const preferTop = topEdge - panelRect.top - tipRect.height - 6;
  const fallbackBottom = bottomEdge - panelRect.top + 6;
  const top = preferTop >= 44
    ? preferTop
    : Math.min(panelRect.height - tipRect.height - 30, fallbackBottom);
  tip.style.left = Math.round(left) + 'px';
  tip.style.top = Math.round(Math.max(4, top)) + 'px';
}
function refreshTerminalLinkHover(t = state.terminals.get(state.activeTerminal), force = false) {
  if (!t || t.id !== state.activeTerminal || !t.outputNode?.isConnected || t.sel?.dragging || !t.lastHoverPointer || !isLinkModifierHeld()) {
    if (t) clearTerminalLinkHover(t);
    else clearTerminalLinkHover();
    return;
  }
  const screen = t.screenEl?.isConnected ? t.screenEl : (t.screenEl = t.outputNode.querySelector('.xterm-screen'));
  if (!screen) return clearTerminalLinkHover(t);
  const rect = screen.getBoundingClientRect();
  const { clientX, clientY } = t.lastHoverPointer;
  if (clientX < rect.left || clientX > rect.right || clientY < rect.top || clientY > rect.bottom) {
    return clearTerminalLinkHover(t);
  }
  const origin = cellFromPointer(t, t.lastHoverPointer);
  if (!origin) return clearTerminalLinkHover(t);
  if (!force && t.hoveredLinkCell && t.hoveredLinkCell.column === origin.column && t.hoveredLinkCell.row === origin.row) {
    return;
  }
  t.hoveredLinkCell = origin;
  const link = terminalLinkAt(t, origin);
  if (!link) return clearTerminalLinkHover(t);
  t.hoveredLink = link;
  renderTerminalLinkHover(t, link, t.lastHoverPointer);
}
window.addEventListener('keydown', (event) => {
  syncLinkModifierFromEvent(event, 'down');
  refreshTerminalLinkHover(state.terminals.get(state.activeTerminal), true);
}, true);
window.addEventListener('keyup', (event) => {
  syncLinkModifierFromEvent(event, 'up');
  refreshTerminalLinkHover(state.terminals.get(state.activeTerminal), true);
}, true);
window.addEventListener('blur', () => {
  resetLinkModifierState();
  clearTerminalLinkHover();
});
document.addEventListener('visibilitychange', () => {
  if (document.hidden) {
    resetLinkModifierState();
    clearTerminalLinkHover();
  }
});

function bindTerminalClipboard(t) {
  const {xterm, outputNode} = t;
  const screenEl = outputNode.querySelector('.xterm-screen');
  if (screenEl) {
    t.selectionLayer = element('div', 'cwb-selection');
    t.selectionLayer.setAttribute('aria-hidden', 'true');
    t.linkLayer = element('div', 'cwb-link-layer');
    t.linkLayer.setAttribute('aria-hidden', 'true');
    screenEl.append(t.selectionLayer, t.linkLayer);
  }
  t.sel = {
    active: false, dragging: false, mode: 'char', alt: false, region: null,
    cols: xterm.cols, rows: xterm.rows, anchor: null, focus: null,
    vOffset: 0, vRows: new Map(), lastSnap: null,
    deferredChunks: [], deferredBytes: 0,
    scrollInFlight: false, scrollTimer: 0, snapshotTimer: 0, finishScroll: null,
    copyOrigin: null, allowWritesUntil: 0, trackWheelUntil: 0,
    expectedDir: 0, queuedScrollDir: 0, queuedScrollTicks: 0,
    autoDir: 0, autoOver: 0, autoTimer: 0, lastPointer: null, movedRow: false,
  };
  xterm.onScroll(() => {
    if (t.sel?.active && !t.sel.alt) renderTerminalSelection(t);
    if (t.hoveredLink) refreshTerminalLinkHover(t, true);
  });
  xterm._core?._bufferService?.buffers?.normal?.lines?.onTrim?.((amount) => {
    const sel = t.sel;
    if (!sel?.active || sel.alt || !amount) return;
    if (sel.anchor) sel.anchor.row -= amount;
    if (sel.focus) sel.focus.row -= amount;
    if (sel.anchor && sel.focus && Math.max(sel.anchor.row, sel.focus.row) < 0) clearTerminalSelection(t);
    else {
      if (sel.anchor && sel.anchor.row < 0) sel.anchor = {row:0, col:0};
      if (sel.focus && sel.focus.row < 0) sel.focus = {row:0, col:0};
      renderTerminalSelection(t);
    }
  });
  outputNode.addEventListener('copy', event => {
    if (!hasTerminalSelection(t) || !event.clipboardData) return;
    const text = selectedTerminalText(t);
    if (!text) return;
    event.preventDefault();
    event.stopPropagation();
    event.clipboardData.setData('text/plain', text);
    showCopyResult(true);
  }, true);
  outputNode.addEventListener('paste', () => {
    if (t.sel?.active && !t.sel.dragging) clearTerminalSelection(t);
  }, true);
  outputNode.addEventListener('keydown', (event) => {
    if (event.isComposing) return;
    const sel = t.sel;
    if (sel?.dragging && !event.ctrlKey && !event.metaKey && !event.altKey) {
      if (['PageUp', 'PageDown', 'ArrowUp', 'ArrowDown'].includes(event.key)) {
        event.preventDefault();
        event.stopPropagation();
        sel.movedRow = true;
        const dir = (event.key === 'PageUp' || event.key === 'ArrowUp') ? -1 : 1;
        if (sel.alt) {
          const H = sel.region ? (sel.region.bottom - sel.region.top + 1) : xterm.rows;
          const ticks = event.key.startsWith('Page') ? Math.max(1, Math.floor((H - 2) / 5)) : 1;
          requestPaneScroll(t, dir, ticks);
        } else {
          const lines = event.key.startsWith('Page') ? Math.max(1, xterm.rows - 2) : 2;
          requestPaneScroll(t, dir, lines);
        }
        return;
      }
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        clearTerminalSelection(t);
        return;
      }
    }
    if (!event.altKey && (event.metaKey || event.ctrlKey)) {
      if (event.key.toLowerCase() === 'v' && (event.metaKey || !macKeyboard)) {
        // Leave the browser's paste action intact. xterm handles the paste event,
        // including bracketed paste, without sending an extra Ctrl+V to the PTY.
        event.stopPropagation();
        return;
      }
      if (event.key.toLowerCase() === 'c' && hasTerminalSelection(t)) {
        event.stopPropagation();
        event.preventDefault();
        copySelection(t);
        return;
      }
    }
    if (sel?.active && !sel.dragging && !['Shift', 'Control', 'Alt', 'Meta', 'CapsLock'].includes(event.key)) {
      clearTerminalSelection(t);
    }
  }, true);
  outputNode.addEventListener('wheel', (event) => {
    const sel = t.sel;
    if (!sel?.active || sel.dragging || !event.deltaY) return;
    sel.expectedDir = event.deltaY < 0 ? -1 : 1;
    sel.trackWheelUntil = performance.now() + 450;
  }, {capture:true, passive:true});

  outputNode.addEventListener('mousemove', (event) => {
    const screen = event.target.closest('.xterm-screen');
    if (!screen) {
      t.lastHoverPointer = null;
      if (t.hoveredLink) clearTerminalLinkHover(t);
      return;
    }
    t.lastHoverPointer = { clientX: event.clientX, clientY: event.clientY };
    syncLinkModifierFromEvent(event);
    if (isLinkModifierHeld()) refreshTerminalLinkHover(t, false);
    else if (t.hoveredLink) clearTerminalLinkHover(t);
  });
  outputNode.addEventListener('mouseleave', () => {
    t.lastHoverPointer = null;
    if (t.hoveredLink) clearTerminalLinkHover(t);
  });

  outputNode.addEventListener('mousedown', (event) => {
    if (!event.isTrusted || event.button !== 0) return;
    const screen = event.target.closest('.xterm-screen');
    if (!screen) return;
    t.sel?.finishScroll?.();
    const tracking = xterm.modes.mouseTrackingMode !== 'none';
    const passDrag = tracking && (macKeyboard ? event.metaKey : event.ctrlKey);
    const gesture = new AbortController();
    const opts = {capture:true, signal:gesture.signal};
    function replay(type, e, buttons = e.buttons) {
      if (t.id !== state.activeTerminal || !screen.isConnected) return;
      screen.dispatchEvent(new MouseEvent(type, {
        bubbles:true, cancelable:true, view:window, button:0, buttons,
        detail:e.detail || 1, clientX:e.clientX, clientY:e.clientY,
      }));
    }
    const linkMod = isLinkModifierEvent(event);
    const linkOrigin = (linkMod && event.detail === 1) ? cellFromPointer(t, event) : null;
    const hitLink = linkOrigin ? terminalLinkAt(t, linkOrigin) : null;
    if (hitLink) {
      event.preventDefault();
      event.stopPropagation();
      xterm.focus();
      const startX = event.clientX, startY = event.clientY;
      const dragThreshold = passDrag ? 4 : 6;
      let forwarded = false;
      const cleanup = () => gesture.abort();
      const forwardToPassDrag = (moveEvent) => {
        if (forwarded) return;
        forwarded = true;
        clearTerminalLinkHover(t);
        clearTerminalSelection(t);
        replay('mousedown', event, 1);
        replay('mousemove', moveEvent, moveEvent.buttons);
      };
      window.addEventListener('mousemove', (move) => {
        if (!move.isTrusted) return;
        if (forwarded) {
          move.preventDefault();
          move.stopPropagation();
          replay('mousemove', move, move.buttons);
          return;
        }
        if ((move.buttons & 1) === 0) {
          cleanup();
          return;
        }
        if (Math.hypot(move.clientX - startX, move.clientY - startY) < dragThreshold) return;
        if (passDrag) forwardToPassDrag(move);
        else cleanup();
      }, opts);
      window.addEventListener('mouseup', (up) => {
        if (!up.isTrusted || up.button !== 0) return;
        up.preventDefault();
        up.stopPropagation();
        cleanup();
        if (forwarded) {
          replay('mouseup', up, 0);
          return;
        }
        const dist = Math.hypot(up.clientX - startX, up.clientY - startY);
        const upOrigin = cellFromPointer(t, up);
        const upLink = upOrigin ? terminalLinkAt(t, upOrigin) : null;
        if (dist < dragThreshold || upLink?.url === hitLink.url) {
          openTerminalLink(hitLink.url);
        }
      }, opts);
      if (macKeyboard && event.ctrlKey) {
        window.addEventListener('contextmenu', (cm) => {
          cm.preventDefault();
          cm.stopPropagation();
        }, opts);
      } else {
        window.addEventListener('contextmenu', cleanup, opts);
      }
      window.addEventListener('blur', cleanup, opts);
      window.addEventListener('pointercancel', cleanup, opts);
      return;
    }
    if (passDrag) {
      // Consume the modifier locally. tmux binds resize to an unmodified drag.
      clearTerminalSelection(t);
      window.addEventListener('blur', () => gesture.abort(), opts);
      const forward = e => {
        if (!e.isTrusted) return;
        if (e.type === 'mouseup') gesture.abort();
        e.preventDefault();
        e.stopPropagation();
        replay(e.type, e);
      };
      forward(event);
      window.addEventListener('mousemove', forward, opts);
      window.addEventListener('mouseup', forward, opts);
      return;
    }

    event.preventDefault();
    event.stopPropagation();
    xterm.focus();

    const origin = cellFromPointer(t, event);
    if (!origin) return;
    const alt = xterm.buffer.active.type === 'alternate';
    const region = alt ? tmuxSelectionRegion(t, origin) : null;
    const sel = t.sel;
    const extendExisting = event.shiftKey && event.detail === 1 && sel.active &&
      sel.alt === alt && sel.cols === xterm.cols && sel.rows === xterm.rows &&
      sameSelectionRegion(sel.region, region) && Boolean(sel.anchor);
    const immediate = extendExisting || event.detail > 1 || (macKeyboard && event.altKey);
    let started = false;
    let wheelRemainder = 0;

    function beginSelection(currentEvent) {
      if (started) return;
      started = true;
      clearTerminalLinkHover(t);
      stopSelectionAutoScroll(sel);
      sel.lastPointer = {clientX:currentEvent.clientX, clientY:currentEvent.clientY};
      if (extendExisting) {
        const prev = resolveSelectionRange(t, sel);
        const pt = pointerSelectionPoint(t, sel, currentEvent);
        if (prev && pt) {
          const afterStart = pt.row > prev.start.row || (pt.row === prev.start.row && pt.col >= prev.start.col);
          sel.anchor = afterStart ? {...prev.start} : {...prev.end};
        }
        sel.dragging = true;
        sel.mode = 'char';
        sel.movedRow = true;
        if (pt) sel.focus = {row:pt.row, col:pt.col};
        renderTerminalSelection(t);
        updateSelectionAutoScroll(t, currentEvent);
        return;
      }
      clearTerminalSelection(t);
      sel.active = true;
      sel.dragging = true;
      sel.alt = alt;
      sel.region = region;
      sel.cols = xterm.cols;
      sel.rows = xterm.rows;
      sel.mode = event.detail >= 3 ? 'line' : event.detail === 2 ? 'word' : 'char';
      sel.warnedAboutMouse = false;
      sel.vOffset = 0;
      sel.vRows.clear();
      sel.lastSnap = null;
      sel.movedRow = false;
      if (alt) mergeVirtualSnapshot(sel, capturePaneSnapshot(xterm, region));
      const startPt = pointerSelectionPoint(t, sel, event);
      if (!startPt) return;
      const originScreenRow = startPt.screenRow;
      if (sel.mode === 'word') {
        sel.anchor = {row:startPt.row, col:startPt.cellCol, word:wordBoundsAt(t, sel, startPt.row, startPt.cellCol)};
        sel.focus = {row:startPt.row, col:startPt.cellCol};
      } else {
        sel.anchor = {row:startPt.row, col:startPt.col};
        sel.focus = {row:startPt.row, col:startPt.col};
      }
      if (currentEvent !== event) {
        const curPt = pointerSelectionPoint(t, sel, currentEvent);
        if (curPt) {
          if (curPt.screenRow !== originScreenRow || currentEvent.clientY < curPt.paneTop || currentEvent.clientY > curPt.paneBottom) {
            sel.movedRow = true;
          }
          sel.focus = {row:curPt.row, col:sel.mode === 'word' ? curPt.cellCol : curPt.col};
        }
      }
      sel.originScreenRow = originScreenRow;
      renderTerminalSelection(t);
      updateSelectionAutoScroll(t, currentEvent);
    }

    function finishGesture(upEvent, copyOnRelease) {
      gesture.abort();
      stopSelectionAutoScroll(sel);
      if (!started) {
        clearTerminalSelection(t);
        if (tracking && upEvent) {
          replay('mousedown', event, 1);
          replay('mouseup', upEvent, 0);
        }
        return;
      }
      if (upEvent) {
        sel.lastPointer = {clientX:upEvent.clientX, clientY:upEvent.clientY};
        const pt = pointerSelectionPoint(t, sel, upEvent);
        if (pt) sel.focus = {row:pt.row, col:sel.mode === 'word' ? pt.cellCol : pt.col};
      }
      function complete() {
        sel.finishScroll = null;
        sel.dragging = false;
        if (!hasTerminalSelection(t)) {
          clearTerminalSelection(t);
          return;
        }
        renderTerminalSelection(t);
        if (copyOnRelease && t.id === state.activeTerminal) void copySelection(t, true);
        flushDeferredTerminalWrites(t);
      }
      sel.queuedScrollTicks = 0;
      if (copyOnRelease && sel.scrollInFlight) sel.finishScroll = complete;
      else complete();
    }

    if (immediate) beginSelection(event);

    window.addEventListener('mousemove', (move) => {
      if ((move.buttons & 1) === 0) {
        finishGesture(null, started);
        return;
      }
      if (!started) {
        if (Math.hypot(move.clientX - event.clientX, move.clientY - event.clientY) < 3) return;
        beginSelection(move);
        return;
      }
      sel.lastPointer = {clientX:move.clientX, clientY:move.clientY};
      const pt = pointerSelectionPoint(t, sel, move);
      if (pt) {
        if (pt.screenRow !== sel.originScreenRow || move.clientY < pt.paneTop || move.clientY > pt.paneBottom) {
          sel.movedRow = true;
        }
        sel.focus = {row:pt.row, col:sel.mode === 'word' ? pt.cellCol : pt.col};
        renderTerminalSelection(t);
      }
      updateSelectionAutoScroll(t, move);
    }, opts);

    window.addEventListener('wheel', (wheel) => {
      if (!wheel.deltaY) return;
      if (!started) beginSelection(wheel);
      wheel.preventDefault();
      wheel.stopPropagation();
      sel.movedRow = true;
      sel.lastPointer = {clientX:wheel.clientX, clientY:wheel.clientY};
      const px = wheel.deltaMode === 1 ? wheel.deltaY * 24 : wheel.deltaMode === 2 ? wheel.deltaY * 320 : wheel.deltaY;
      if ((px < 0 && wheelRemainder > 0) || (px > 0 && wheelRemainder < 0)) wheelRemainder = 0;
      wheelRemainder += px;
      const stepPx = sel.alt ? 45 : 18;
      const steps = Math.trunc(Math.abs(wheelRemainder) / stepPx);
      if (steps > 0) {
        const dir = wheelRemainder < 0 ? -1 : 1;
        wheelRemainder -= dir * steps * stepPx;
        requestPaneScroll(t, dir, steps);
      }
    }, {capture:true, passive:false, signal:gesture.signal});

    window.addEventListener('mouseup', (up) => {
      if (up.button !== 0) return;
      up.preventDefault();
      up.stopPropagation();
      finishGesture(up, up.isTrusted);
    }, opts);

    window.addEventListener('blur', () => finishGesture(null, false), opts);
  }, true);
}

function openTerminal(mode, session = '') {
  if (!available(current())) return;
  const deviceID = state.selectedDevice;
  if (mode === 'attach') {
    const existing = [...state.terminals.values()].find((t) => t.deviceID === deviceID && t.session === session && !t.ended);
    if (existing) return showTerminal(existing);
  }
  if (session) {
    for (const old of state.terminals.values()) {
      if (old.ended && old.deviceID===deviceID && old.session===session) closeTerminal(old,false);
    }
  }
  const id = newID();
  const view = element('div', 'terminal-view');
  const output = element('div', 'terminal-output');
  view.append(output);
  const xterm = new Terminal({
    cursorBlink: true, scrollback: 5000, macOptionClickForcesSelection: true,
    fontFamily: 'Cascadia Code, SFMono-Regular, Consolas, monospace',
    fontSize: terminalFontSize, lineHeight: 1.12,
    theme: { background: '#0b1018', foreground: '#d4dfef', cursor: '#61e4bd', selectionBackground: '#284863' },
    linkHandler: {
      activate(event, text) {
        if (isLinkModifierEvent(event)) openTerminalLink(text);
      },
    },
  });
  const fit = new FitAddon.FitAddon();
  xterm.loadAddon(fit);
  const t = { id, mode, session, deviceID, view, outputNode: output, xterm, fit, ended: false };
  state.terminals.set(id, t);
  showTerminal(t);
  xterm.open(output);
  bindTerminalTouch(t);
  bindTerminalClipboard(t);
  t.openTimer = setTimeout(() => {
    if (!t.ended && state.activeTerminal === t.id) terminalNotice('正在连接 ' + deviceID + '…');
  }, 900);
  t.timeout = setTimeout(() => {
    if (!t.ended) {
      send({type:'terminal_close',terminal_id:t.id});
      finishTerminal(t,'设备未返回终端数据，请重新点击工作区接入');
    }
  }, 18000);
  fit.fit();
  scheduleTmuxResizeUpdate(t);
  send({ type: 'terminal_open', device_id: deviceID, terminal_id: id, mode, session, rows: xterm.rows, cols: xterm.cols });
  xterm.onData((data) => {
    if (t.pageCopyMode && (data === 'q' || data === '\x1b')) t.pageCopyMode = false;
    if (!t.ended) send({ type: 'terminal_input', terminal_id: id, data });
  });
  xterm.onResize(({ cols, rows }) => {
    if (!t.ended) send({ type: 'terminal_resize', terminal_id: id, rows, cols });
    if (t.sel?.active && t.sel.alt && (t.sel.cols !== cols || t.sel.rows !== rows)) {
      clearTerminalSelection(t);
    } else {
      renderTerminalSelection(t);
    }
    scheduleTmuxResizeUpdate(t);
  });
  xterm.focus();
}

new ResizeObserver(() => {
  const terminal = state.terminals.get(state.activeTerminal);
  if (terminal && terminal.outputNode.clientWidth) {
    terminal.fit.fit();
    renderTerminalSelection(terminal);
    refreshTerminalLinkHover(terminal, true);
    scheduleTmuxResizeUpdate(terminal);
  }
}).observe(terminalStack);

function finishTerminal(t, reason) {
  if (!t || t.ended) return;
  if (t.id === state.activeTerminal) stopTmuxDrag?.();
  clearTerminalSelection(t);
  clearTimeout(t.openTimer);
  clearTimeout(t.timeout);
  t.ended = true;
  t.xterm.options.disableStdin = true;
  t.xterm.write('\r\n[' + reason.replace(/[\x00-\x1f\x7f]/g, ' ') + ']\r\n');
  renderTabs();
  scheduleTmuxResizeUpdate(t);
  if (t.deviceID === state.selectedDevice && t.session) refreshSessions();
}

function closeTerminal(t, sync = true) {
  if (t.id === state.activeTerminal) stopTmuxDrag?.();
  if (sync && t.session) changeTab('tab_remove', t);
  if (t.saved) return;
  clearTerminalLinkHover(t);
  clearTerminalSelection(t);
  clearTimeout(t.openTimer);
  clearTimeout(t.timeout);
  if (!t.ended) send({ type: 'terminal_close', terminal_id: t.id });
  state.terminals.delete(t.id);
  t.xterm.dispose();
  if (state.activeTerminal === t.id) {
    showTerminal([...state.terminals.values()].reverse().find((other) => other.deviceID === state.selectedDevice));
  } else renderTabs();
  if (t.session && t.deviceID === state.selectedDevice) refreshSessions();
}

let tabVersion = -1;
let sharedTabs = [];
let sharedTabOrdering = false;
let tabOrder = [];
try {
  const saved = JSON.parse(preference('terminal-tab-order'));
  if (Array.isArray(saved)) tabOrder = saved.filter(key => typeof key === 'string');
} catch {}
let tabsNeedRender = false;
let lastActiveTab;
let resumeTab;
try { resumeTab = JSON.parse(sessionStorage.getItem('cwb-active-tab')); } catch {}
const sameTab = (a,b) => a.deviceID === b.deviceID && a.session === b.session;
const tabKey = t => JSON.stringify(t.session ? [t.deviceID,t.session] : [t.id]);
sortable($('terminal-tabs'), '.tab-group', null, (items, moved) => {
  tabOrder = items.map(item => tabKey(item.terminal));
  preference('terminal-tab-order', JSON.stringify(items.filter(item => item.terminal.session).map(item => tabKey(item.terminal))));
  const tab = moved.terminal;
  const index = sharedTabs.findIndex(item => sameTab(tab,item));
  if (!sharedTabOrdering || index < 0) return;
  const before = items.slice(items.indexOf(moved) + 1).map(item => item.terminal)
    .find(t => sharedTabs.some(item => sameTab(t,item)));
  if (before ? sameTab(before,sharedTabs[index+1] || {}) : index === sharedTabs.length-1) return;
  send({type:'tab_move',device_id:tab.deviceID,session:tab.session,
    tab_before:before && {device_id:before.deviceID,session:before.session}});
}, () => {
  if (tabsNeedRender) renderTabs();
});
function changeTab(type,t) {
  if (t.session) send({type,device_id:t.deviceID,session:t.session});
}
function activateTab(t) {
  if (!t.saved && !t.ended) return showTerminal(t);
  if (!t.session) return showTerminal(t);
  if (!available(state.devices.get(t.deviceID))) return terminalNotice('设备离线，标签已保留');
  selectDevice(t.deviceID);
  openTerminal('attach',t.session);
}
function syncTabs(data) {
  if (!data || data.version < tabVersion) return;
  const old = sharedTabs;
  tabVersion = data.version;
  sharedTabs = (data.items || []).map(item => ({saved:true,deviceID:item.device_id,session:item.session}));
  for (const t of state.terminals.values()) {
    if (t.session && old.some(tab=>sameTab(tab,t)) && !sharedTabs.some(tab=>sameTab(tab,t))) closeTerminal(t,false);
  }
  renderTabs();
}
function tryResume() {
  if (!resumeTab || !available(state.devices.get(resumeTab.deviceID)) || state.activeTerminal) return;
  const tab = sharedTabs.find(tab => sameTab(tab,resumeTab));
  if (!tab || !sessionsOf(state.devices.get(tab.deviceID)).some(s=>s.name===tab.session)) return;
  resumeTab = null;
  if (preference('view') !== 'monitor') activateTab(tab);
}

const endDialog = $('end-dialog');
let endTarget, endRequest, endTimer;
function confirmEnd(device, session) {
  if (!session.identity || isService(session)) return;
  endTarget = {deviceID:device.device_id, session:session.name, identity:session.identity};
  $('end-name').textContent = endTarget.deviceID + ' / ' + session.name;
  $('end-count').textContent = session.windows + ' 个窗口 · ' + session.attached + ' 个客户端已连接';
  $('end-error').textContent = '';
  $('confirm-end').disabled = false;
  endDialog.showModal();
  $('cancel-end').focus();
}
function endReply(error) {
  clearTimeout(endTimer);
  endRequest = null;
  $('cancel-end').disabled = false;
  if (error) {
    $('end-error').textContent = error;
    refreshSessions();
    return;
  }
  endDialog.close();
  changeTab('tab_remove', endTarget);
  terminalNotice('工作区已结束');
}
endDialog.oncancel = event => { if (endRequest) event.preventDefault(); };
$('cancel-end').onclick = () => endDialog.close();
$('confirm-end').onclick = () => {
  if (endRequest || !endTarget) return;
  $('confirm-end').disabled = true;
  const t = endTarget;
  if (!available(current()) || state.selectedDevice !== t.deviceID ||
      !userSessions(current()).some(s => s.name===t.session && s.identity===t.identity)) {
    return endReply('工作区状态已变化，请重新选择');
  }
  endRequest = newID();
  $('cancel-end').disabled = true;
  endTimer = setTimeout(() => endReply('未收到确认，请刷新后核对工作区'), 10000);
  send({type:'sessions_request',mode:'kill',device_id:t.deviceID,session:t.session,data:t.identity,request_id:endRequest});
};

function renderTabs() {
  const tabs = $('terminal-tabs');
  if (tabs.querySelector('.being-moved')) {
    tabsNeedRender = true;
    return;
  }
  tabsNeedRender = false;
  const scrollLeft = tabs.scrollLeft;
  const focused = document.activeElement;
  const focusedGroup = tabs.contains(focused) ? focused.closest('.tab-group') : null;
  tabs.replaceChildren();
  const active = state.terminals.get(state.activeTerminal);
  updateTmuxResizeHandles();
  $('touch-pages').classList.toggle('hidden', !active || active.ended);
  $('terminal-info').textContent = active
    ? active.ended ? '会话已结束' : active.session ? 'tmux · ' + active.session : 'Shell'
    : '等待选择会话';
  const local = [...state.terminals.values()];
  const visible = sharedTabs.map(tab=>local.find(t=>sameTab(t,tab)) || tab);
  const shared = [...visible];
  visible.push(...local.filter(t=>!visible.includes(t)));
  const rank = new Map(tabOrder.map((key,i) => [key,i]));
  visible.sort((a,b) => (rank.get(tabKey(a)) ?? Infinity) - (rank.get(tabKey(b)) ?? Infinity));
  let sharedIndex = 0;
  let activeGroup;
  if (!visible.length) {
    const label = element('strong','terminal-label','终端');
    label.prepend(icon('terminal'));
    tabs.append(label);
  }
  for (const item of visible) {
    const t = sharedTabOrdering && shared.includes(item) ? shared[sharedIndex++] : item;
    const group = element('div', 'tab-group');
    group.terminal = t;
    group.classList.toggle('active', t.id === state.activeTerminal);
    const title = t.deviceID + ' / ' + (t.session || 'Shell');
    const tab = element('button', 'terminal-tab', title + (t.ended ? ' · 已断开' : ''));
    tab.onclick = () => activateTab(t);
    tab.onauxclick = (event) => {
      if (event.button !== 1) return;
      event.preventDefault();
      closeTerminal(t);
    };
    tab.title = title + ' · 拖动排序 · 中键关闭' + (t.saved ? ' · 点击接入' : '');
    tab.setAttribute('aria-keyshortcuts', 'Alt+ArrowLeft Alt+ArrowRight');
    const close = element('button', 'close-tab', '×');
    close.replaceChildren(icon('close'));
    close.title = t.session ? '在所有设备关闭此标签，保留 tmux 工作区' : '关闭临时 Shell';
    close.setAttribute('aria-label', '关闭 ' + title);
    close.onclick = () => closeTerminal(t);
    group.append(tab, close);
    tabs.append(group);
    if (focusedGroup && tabKey(focusedGroup.terminal) === tabKey(t)) {
      (focused.matches('.close-tab') ? close : tab).focus({preventScroll:true});
    }
    if (t.id === state.activeTerminal) activeGroup = group;
  }
  tabs.scrollLeft = scrollLeft;
  if (activeGroup && state.activeTerminal !== lastActiveTab) {
    activeGroup.scrollIntoView({block:'nearest',inline:'nearest'});
  }
  lastActiveTab = state.activeTerminal;
}

function handleBinary(data) {
  const bytes = new Uint8Array(data);
  if (bytes.length < 3) return;
  const idLength = (bytes[1] << 8) | bytes[2];
  const id = new TextDecoder().decode(bytes.subarray(3, 3 + idLength));
  const payload = bytes.subarray(3 + idLength);
  const t = state.terminals.get(id);
  if (!t || t.ended) return;
  // xterm keeps a streaming UTF-8 decoder across PTY frames.
  clearTimeout(t.openTimer);
  clearTimeout(t.timeout);
  if (bytes[0] === 1) {
    const visible = stripOsc52(t, payload);
    if (visible) writeTerminalOutput(t, visible);
  }
  if (bytes[0] === 2) finishTerminal(t, '连接结束 ' + new TextDecoder().decode(payload));
}

function handleMessage(message) {
  if (message.type === 'tabs') return syncTabs(message.payload);
  if (message.type === 'tab_error') return terminalNotice(message.error);
  if (message.type === 'file_result' || message.type === 'file_progress') return handleFileMessage(message);
  if (message.type === 'pong') {
    $('latency').textContent = Math.max(1,Math.round(performance.now() - pingAt)) + ' ms';
    return;
  }
  const id = message.device_id;
  if (message.type === 'state') {
    const devices = message.payload.devices;
    state.devices = new Map(devices.map((device) => [device.device_id, device]));
    deviceList.replaceChildren();
    if (!state.selectedDevice) state.selectedDevice = preference('device');
    if (!current()) {
      const ordered = [...devices].sort(deviceOrder);
      state.selectedDevice = (ordered.find((d) => d.online) || ordered[0])?.device_id;
    }
    renderDevices();
    renderDevice();
    tabVersion = -1;
    sharedTabOrdering = message.payload.tab_reordering === true;
    syncTabs(message.payload.tabs || {version:0});
    tryResume();
    current()?.item?.scrollIntoView({block:'nearest',inline:'nearest'});
    if (preference('view') === 'monitor') showMonitor(true);
    refreshSessions();
  } else if (message.type === 'device_status' || message.type === 'snapshot') {
    const device = state.devices.get(id) || { device_id: id };
    if (message.type === 'snapshot') {
      device.snapshot = message.payload;
      device.online = true;
    } else {
      device.label = message.text || device.label || id;
      device.online = message.data === 'online';
      if (!device.online) device.snapshot = null;
    }
    state.devices.set(id, device);
    if (message.type === 'snapshot' && resumeTab?.deviceID === id) tryResume();
    if (!current()) state.selectedDevice = id;
    renderDevices();
    if (state.selectedDevice === id) renderDevice();
  } else if (message.type === 'sessions') {
    const device = state.devices.get(id);
    if (endRequest && message.request_id === endRequest && endTarget.deviceID === id) {
      if (message.error || !Array.isArray(message.payload) || message.payload.some(s=>s.identity===endTarget.identity)) {
        return endReply(message.error || '未能确认工作区已结束，请刷新后核对');
      }
      if (device) device.requestID = message.request_id;
      endReply();
    }
    if (!device || !message.request_id || device.requestID !== message.request_id) return;
    device.snapshot = { ...device.snapshot, sessions: message.payload || [], session_error: message.error };
    renderDevices();
    if (state.selectedDevice === id) renderDevice();
  } else if (message.type === 'terminal_opened') {
    const t = state.terminals.get(message.terminal_id);
    if (t?.session) changeTab('tab_add',t);
    if (t?.session && t.deviceID === state.selectedDevice) refreshSessions();
  } else if (message.type === 'terminal_error') {
    finishTerminal(state.terminals.get(message.terminal_id), '错误 · ' + message.error);
  }
}

function connect(resuming = false) {
  if (!resuming) $('app').classList.remove('hidden');
  const scheme = location.protocol === 'https:' ? 'wss' : 'ws';
  const ws = new WebSocket(`${scheme}://${location.host}/api/ws`);
  ws.binaryType = 'arraybuffer';
  state.ws = ws;
  ws.onopen = () => {
    resuming = false;
    $('app').classList.remove('hidden');
    // Only remember that this tab can try its HttpOnly session cookie.
    try { sessionStorage.setItem('cwb-resume', '1'); } catch {}
    setConnection(true, '已连接');
    pingGateway();
  };
  ws.onmessage = (event) => {
    if (typeof event.data === 'string') handleMessage(JSON.parse(event.data));
    else handleBinary(event.data);
  };
  ws.onclose = () => {
    if (resuming) {
      try { sessionStorage.removeItem('cwb-resume'); } catch {}
      $('login').classList.remove('hidden');
      $('token').focus();
      return;
    }
    $('latency').textContent = '';
    setConnection(false, '重连中');
    if (copying) finishFiles('连接中断，请核对目标目录');
    if (endRequest) endReply('连接中断，请刷新核对工作区');
    for (const t of state.terminals.values()) finishTerminal(t, '网关连接已断开');
    renderDevices();
    renderDevice();
    setTimeout(connect, 2000);
  };
}

const finder = $('finder');
const query = $('find');
let choices = [];
let choice = 0;
function highlight(index) {
  if (!choices.length) return;
  choice = (index + choices.length) % choices.length;
  for (let i = 0; i < choices.length; i++) choices[i].classList.toggle('focused', choice === i);
  choices[choice].scrollIntoView({block:'nearest'});
}

function renderResults() {
  const terms = query.value.trim().toLowerCase().split(/\s+/);
  const devices = [...state.devices.values()].sort((a,b) => Number(b === current()) - Number(a === current()) || deviceOrder(a,b));
  const results = $('results');
  results.replaceChildren();
  choices = [];
  function add(device,session) {
    const id = hostID(device);
    const blob = session ? [session.name, id] : [id,device.label,device.snapshot?.hostname,hardware(device)];
    if (!terms.every((term) => blob.join(' ').toLowerCase().includes(term))) return;
    const row = element('button','choice');
    row.append(icon(session ? 'terminal':'server'),element('strong','',session?.name || id),element('small','',session ? id : hardware(device)));
    row.onclick = () => {
      if (session && (!available(device) || !sessionsOf(device).some((s) => s.name === session.name))) {
        renderResults();
        return;
      }
      finder.close();
      selectDevice(id);
      if (session) openTerminal('attach',session.name);
    };
    choices.push(row);
    results.append(row);
  }
  for (const d of devices) {
    add(d);
    if (available(d)) userSessions(d).forEach((session) => add(d,session));
  }
  if (!choices.length) results.append(element('p','empty-list','没有匹配的设备或工作区'));
  highlight(0);
}
function openFinder() {
  if (document.querySelector('dialog[open]')) return;
  query.value = '';
  finder.showModal();
  renderResults();
  query.focus();
}
$('jump').onclick = $('quick-search').onclick = openFinder;
$('cancel-find').onclick = () => finder.close();
query.oninput = renderResults;
query.onkeydown = (event) => {
  if (event.isComposing) return;
  if (event.key === 'Enter') {
    // Closing a dialog restores focus to its trigger. Don't activate it again.
    event.preventDefault();
    choices[choice]?.click();
  } else if (['ArrowUp','ArrowDown'].includes(event.key)) {
    event.preventDefault();
    highlight(choice + (event.key === 'ArrowUp' ? -1 : 1));
  }
};
document.addEventListener('keydown',(event) => {
  if (!state.connected || event.isComposing || !event.ctrlKey && !event.metaKey || event.key.toLowerCase() !== 'k') return;
  if (event.target.closest('.xterm') && !event.metaKey) return;
  event.preventDefault();
  openFinder();
});
if (macKeyboard) {
  for (const k of document.querySelectorAll('.shortcut kbd,#quick-search kbd')) k.textContent = '⌘ K';
}
document.querySelectorAll('dialog').forEach((box) => box.addEventListener('click',(event) => {
  if (event.target !== box || (box === endDialog && endRequest)) return;
  const rect = box.getBoundingClientRect();
  if (event.clientX < rect.left || event.clientX > rect.right || event.clientY < rect.top || event.clientY > rect.bottom) box.close();
}));
$('workspace-tab').onclick = () => showMonitor(false);
$('monitor-tab').onclick = () => showMonitor(true);
$('process-filter').oninput = renderProcesses;
$('add-shell').onclick = () => openTerminal('shell');
$('reveal').onclick = () => {
  const visible = $('token').type === 'password';
  $('token').type = visible ? 'text' : 'password';
  $('reveal').title = visible ? '隐藏令牌' : '显示令牌';
  $('reveal').setAttribute('aria-label', $('reveal').title);
  $('reveal').replaceChildren(icon(visible ? 'eyeOff' : 'eye'));
  $('token').focus();
};

let pingAt = 0;
function pingGateway() {
  if (!state.connected || document.hidden) return;
  pingAt = performance.now();
  send({type:'ping'});
}
setInterval(pingGateway,12000);
document.addEventListener('visibilitychange',pingGateway);
$('gateway-address').textContent = location.host;

const filesDialog = $('files-dialog');
const filePanes = [];
let copying = false;
let copyID = null;
let copyQueue = [];
let filesDone = 0;

function fileButton(key, label) {
  const button = element('button','icon-button');
  button.append(icon(key));
  button.title = label;
  button.setAttribute('aria-label', label);
  return button;
}
for (const side of ['来源','目标']) {
  const panel = element('section','file-pane');
  const head = element('div','file-head');
  const device = element('select','');
  device.setAttribute('aria-label', side + '设备');
  const up = fileButton('up','上一级');
  const reload = fileButton('refresh','刷新目录');
  const path = element('input','file-path');
  path.setAttribute('aria-label',side+'相对目录，回车打开');
  path.placeholder = '输入相对目录，按回车打开';
  const list = element('div','file-list');
  head.append(element('strong','',side),device,up,reload);
  panel.append(head,path,list);
  $('file-panes').append(panel);
  const pane = {panel,device,path,list,dir:'',source:side==='来源',selected:new Map()};
  filePanes.push(pane);
  device.onchange = () => listDirectory(pane,'');
  up.onclick = () => listDirectory(pane,pane.dir.split('/').slice(0,-1).join('/'));
  reload.onclick = () => listDirectory(pane,pane.dir);
  path.oninput = () => {pane.ready=false;updateFiles()};
  path.onkeydown = event => {
    if (event.key === 'Enter' && !event.isComposing) listDirectory(pane,path.value.replace(/^~?\//,'').replace(/\/+$/,''));
  };
}
const [srcPane,dstPane] = filePanes;
function updateFiles() {
  const same = srcPane.device.value === dstPane.device.value;
  $('files-copy').disabled = copying || !srcPane.selected.size || same || !filePanes.every(pane=>pane.ready);
  $('files-copy').textContent = srcPane.selected.size ? '复制 ' + srcPane.selected.size + ' 个文件' : '复制到目标';
  $('files-copy').classList.toggle('hidden',copying);
  $('files-cancel').classList.toggle('hidden',!copying);
  $('file-progress').classList.toggle('hidden',!copying);
  $('files-swap').disabled = copying;
  $('file-panes').inert = copying;
  if (!copying) $('file-status').textContent = same ? '请选两台不同设备' : srcPane.selected.size
    ? '已选 ' + srcPane.selected.size + ' 个文件 · ' + formatBytes([...srcPane.selected.values()].reduce((acc,f)=>acc+f.size,0))
    : '选择来源文件，打开目标目录';
}
function listDirectory(pane,dir) {
  if (copying) return;
  delete $('file-status').dataset.result;
  pane.ready = false;
  pane.selected.clear();
  pane.dir = dir;
  pane.path.value = '~/' + dir;
  pane.list.replaceChildren(element('p','empty-list','正在读取目录…'));
  pane.request = newID();
  send({type:'file_list',request_id:pane.request,device_id:pane.device.value,file:{path:dir}});
  updateFiles();
}
function renderFiles(pane,message) {
  pane.list.replaceChildren();
  if (message.error) {
    pane.list.append(element('p','empty-list',message.error));
    return;
  }
  pane.ready = true;
  const rows = document.createDocumentFragment();
  for (const entry of message.payload || []) {
    const row = element('button','file-row');
    row.title = entry.name;
    row.append(icon(entry.directory?'files':'file'),element('span','',entry.name));
    if (entry.directory) {
      row.classList.add('folder');
      row.append(icon('next'));
      row.onclick = () => listDirectory(pane,[pane.dir,entry.name].filter(Boolean).join('/'));
    } else {
      row.append(element('small','',entry.size ? formatBytes(entry.size) : '0 B'));
      if (!pane.source) row.disabled = true;
      else {
        row.setAttribute('aria-pressed','false');
        row.onclick = () => {
          if (pane.selected.has(entry.name)) pane.selected.delete(entry.name);
          else pane.selected.set(entry.name,entry);
          row.setAttribute('aria-pressed',pane.selected.has(entry.name));
          updateFiles();
        };
      }
    }
    rows.append(row);
  }
  if (!rows.childNodes.length) rows.append(element('p','empty-list','目录为空'));
  pane.list.append(rows);
  updateFiles();
}
function finishFiles(status) {
  copying = false;
  copyID = null;
  copyQueue = [];
  updateFiles();
  if (state.connected) listDirectory(dstPane,dstPane.dir);
  $('file-status').textContent = status;
  $('file-status').dataset.result = status;
}
function sendNextFile() {
  const entry = copyQueue.shift();
  if (!entry) return finishFiles('已复制并校验 ' + filesDone + ' 个文件');
  copyID = newID();
  $('file-progress').max = entry.size || 1;
  $('file-progress').value = 0;
  $('file-status').textContent = '正在传输 ' + entry.name + ' · ' + (filesDone+1) + '/' + (filesDone+1+copyQueue.length);
  send({type:'file_copy', request_id:copyID, device_id:srcPane.device.value,
    file:{path:[srcPane.dir,entry.name].filter(Boolean).join('/'),target:dstPane.device.value,dir:dstPane.dir,size:entry.size}});
}
function handleFileMessage(message) {
  if (!message.request_id) return;
  if (message.request_id === copyID) {
    if (message.type==='file_progress') $('file-progress').value = message.payload;
    else if (message.error) finishFiles('已完成 ' + filesDone + ' 个 · ' + message.error);
    else { filesDone++; sendNextFile(); }
    return;
  }
  const pane = filePanes.find(p=>p.request === message.request_id);
  if (pane) {
    pane.request = null;
    renderFiles(pane,message);
    if ($('file-status').dataset.result) $('file-status').textContent = $('file-status').dataset.result;
  }
}
$('files-open').onclick = () => {
  if (!copying) {
    delete $('file-status').dataset.result;
    const devices = [...state.devices.values()].filter(available).sort(deviceOrder);
    for (const pane of filePanes) {
      pane.device.replaceChildren(...devices.map(d=>new Option(d.device_id,d.device_id)));
      pane.device.value = pane.source && available(current()) ? state.selectedDevice :
        devices.find(d=>pane.source || d.device_id!==srcPane.device.value)?.device_id || devices[0]?.device_id || '';
      if (pane.device.value) listDirectory(pane,'');
    }
  }
  filesDialog.showModal();
};
$('files-close').onclick = () => filesDialog.close();
$('files-swap').onclick = () => {
  const old = srcPane.dir;
  [srcPane.device.value,dstPane.device.value] = [dstPane.device.value,srcPane.device.value];
  listDirectory(srcPane,dstPane.dir);
  listDirectory(dstPane,old);
};
$('files-copy').onclick = () => {
  delete $('file-status').dataset.result;
  copying = true;
  filesDone = 0;
  copyQueue = [...srcPane.selected.values()];
  updateFiles();
  sendNextFile();
};
$('files-cancel').onclick = () => {
  copyQueue = [];
  if (copyID) send({type:'file_cancel',request_id:copyID});
};

async function boot() {
  try {
    const response = await fetch('/api/health',{cache:'no-store'});
    if (!response.ok) throw Error();
    const health = await response.json();
    if (!health.ok) throw Error();
    $('login-stats').textContent = '网关已连接';
    try {
      if (sessionStorage.getItem('cwb-resume')) return connect(true);
    } catch {}
    $('login').classList.remove('hidden');
    $('token').focus();
  } catch {
    $('login').classList.remove('hidden');
    $('login-stats').classList.add('offline');
    $('login-stats').textContent = '网关不可用';
    $('login-error').textContent = '无法连接网关，请检查网络后重试';
  }
}

$('login-form').onsubmit = async (event) => {
  event.preventDefault();
  const button = event.currentTarget.querySelector('button[type=submit]');
  button.disabled = true;
  $('login-error').textContent = '';
  try {
    const response = await fetch('/api/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ token: $('token').value }) });
    if (!response.ok) {
      $('login-error').textContent = response.status === 401 ? '令牌不正确，请重新输入' : '登录失败，请稍后重试';
      $('token').focus();
      return;
    }
    $('token').value = '';
    $('login').classList.add('hidden');
    connect();
  } catch {
    $('login-error').textContent = '无法连接网关，请检查网络后重试';
  } finally { button.disabled = false; }
};
$('refresh-sessions').onclick = () => {
  refreshSessions();
  if (!matchMedia('(prefers-reduced-motion: reduce)').matches) {
    $('refresh-sessions').querySelector('svg').animate([{transform:'rotate(0deg)'},{transform:'rotate(360deg)'}],380);
  }
};
$('expand-terminal').onclick = () => expandTerminal($('expand-terminal').getAttribute('aria-pressed') !== 'true');
$('open-shell').onclick = () => openTerminal('shell');
$('add-session').onclick = () => $('new-tmux').click();
const dialog = $('create-dialog');
const nameInput = $('session-name');
$('new-tmux').onclick = () => {
  $('create-host').textContent = state.selectedDevice;
  nameInput.value = 'work-' + newID().slice(0, 6);
  nameInput.setCustomValidity('');
  dialog.showModal();
  nameInput.select();
};
$('cancel-create').onclick = () => dialog.close();
nameInput.oninput = () => nameInput.setCustomValidity('');
$('create-form').onsubmit = (event) => {
  event.preventDefault();
  const name = nameInput.value.trim();
  let problem = '';
  if (!/^[\p{L}\p{N}_][\p{L}\p{N}_-]{0,63}$/u.test(name)) problem = '名称限 1–64 个中英文字符、数字、下划线或短横线，不能以短横线开头。';
  if (sessionsOf(current()).some((s) => s.name === name)) problem = '同名工作区已存在，请从列表打开。';
  if (!available(current()) || $('create-host').textContent !== state.selectedDevice) problem = '设备已离线或切换，请重新选择。';
  if (problem) {
    nameInput.setCustomValidity(problem);
    nameInput.reportValidity();
    return;
  }
  dialog.close();
  openTerminal('create', name);
};
boot();
