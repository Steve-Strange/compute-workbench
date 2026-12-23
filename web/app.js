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
    if (terminal.outputNode.isConnected) terminal.fit.fit();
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
function tmuxBorderRows(xterm) {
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
      if (/^─+$/.test(row) && cell.isAttributeDefault() &&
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
function sortable(list, selector, breakpoint, save) {
  function moveItem(item, before) {
    if (before === item || before === item.nextElementSibling || before && before.parentElement !== list) return;
    list.insertBefore(item, before);
    save([...list.children].filter(node => node.matches(selector)));
    item.scrollIntoView({block:'nearest', inline:'nearest'});
  }
  list.addEventListener('keydown', (event) => {
    const item = event.target.closest(selector);
    if (!item || item.parentNode !== list || event.target.closest(".end-session") || !event.altKey || !['ArrowUp','ArrowDown','ArrowLeft','ArrowRight'].includes(event.key)) return;
    event.preventDefault();
    if (['ArrowUp','ArrowLeft'].includes(event.key)) moveItem(item, item.previousElementSibling || item);
    else if (item.nextElementSibling?.matches(selector)) moveItem(item, item.nextElementSibling.nextElementSibling);
    (item.querySelector('.session-open') || item).focus();
  });

  list.addEventListener('pointerdown', (event) => {
    const item = event.target.closest(selector);
    if (!item || item.parentNode !== list || event.target.closest(".end-session") || event.button || !event.isPrimary) return;
    // Keep a finger swipe on the rest of the card free for scrolling.
    if (event.pointerType !== 'mouse' && !event.target.closest('.grip')) return;
    const horizontal = matchMedia('(max-width:'+breakpoint+'px)').matches;
    const {pointerId,clientX,clientY} = event;
    const rect = item.getBoundingClientRect();
    const cancel = new AbortController();
    const options = {signal:cancel.signal};
    let ghost, marker, before;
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
      ghost.style.top = rect.top + e.clientY - clientY + 'px';
      const edge = list.getBoundingClientRect();
      if (horizontal) list.scrollLeft += e.clientX < edge.left+24 ? -14 : e.clientX > edge.right-24 ? 14 : 0;
      else list.scrollTop += e.clientY < edge.top+24 ? -14 : e.clientY > edge.bottom-24 ? 14 : 0;
      marker?.classList.remove('drop-before', 'drop-after');
      const others = [...list.children].filter((node) => node !== item && node.matches(selector));
      before = others.find((node) => {
        const box = node.getBoundingClientRect();
        return horizontal
          ? rect.left + rect.width/2 + e.clientX - clientX < box.left + box.width/2
          : rect.top + rect.height/2 + e.clientY - clientY < box.top + box.height/2;
      });
      marker = before || others.at(-1);
      marker?.classList.add(before ? 'drop-before' : 'drop-after');
    }
    function finish(e) {
      if (e.pointerId != null && e.pointerId !== pointerId) return;
      cancel.abort();
      if (!ghost) return;
      marker?.classList.remove('drop-before', 'drop-after');
      item.classList.remove('being-moved');
      ghost.remove();
      if (list.hasPointerCapture(pointerId)) list.releasePointerCapture(pointerId);
      if (e.type === 'pointerup' && item.isConnected) moveItem(item, before || list.querySelector("details"));
    }
    window.addEventListener('pointermove', move, options);
    for (const type of ['pointerup','pointercancel','blur']) window.addEventListener(type, finish, options);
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
  const button = $('toggle-metrics');
  button.setAttribute('aria-expanded', visible);
  button.title = visible ? '收起指标' : '展开指标';
  button.setAttribute('aria-label', button.title);
}
setMetrics(preference('metrics') !== 'hidden');
$('toggle-metrics').onclick = () => {
  const visible = $('metrics').classList.contains('hidden');
  setMetrics(visible);
  preference('metrics', visible ? 'visible' : 'hidden');
  focusTerminal();
};

function selectDevice(deviceID) {
  const tab = [...state.terminals.values()].reverse().find((t) => t.deviceID === deviceID && !t.ended);
  state.selectedDevice = deviceID;
  $('process-filter').value = '';
  showTerminal(tab, false);
  $('session-list').scrollTop = 0;
  $('session-list').scrollLeft = 0;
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
  const load = (snap.load || '').trim().split(/\s+/).slice(0,3).map(parseFloat);
  const avg = gpus.reduce((n,g) => n + g.utilization_percent, 0) / gpus.length;
  const used = gpus.reduce((n,g) => n + g.memory_used_bytes, 0);
  const total = gpus.reduce((n,g) => n + g.memory_total_bytes, 0);
  const cards = [
    ['gpu','GPU 利用率',percent(avg), '', avg, gpus.map((g) => g.utilization_percent)],
    ['memory','显存占用',total ? number(gib(used)) : '—',total ? '/ ' + number(gib(total)) + ' GiB' : '',100*used/total],
    ['drive','系统内存',memory.total_bytes ? number(gib(memory.used_bytes)) : '—',memory.total_bytes ? '/ ' + number(gib(memory.total_bytes)) + ' GiB' : '',100*memory.used_bytes/memory.total_bytes],
    ['activity','CPU 负载',number(load[0]),Number.isFinite(load[0]) ? '1 分钟' : '', NaN, load],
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
      if (!Number.isFinite(load[0])) return;
      const max = Math.max(1, ...samples.filter(Number.isFinite));
      samples.forEach((n,i) => {
        if (!Number.isFinite(n)) return;
        const reading = element('span', 'reading');
        reading.title = [1,5,15][i] + ' 分钟 · ' + number(n);
        reading.style.setProperty('--amount', (n/max*100) + '%');
        plot.append(reading);
      });
      item.title = '过去 1、5、15 分钟的系统负载平均值，不是 CPU 百分比 · ' + samples.map(number).join(' / ');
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
function cellFromPointer(t, event) {
  const screen = t.outputNode.querySelector('.xterm-screen');
  if (!screen) return null;
  const rect = screen.getBoundingClientRect();
  return {
    column: Math.max(0, Math.min(t.xterm.cols - 1, Math.floor((event.clientX - rect.left) / (rect.width / t.xterm.cols)))),
    row: Math.max(0, Math.min(t.xterm.rows - 1, Math.floor((event.clientY - rect.top) / (rect.height / t.xterm.rows)))),
  };
}
function tmuxSelectionRegion(t, origin) {
  const region = {left:0, right:t.xterm.cols - 1, top:0, bottom:t.xterm.rows - 1};
  const splits = tmuxDividers(tmuxBorderRows(t.xterm));
  if (!splits.length) return null;
  for (const {vertical, at, from, to} of splits) {
    const across = vertical ? origin.row : origin.column;
    if (across < from || across > to) continue;
    if (vertical) {
      if (origin.column <= at) region.right = Math.min(region.right, at - 1);
      else region.left = Math.max(region.left, at + 1);
    } else {
      if (origin.row <= at) region.bottom = Math.min(region.bottom, at - 1);
      else region.top = Math.max(region.top, at + 1);
    }
  }
  return region.left <= region.right && region.top <= region.bottom ? region : null;
}
function selectedTerminalText(t) {
  const {xterm, selectionRegion:region} = t;
  if (!region) return xterm.getSelection();
  const position = xterm.getSelectionPosition();
  if (!position) return '';
  const {start,end} = position;
  const buffer = xterm.buffer.active;
  // xterm.select() spans entire intermediate rows. Slice every row by
  // terminal cells so copying multiple lines cannot include a neighbor.
  const lines = [];
  const first = Math.max(start.y, buffer.viewportY + region.top);
  const last = Math.min(end.y, buffer.viewportY + region.bottom);
  for (let y = first; y <= last; y++) {
    const left = y === start.y ? Math.max(start.x, region.left) : region.left;
    const right = y === end.y ? Math.min(end.x, region.right+1) : region.right+1;
    if (right <= left) continue;
    const line = buffer.getLine(y);
    if (line) lines.push(line.translateToString(true, left, right).replace(/ +$/, ''));
  }
  return lines.join('\n');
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
    if (!automatic && selectedTerminalText(t) === text) t.xterm.clearSelection();
  } else if (automatic) {
    terminalNotice('浏览器限制了自动复制，请用系统复制快捷键');
  } else {
    showManualCopy(text);
  }
}
function bindTerminalClipboard(t) {
  const {xterm,outputNode} = t;
  outputNode.addEventListener('copy', event => {
    if (!t.selectionRegion || !xterm.hasSelection() || !event.clipboardData) return;
    event.preventDefault();
    event.stopPropagation();
    event.clipboardData.setData('text/plain', selectedTerminalText(t));
  }, true);
  outputNode.addEventListener('keydown', (event) => {
    if (event.isComposing || event.altKey || !(event.metaKey || event.ctrlKey)) return;
    if (event.key.toLowerCase() === 'v' && (event.metaKey || !macKeyboard)) {
      // Leave the browser's paste action intact. xterm handles the paste event,
      // including bracketed paste, without sending an extra Ctrl+V to the PTY.
      event.stopPropagation();
      return;
    }
    if (event.key.toLowerCase() !== 'c' || !xterm.hasSelection()) return;
    event.stopPropagation();
    event.preventDefault();
    copySelection(t);
  }, true);

  outputNode.addEventListener('mousedown', (event) => {
    if (!event.isTrusted || event.button !== 0) return;
    const screen = event.target.closest('.xterm-screen');
    if (!screen) return;
    const tracking = xterm.modes.mouseTrackingMode !== 'none';
    const origin = t.session ? cellFromPointer(t, event) : null;
    const region = t.selectionRegion = origin ? tmuxSelectionRegion(t, origin) : null;
    const highlight = screen.querySelector('.xterm-selection');
    screen.classList.toggle('pane-selection', !!region);
    if (highlight) {
      const x = n => n * 100 / xterm.cols + '%';
      const y = n => n * 100 / xterm.rows + '%';
      highlight.style.clipPath = region ? 'inset(' + [
        y(region.top),x(xterm.cols-region.right-1),y(xterm.rows-region.bottom-1),x(region.left)
      ].join(' ') + ')' : '';
    }
    const passDrag = tracking && (macKeyboard ? event.metaKey : event.ctrlKey);
    const force = event.shiftKey || (macKeyboard && event.altKey);
    const gesture = new AbortController();
    const opts = {capture:true, signal:gesture.signal};
    let pending = tracking;
    // Redrawing a terminal can detach the clicked glyph. Replay on its stable
    // screen, using xterm's platform-specific modifier only for local selection.
    function replay(e, select = false) {
      if (t.id !== state.activeTerminal || !screen.isConnected) return;
      screen.dispatchEvent(new MouseEvent(e.type, {
        bubbles:true, cancelable:true, view:window, button:0, buttons:e.buttons,
        detail:e.detail || 1, clientX:e.clientX, clientY:e.clientY,
        shiftKey:select && !macKeyboard, altKey:select && macKeyboard,
      }));
    }
    window.addEventListener('blur', () => gesture.abort(), opts);
    if (passDrag) {
      // Consume the modifier locally. tmux binds resize to an unmodified drag.
      const forward = e => {
        if (!e.isTrusted) return;
        if (e.type === 'mouseup') gesture.abort();
        e.preventDefault();
        e.stopPropagation();
        replay(e);
      };
      xterm.clearSelection();
      forward(event);
      window.addEventListener('mousemove', forward, opts);
      window.addEventListener('mouseup', forward, opts);
      return;
    }
    // Single clicks still reach tmux to switch panes. Wheels pass through.
    function start(select) {
      if (!pending) return;
      pending = false;
      replay(event, select);
    }
    if (tracking) {
      event.preventDefault();
      event.stopPropagation();
      xterm.focus();
      if (force || event.detail > 1) start(true);
      else {
        xterm.clearSelection();
        window.addEventListener('mousemove', (move) => {
          if (Math.hypot(move.clientX - event.clientX, move.clientY - event.clientY) >= 3) start(true);
        }, opts);
      }
    }
    window.addEventListener('mouseup', (up) => {
      if (up.button !== 0) return;
      gesture.abort();
      if (pending) start(false);
      else if (up.isTrusted && t.id === state.activeTerminal && xterm.hasSelection()) {
        copySelection(t, true);
      }
    }, opts);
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
  });
  const fit = new FitAddon.FitAddon();
  xterm.loadAddon(fit);
  const t = { id, mode, session, deviceID, view, outputNode: output, xterm, fit, ended: false };
  state.terminals.set(id, t);
  showTerminal(t);
  xterm.open(output);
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
    if (!t.ended) send({ type: 'terminal_input', terminal_id: id, data });
  });
  xterm.onResize(({ cols, rows }) => {
    if (!t.ended) send({ type: 'terminal_resize', terminal_id: id, rows, cols });
    scheduleTmuxResizeUpdate(t);
  });
  xterm.focus();
}

new ResizeObserver(() => {
  const terminal = state.terminals.get(state.activeTerminal);
  if (terminal && terminal.outputNode.clientWidth) {
    terminal.fit.fit();
    scheduleTmuxResizeUpdate(terminal);
  }
}).observe(terminalStack);

function finishTerminal(t, reason) {
  if (!t || t.ended) return;
  if (t.id === state.activeTerminal) stopTmuxDrag?.();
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
let resumeTab;
try { resumeTab = JSON.parse(sessionStorage.getItem('cwb-active-tab')); } catch {}
const sameTab = (a,b) => a.deviceID === b.deviceID && a.session === b.session;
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
  tabs.replaceChildren();
  const active = state.terminals.get(state.activeTerminal);
  updateTmuxResizeHandles();
  $('terminal-hint').textContent = !active ? '' : active.ended ? '请重新选择工作区或打开新终端'
    : active.session ? '关闭标签保留会话' : '临时终端，断开后结束';
  $('terminal-info').textContent = active ? (active.ended ? '会话已结束' : active.session ? 'tmux' : 'Shell') : '等待选择会话';
  const local = [...state.terminals.values()];
  const visible = sharedTabs.map(tab=>local.find(t=>sameTab(t,tab)) || tab);
  visible.push(...local.filter(t=>!visible.includes(t)));
  if (!visible.length) {
    const label = element('strong','terminal-label','终端');
    label.prepend(icon('terminal'));
    tabs.append(label);
  }
  for (const t of visible) {
    const group = element('div', 'tab-group');
    group.classList.toggle('active', t.id === state.activeTerminal);
    const title = t.deviceID + ' / ' + (t.session || 'Shell');
    const tab = element('button', 'terminal-tab', title + (t.ended ? ' · 已断开' : ''));
    tab.onclick = () => activateTab(t);
    tab.onauxclick = (event) => {
      if (event.button !== 1) return;
      event.preventDefault();
      closeTerminal(t);
    };
    tab.title = title + ' · 中键关闭' + (t.saved ? ' · 点击接入' : '');
    const close = element('button', 'close-tab', '×');
    close.replaceChildren(icon('close'));
    close.title = t.session ? '在所有设备关闭此标签，保留 tmux 工作区' : '关闭临时 Shell';
    close.setAttribute('aria-label', '关闭 ' + title);
    close.onclick = () => closeTerminal(t);
    group.append(tab, close);
    tabs.append(group);
    if (t.id === state.activeTerminal) tabs.scrollLeft = Math.max(0, group.offsetLeft + group.offsetWidth - tabs.clientWidth);
  }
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
    if (visible) t.xterm.write(visible, () => scheduleTmuxResizeUpdate(t));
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
