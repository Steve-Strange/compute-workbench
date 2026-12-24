// Optional Linux browser test. Run from the repo root after building ./workbench.
// All sessions, cookies and tab state are isolated from the user's workbench.
const {test} = require('node:test');
const assert = require('node:assert/strict');
const {execFileSync, spawn, spawnSync} = require('node:child_process');
const {randomBytes} = require('node:crypto');
const {once} = require('node:events');
const {mkdtempSync, writeFileSync, rmSync} = require('node:fs');
const {createInterface} = require('node:readline');
const {setTimeout: delay} = require('node:timers/promises');
const {chromium} = require('playwright');

test('tmux pane resizing, cross-page copying, shared tab order and touch scrolling', {timeout:30000}, async test => {
  const dir = mkdtempSync('/tmp/workbench-ui-');
  const token = randomBytes(32).toString('hex');
  const env = {...process.env, HOME:dir, PATH:dir+':'+process.env.PATH, TMUX:'', TMUX_PANE:'',
    WORKBENCH_TOKEN:token, WORKBENCH_TAB_FILE:dir+'/tabs.json', NO_PROXY:'127.0.0.1'};
  const tmux = (...args) => execFileSync(dir+'/tmux', args, {env,encoding:'utf8'}).trim();
  const binary = execFileSync('sh', ['-c','command -v tmux'], {encoding:'utf8'}).trim();
  writeFileSync(dir+'/tmux', '#!/bin/sh\nexec "' + binary + '" -S "$HOME/test.sock" -f /dev/null "$@"\n', {mode:0o700});
  let gateway, agent, browser;
  test.after(async () => {
    await browser?.close();
    agent?.kill();
    gateway?.kill();
    spawnSync(dir+'/tmux',['kill-server'],{env});
    rmSync(dir,{recursive:true});
  });
  // Alternating CJK widths used to scatter a single border across DOM offsets.
  tmux('new-session','-d','-s','test','-x','160','-y','50',
    "for n in $(seq 1 50); do printf '%s\\n' '中文' '多栏测试' '不同长度的中文'; done; exec sleep 60");
  tmux('set','-g','mouse','on');
  gateway = spawn('./workbench',['gateway','-listen','127.0.0.1:0','-devices','',
    '-web-dir', process.env.TEST_WEB_DIR || 'web'],{env});
  const logs = createInterface({input:gateway.stderr});
  const [line] = await once(logs,'line');
  const addr = line.match(/gateway listening on (127\.0\.0\.1:\d+)/)[1];
  agent = spawn('./workbench',['agent','-gateway','ws://'+addr+'/api/agent/ws','-id','test'],{env});
  browser = await chromium.launch({executablePath:process.env.CHROME_BIN});
  const page = await browser.newPage({viewport:{width:1620,height:950}});
  // Capture the browser write without touching the system clipboard.
  await page.addInitScript(() => {
    navigator.clipboard.writeText = async text => { window.lastCopy = text; };
  });
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  await page.goto('http://'+addr);
  await page.fill('#token', token);
  await page.click('#login-form button[type=submit]');
  await page.click('[data-session=test] .session-open');
  await page.locator('.xterm-screen').waitFor();

  const panes = () => tmux('list-panes','-t','test:','-F','#{pane_left} #{pane_top} #{pane_width} #{pane_height}')
    .split('\n').map(line => line.split(' ').map(Number));
  async function check(vertical, horizontal=[]) {
    await page.waitForFunction(([v,h]) => {
      const xterm = state.terminals.get(state.activeTerminal).xterm;
      const screen = document.querySelector('.xterm-screen').getBoundingClientRect();
      function matches(axis, expected) {
        const nodes = document.querySelectorAll('.tmux-resize-handle.' + axis);
        const positions = [...nodes].map(node => {
          const r = node.getBoundingClientRect();
          const x = r.x+r.width/2, y = r.y+r.height/2;
          if (document.elementFromPoint(x,y) !== node) return NaN;
          return axis === 'vertical' ? (x-screen.x)*xterm.cols/screen.width : (y-screen.y)*xterm.rows/screen.height;
        });
        return positions.length === expected.length && expected.every(n => positions.some(x => Math.abs(x-n-.5)<.1));
      }
      return matches('vertical',v) && matches('horizontal',h);
    }, [vertical,horizontal], {timeout:3000});
  }
  const split = (index, axis, ...opts) => tmux('split-window','-d','-t','test:.'+index,axis,...opts,'exec sleep 60');
  tmux('split-window','-d','-t','test:.0','-h',
    "for n in $(seq 1 50); do printf 'RIGHT\\n'; done; exec sleep 60");
  const boundary = panes()[0][2];
  await check([boundary]);
  await page.locator('.xterm-rows').getByText('RIGHT',{exact:false}).first().waitFor();
  const grid = await page.evaluate(() => {
    const {cols,rows} = state.terminals.get(state.activeTerminal).xterm;
    const {x,y,width,height} = document.querySelector('.xterm-screen').getBoundingClientRect();
    return {x,y,w:width/cols,h:height/rows};
  });
  await page.mouse.move(grid.x+0.2*grid.w,grid.y+3.5*grid.h);
  await page.mouse.down();
  await page.mouse.move(grid.x+(boundary+8)*grid.w,grid.y+6.5*grid.h,{steps:6});
  await page.mouse.up();
  assert.match(await page.evaluate(() => window.lastCopy),/^(?:[\u4e00-\u9fff]+\n){3}[\u4e00-\u9fff]+$/);
  tmux('set','-gw','pane-border-status','top');
  tmux('set','-gw','pane-border-format','标题');
  split(1,'-h');
  const [first,, third] = panes();
  await check([first[2],third[0]-1]);
  async function drag(axis, index, cells) {
    const grip = await page.locator('.tmux-resize-handle.'+axis).nth(index).boundingBox();
    const x = grip.x+grip.width/2, y = grip.y+grip.height/2;
    await page.mouse.move(x,y);
    await page.mouse.down();
    if (axis === 'vertical') await page.mouse.move(x+cells*grid.w,y,{steps:5});
    else await page.mouse.move(x,y+cells*grid.h,{steps:5});
    await page.mouse.up();
  }
  // The active pane is on the far left. Drag only the second divider.
  await drag('vertical',1,4);
  await check([first[2],third[0]+3]);
  assert.equal(panes()[0][2],first[2]);
  assert.equal(panes()[2][0],third[0]+4);
  split(1,'-v','-l','6');
  split(2,'-h');
  const [a,,c,d,e] = panes();
  await check([a[2],d[0]-1,e[0]-1],[c[1]-1]);
  await drag('horizontal',0,-2);
  await check([a[2],d[0]-1,e[0]-1],[c[1]-3]);
  assert.equal(panes()[2][1],c[1]-2);
  tmux('resize-pane','-Z','-t','test:.0');
  await check([]);
  // Aligned dividers on either side of a cross can resize independently.
  tmux('new-window','-t','test:','exec sleep 60');
  split(0,'-v');
  split(1,'-h');
  split(0,'-h');
  const [top,,bottom] = panes();
  await check([top[2],bottom[2]],[bottom[1]-1,bottom[1]-1]);
  await drag('vertical',0,-4);
  await check([top[2]-4,bottom[2]],[bottom[1]-1]);
  assert.equal(panes()[2][2],bottom[2]);
  tmux('resize-window','-t','test:','-x','86','-y','24');
  const [upper,,lower] = panes();
  await check([upper[2],lower[2]],[lower[1]-1]);
  tmux('new-window','-t','test:',"printf '\\033[38;2;122;162;247m'; for i in $(seq 1 20); do printf '│表格│\\n├─────────────────────────────────┤\\n'; done; exec sleep 60");
  await page.locator('.xterm-rows').getByText('表格',{exact:false}).first().waitFor();
  await delay(100);
  await check([]);

  // A redraw split across PTY messages used to duplicate rows in the clipboard.
  tmux('new-session','-d','-s','history','seq -f "line-%04g" 1 800; exec sleep 60');
  await page.click('#refresh-sessions');
  await page.click('[data-session=history] .session-open');
  await page.waitForFunction(() => document.querySelector('.xterm-rows')?.textContent.includes('line-0800'));
  const screen = await page.locator('.xterm-screen').boundingBox();
  const cellHeight = (await page.locator('.xterm-rows > div').first().boundingBox()).height;
  await page.mouse.move(screen.x+100,screen.y+20.5*cellHeight);
  await page.mouse.down();
  await page.mouse.move(screen.x+1,screen.y+10.5*cellHeight,{steps:8});
  await page.mouse.wheel(0,-565);
  await page.waitForFunction(() => state.terminals.get(state.activeTerminal).sel.vOffset < -40);
  await page.mouse.up();
  await page.waitForFunction(() => window.lastCopy?.startsWith('line-'));
  const lines = (await page.evaluate(() => window.lastCopy)).trim().split('\n');
  assert.ok(lines.length > 40);
  const firstNumber = Number(lines[0].slice(5));
  assert.deepEqual(lines, lines.map((_,i) => 'line-'+String(firstNumber+i).padStart(4,'0')));

  const other = await browser.newPage();
  await other.goto('http://'+addr);
  await other.fill('#token',token);
  await other.click('#login-form button[type=submit]');
  await other.locator('.terminal-tab').nth(1).waitFor();
  const tabs = page.locator('.terminal-tab');
  const source = await tabs.nth(1).boundingBox();
  const target = await tabs.first().boundingBox();
  await page.mouse.move(source.x+source.width/2,source.y+source.height/2);
  await page.mouse.down();
  await page.mouse.move(target.x+4,target.y+target.height/2,{steps:8});
  await page.mouse.up();
  await other.waitForFunction(() => document.querySelector('.terminal-tab')?.textContent === 'test / history');
  await tabs.nth(1).click({button:'middle'});
  await other.waitForFunction(() => document.querySelectorAll('.terminal-tab').length === 1);
  tmux('has-session','-t','=test');
  assert.equal(await page.locator('#touch-pages').isVisible(),true);

  tmux('new-session','-d','-s','mobile','seq -f "row-%04g" 1 800; exec sleep 60');
  const phone = await browser.newPage({isMobile:true,hasTouch:true,viewport:{width:393,height:852}});
  phone.setDefaultTimeout(5000);
  phone.on('pageerror', e => errors.push(e.message));
  await phone.goto('http://'+addr);
  await phone.fill('#token',token);
  await phone.tap('#login-form button[type=submit]');
  await phone.locator('#toggle-metrics').waitFor();
  assert.equal(await phone.locator('#metrics').isVisible(),false);
  await phone.tap('#toggle-metrics');
  await phone.locator('#metrics').waitFor();
  await phone.reload();
  await phone.locator('#metrics').waitFor();
  await phone.tap('#toggle-metrics');
  await phone.tap('[data-session=mobile] .session-open');
  const waitForBottom = () => phone.waitForFunction(() => document.querySelector('.xterm-rows')?.textContent.includes('row-0800'));
  await waitForBottom();
  const firstVisible = await phone.locator('.xterm-rows').evaluate(rows => Number(rows.textContent.match(/row-(\d+)/)[1]));
  const display = await phone.locator('.xterm-screen').boundingBox();
  const footer = await phone.locator('.terminal-footer').boundingBox();
  assert.ok(display.height > 590 && display.y+display.height <= footer.y);
  const cdp = await phone.context().newCDPSession(phone);
  // Native touch events exercise browser zoom and the original touch target across redraws.
  async function swipe(travel, spread) {
    for (let i = 0; i <= 20; i++) {
      const touchPoints = [-1,1].map((side,id) => ({
        id,
        x:display.x + display.width/2 + side * (36 + spread*i/20),
        y:display.y + display.height/2 + travel*i/20,
      }));
      await cdp.send('Input.dispatchTouchEvent',{type:i ? 'touchMove' : 'touchStart',touchPoints});
    }
    await cdp.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
  }
  const waitForHistory = () => phone.waitForFunction(first => {
    const rows = document.querySelector('.xterm-rows')?.textContent;
    return Number(rows?.match(/row-(\d+)/)?.[1]) <= first - 20;
  }, firstVisible);
  await phone.tap('#page-up');
  await waitForHistory();
  await phone.tap('#page-down');
  await waitForBottom();
  await swipe(120,10);
  await waitForHistory();
  assert.equal(await phone.evaluate(() => visualViewport.scale),1);
  await swipe(-140,0);
  await waitForBottom();
  await phone.tap('#page-up');
  await waitForHistory();
  await phone.tap('#page-down');
  await waitForBottom();
  await swipe(0,75);
  await phone.waitForFunction(() => visualViewport.scale > 1.05);
  assert.equal(tmux('display-message','-p','-t','mobile:','#{pane_in_mode}'),'0');
  assert.deepEqual(errors,[]);
});
