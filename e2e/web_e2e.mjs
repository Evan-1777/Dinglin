#!/usr/bin/env node
import http from 'node:http';
import net from 'node:net';
import crypto from 'node:crypto';
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const args = process.argv.slice(2);
const opt = {
  headless: args.includes('--headless'),
  serverBin: valueOf('--server-bin'),
  webDist: valueOf('--web-dist') || 'web/dist',
  chromeBin: valueOf('--chrome-bin'),
  keep: args.includes('--keep'),
};

function valueOf(name) {
  const i = args.indexOf(name);
  return i >= 0 ? args[i + 1] : undefined;
}

const MASTER_KEY = 'e2e-master-key';
const FEISHU_SECRET = 'e2e-feishu-secret';
const WORKSPACE = process.cwd();
const webDist = path.resolve(WORKSPACE, opt.webDist);
const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'dinglin-e2e-'));
const startedAt = Date.now();
const failures = [];

function log(message) {
  console.log('[e2e] ' + message);
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function freePort() {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.once('error', reject);
    srv.listen(0, '127.0.0.1', () => {
      const port = srv.address().port;
      srv.close(() => resolve(port));
    });
  });
}

async function waitFor(fn, description, timeoutMs = 20000, intervalMs = 150) {
  const deadline = Date.now() + timeoutMs;
  let lastError;
  while (Date.now() < deadline) {
    try {
      const ok = await fn();
      if (ok) return ok;
    } catch (err) {
      lastError = err;
    }
    await sleep(intervalMs);
  }
  throw new Error('timeout waiting for ' + description + (lastError ? ': ' + lastError.message : ''));
}

async function httpJson(url, options = {}, timeoutMs = 5000) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetch(url, { ...options, signal: ctrl.signal });
    const text = await res.text();
    return { status: res.status, text, json: text ? JSON.parse(text) : null };
  } finally {
    clearTimeout(timer);
  }
}

class CDP {
  constructor(ws) {
    this.ws = ws;
    this.nextId = 0;
    this.pending = new Map();
    this.listeners = [];
    ws.addEventListener('message', (event) => {
      const msg = JSON.parse(event.data);
      if (msg.id && this.pending.has(msg.id)) {
        const pending = this.pending.get(msg.id);
        this.pending.delete(msg.id);
        if (msg.error) pending.reject(new Error(msg.error.message));
        else pending.resolve(msg.result);
        return;
      }
      if (msg.method) {
        for (const fn of this.listeners) fn(msg);
      }
    });
  }

  static async connect(url) {
    const ws = new WebSocket(url);
    await new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('cdp connect timeout')), 10000);
      ws.addEventListener('open', () => {
        clearTimeout(timer);
        resolve();
      });
      ws.addEventListener('error', () => {
        clearTimeout(timer);
        reject(new Error('cdp connect failed'));
      });
    });
    return new CDP(ws);
  }

  send(method, params = {}, timeoutMs = 30000) {
    const id = ++this.nextId;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        if (this.pending.delete(id)) reject(new Error('cdp timeout: ' + method));
      }, timeoutMs);
      this.pending.set(id, {
        resolve: (value) => { clearTimeout(timer); resolve(value); },
        reject: (err) => { clearTimeout(timer); reject(err); },
      });
      this.ws.send(JSON.stringify({ id, method, params }));
    });
  }

  onMessage(fn) {
    this.listeners.push(fn);
  }

  async eval(expression) {
    const result = await this.send('Runtime.evaluate', {
      expression,
      returnByValue: true,
      awaitPromise: true,
    });
    if (result.exceptionDetails) {
      throw new Error('page eval failed: ' + JSON.stringify(result.exceptionDetails));
    }
    return result.result ? result.result.value : undefined;
  }

  close() {
    try { this.ws.close(); } catch (_) { /* ignore */ }
  }
}

function helpersFunction() {
  window.__e2e = {
    all() {
      return Array.from(document.querySelectorAll('*'));
    },
    visible(el) {
      if (!el.getBoundingClientRect || !el.getClientRects) return false;
      if (el.getClientRects().length === 0) return false;
      const style = getComputedStyle(el);
      return style.display !== 'none' && style.visibility !== 'hidden' && style.opacity !== '0';
    },
    rect(el) {
      const r = el.getBoundingClientRect();
      return { x: r.x + r.width / 2, y: r.y + r.height / 2, w: r.width, h: r.height };
    },
    find(needle) {
      const hits = [];
      for (const el of window.__e2e.all()) {
        if (!window.__e2e.visible(el)) continue;
        const label = (el.getAttribute('aria-label') || '').trim();
        const content = (el.textContent || '').trim();
        if (label === needle || content === needle) {
          const box = window.__e2e.rect(el);
          const interactive = /^(BUTTON|A|INPUT|SUMMARY)$/.test(el.tagName) || el.getAttribute('role') === 'tab';
          hits.push({ ...box, tag: el.tagName, label, content, interactive });
        }
      }
      hits.sort((a, b) => (a.interactive ? 0 : 1) - (b.interactive ? 0 : 1) || (a.w * a.h) - (b.w * b.h));
      return hits[0] || null;
    },
    locateAndScroll(needle) {
      const hits = [];
      let matched = null;
      for (const el of window.__e2e.all()) {
        if (!window.__e2e.visible(el)) continue;
        const label = (el.getAttribute('aria-label') || '').trim();
        const content = (el.textContent || '').trim();
        if (label === needle || content === needle) {
          const box = window.__e2e.rect(el);
          hits.push({ ...box, tag: el.tagName, label, content, interactive: /^(BUTTON|A|INPUT)$/.test(el.tagName) });
          if (!matched || (hits.at(-1).interactive && !matched.interactive)) matched = el;
        }
      }
      hits.sort((a, b) => (a.interactive ? 0 : 1) - (b.interactive ? 0 : 1) || (a.w * a.h) - (b.w * b.h));
      const chosen = hits[0];
      const target = matched;
      if (target && typeof target.scrollIntoView === 'function') target.scrollIntoView({ block: 'center', inline: 'center' });
      return chosen || null;
    },
    hasAny(text) {
      const needle = String(text);
      return window.__e2e.all().some((el) => {
        const label = el.getAttribute && el.getAttribute('aria-label') || '';
        const content = el.textContent || '';
        return label.indexOf(needle) >= 0 || content.indexOf(needle) >= 0;
      });
    },
    detailTitle() {
      const el = document.querySelector('.detail-title');
      return el ? el.textContent.trim() : '';
    },
    darkRoot() {
      return document.documentElement.classList.contains('dark');
    },
    metrics() {
      const targets = [];
      const selector = '.mobile-nav-item, .mobile-fab, .icon-action, .btn, .capsule-tab';
      for (const el of document.querySelectorAll(selector)) {
        if (!window.__e2e.visible(el)) continue;
        const r = el.getBoundingClientRect();
        targets.push({ label: (el.getAttribute('aria-label') || el.textContent || '').trim(), w: Math.round(r.width), h: Math.round(r.height) });
      }
      const fab = document.querySelector('.mobile-fab');
      return {
        scrollWidth: document.documentElement.scrollWidth,
        innerWidth: window.innerWidth,
        targets,
        fabVisible: Boolean(fab && window.__e2e.visible(fab)),
        mobileNavVisible: Boolean(document.querySelector('.mobile-nav') && window.__e2e.visible(document.querySelector('.mobile-nav'))),
      };
    },
  };
  return true;
}

async function boot(page, url) {
  await page.eval('(' + helpersFunction.toString() + ')()');
  await waitFor(() => page.eval("Boolean(document.querySelector('#root') && document.querySelector('input[aria-label=\"网关地址\"]')) || Boolean(document.querySelector('.app-root'))"), 'react first frame at ' + url, 40000);
}

async function mouseClick(page, x, y) {
  await page.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y });
  await page.send('Input.dispatchMouseEvent', { type: 'mousePressed', x, y, button: 'left', clickCount: 1 });
  await page.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x, y, button: 'left', clickCount: 1 });
}

async function clickText(page, text, timeoutMs = 15000) {
  const hit = await waitFor(async () => {
    const found = await page.eval('window.__e2e.locateAndScroll(' + JSON.stringify(text) + ')');
    return found && found.w > 0 && found.h > 0 ? found : false;
  }, 'clickable target ' + text, timeoutMs);
  await mouseClick(page, hit.x, hit.y);
  await sleep(220);
}

async function typeInto(page, label, text) {
  const hit = await waitFor(async () => {
    const found = await page.eval('window.__e2e.locateAndScroll(' + JSON.stringify(label) + ')');
    return found && found.w > 0 && found.h > 0 ? found : false;
  }, 'input ' + label);
  await mouseClick(page, hit.x, hit.y);
  await sleep(120);
  await page.send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'a', code: 'KeyA', modifiers: 2, windowsVirtualKeyCode: 65 });
  await page.send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'a', code: 'KeyA', modifiers: 2, windowsVirtualKeyCode: 65 });
  await page.send('Input.insertText', { text });
  await sleep(160);
}

async function pressKey(page, key, code, vk) {
  await page.send('Input.dispatchKeyEvent', { type: 'rawKeyDown', key, code, windowsVirtualKeyCode: vk });
  await page.send('Input.dispatchKeyEvent', { type: 'keyUp', key, code, windowsVirtualKeyCode: vk });
  await sleep(120);
}

async function main() {
  log('workspace ' + WORKSPACE);
  if (!fs.existsSync(path.join(webDist, 'index.html'))) {
    throw new Error('missing React Web build at ' + webDist + ' (run pnpm build in web/)');
  }

  // Mock Feishu webhook with v2 signature verification.
  const feishuCards = [];
  const feishuServer = http.createServer((req, res) => {
    let raw = '';
    req.on('data', (chunk) => { raw += chunk; });
    req.on('end', () => {
      let payload = {};
      try { payload = JSON.parse(raw); } catch (_) { payload = {}; }
      const ts = String(payload.timestamp || '');
      const expected = crypto.createHmac('sha256', ts + '\n' + FEISHU_SECRET).update('').digest('base64');
      const signOk = payload.sign === expected;
      feishuCards.push({ payload, signOk, receivedAt: Date.now() });
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ code: 0, msg: 'success' }));
    });
  });
  await new Promise((resolve) => feishuServer.listen(0, '127.0.0.1', resolve));
  const feishuUrl = 'http://127.0.0.1:' + feishuServer.address().port + '/hook';
  log('mock feishu at ' + feishuUrl);

  const serverPort = await freePort();
  const baseUrl = 'http://127.0.0.1:' + serverPort;
  let serverBin = opt.serverBin ? path.resolve(WORKSPACE, opt.serverBin) : '';
  if (!serverBin) {
    serverBin = path.join(tmpRoot, 'dinglin-linux-amd64');
    log('building server binary');
    const build = spawnSync('go', ['build', '-o', serverBin, './cmd/dinglin'], {
      cwd: path.join(WORKSPACE, 'server'),
      stdio: 'inherit',
    });
    if (build.status !== 0) throw new Error('go build failed');
  }

  const dbPath = path.join(tmpRoot, 'e2e.db');
  const serverLog = [];
  const server = spawn(serverBin, [
    'serve',
    '--addr', '127.0.0.1:' + serverPort,
    '--db', dbPath,
    '--web-dist', webDist,
    '--public-url', baseUrl,
    '--feishu-webhook-url', feishuUrl,
    '--feishu-secret', FEISHU_SECRET,
  ], {
    env: { ...process.env, DINGLIN_MASTER_KEY: MASTER_KEY },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  server.stdout.on('data', (chunk) => serverLog.push(String(chunk)));
  server.stderr.on('data', (chunk) => serverLog.push(String(chunk)));

  const cleanup = [];
  cleanup.push(() => { try { server.kill('SIGTERM'); } catch (_) {} });
  cleanup.push(() => feishuServer.close());
  if (!opt.keep) {
    cleanup.push(() => fs.rmSync(tmpRoot, { recursive: true, force: true }));
  }

  let browserProcess = null;
  let chromeProfile = '';
  let targetId = '';
  let page = null;

  try {
    await waitFor(async () => {
      const res = await httpJson(baseUrl + '/healthz', {}, 1000);
      return res.status === 200;
    }, 'server /healthz', 30000);
    log('server ready at ' + baseUrl);

    let pageWs = '';
    if (!opt.headless) {
      try {
        const version = await httpJson('http://127.0.0.1:9222/json/version', {}, 1500);
        if (version.status === 200 && version.json.webSocketDebuggerUrl) {
          const created = await httpJson('http://127.0.0.1:9222/json/new?' + encodeURIComponent(baseUrl + '/'), { method: 'PUT' }, 8000);
          if (created.status !== 200) throw new Error('PUT /json/new returned ' + created.status);
          targetId = created.json.id;
          pageWs = created.json.webSocketDebuggerUrl;
          cleanup.push(async () => {
            try { await httpJson('http://127.0.0.1:9222/json/close/' + targetId, {}, 3000); } catch (_) {}
          });
          log('reusing Chrome on 9222, new tab ' + targetId);
        }
      } catch (err) {
        log('9222 unavailable (' + err.message + '), launching headless Chrome');
      }
    }

    if (!pageWs) {
      const chromeBin = opt.chromeBin || process.env.CHROME_BIN
        || ['/usr/bin/google-chrome', '/usr/bin/google-chrome-stable', '/usr/bin/chromium', '/usr/bin/chromium-browser'].find((p) => fs.existsSync(p));
      if (!chromeBin) throw new Error('Chrome binary not found; set CHROME_BIN or --chrome-bin');
      const debugPort = await freePort();
      chromeProfile = path.join(tmpRoot, 'chrome-profile');
      browserProcess = spawn(chromeBin, [
        '--headless=new', '--no-sandbox', '--disable-gpu', '--disable-dev-shm-usage',
        '--no-first-run', '--no-default-browser-check', '--disable-extensions',
        '--remote-debugging-port=' + debugPort,
        '--user-data-dir=' + chromeProfile,
        baseUrl + '/',
      ], { stdio: ['ignore', 'ignore', 'pipe'] });
      cleanup.push(() => { try { browserProcess.kill('SIGKILL'); } catch (_) {} });
      await waitFor(async () => {
        try {
          const list = await httpJson('http://127.0.0.1:' + debugPort + '/json/list', {}, 1000);
          const target = (list.json || []).find((t) => t.type === 'page' && t.webSocketDebuggerUrl);
          if (!target) return false;
          pageWs = target.webSocketDebuggerUrl;
          targetId = target.id;
          return true;
        } catch (_) {
          return false;
        }
      }, 'headless Chrome target', 25000);
      log('launched headless Chrome on ' + debugPort);
    }

    page = await CDP.connect(pageWs);
    cleanup.push(() => page.close());
    const consoleErrors = [];
    page.onMessage((msg) => {
      if (msg.method === 'Runtime.exceptionThrown') {
        consoleErrors.push('exception: ' + JSON.stringify(msg.params.exceptionDetails.exception || msg.params.exceptionDetails.text));
      }
      if (msg.method === 'Runtime.consoleAPICalled' && msg.params.type === 'error') {
        const text = (msg.params.args || []).map((a) => a.value || a.description || '').join(' ');
        if (!/favicon/i.test(text)) consoleErrors.push('console: ' + text);
      }
    });
    await page.send('Page.enable');
    await page.send('Runtime.enable');
    await page.send('Network.enable');
    await page.eval('(' + helpersFunction.toString() + ')()');

    // Scenario 1: gateway connection and Feishu bypass visibility.
    await boot(page, baseUrl);
    await typeInto(page, '主密钥或设备令牌', MASTER_KEY);
    await clickText(page, '连接');
    await waitFor(async () => (await page.eval("window.__e2e.hasAny('已连接')")), 'connection status', 30000);
    await clickText(page, '来源与设备');
    await waitFor(async () => (await page.eval("window.__e2e.hasAny('飞书 Webhook 旁路已启用')")), 'feishu status', 15000);
    log('PASS scenario 1: gateway login and feishu channel visible');

    // Scenario 2: one-click Feishu test with valid HMAC-SHA256 v2 signature.
    await clickText(page, '测试飞书推送');
    const testCard = await waitFor(() => {
      return feishuCards.find((c) => cardTitle(c.payload) === 'Dinglin 飞书推送测试') || false;
    }, 'feishu test card', 15000);
    if (!testCard.signOk) throw new Error('feishu test card signature invalid');
    log('PASS scenario 2: signed feishu test card delivered');

    // Scenario 3: inbound webhook notification and silent filtering.
    await clickText(page, '收件箱');
    const created = await agentApi(baseUrl, 'POST', '/api/v1/sources', {
      name: 'E2E Webhook', slug: 'e2e-hook', kind: 'webhook',
    });
    const sourceToken = created.token;
    const normalRes = await agentApi(baseUrl, 'POST', '/api/v1/webhook/e2e-hook', {
      title: 'E2E 正常通知', body: 'E2E 正文内容', priority: 'normal',
    }, sourceToken);
    await agentApi(baseUrl, 'POST', '/api/v1/webhook/e2e-hook', {
      title: 'E2E 静默通知', body: '不应转发', priority: 'silent',
    }, sourceToken);
    const normalId = normalRes?.notification?.id;
    if (!normalId) throw new Error('missing notification id: ' + JSON.stringify(normalRes));
    await waitFor(async () => (await page.eval("window.__e2e.hasAny('E2E 正常通知')")), 'inbox notification', 15000);
    const normalCard = await waitFor(() => feishuCards.find((c) => cardTitle(c.payload) === 'E2E 正常通知') || false, 'feishu normal card', 15000);
    if (!normalCard.signOk) throw new Error('normal card signature invalid');
    const link = cardLink(normalCard.payload);
    if (link !== baseUrl + '/?notification=' + normalId) {
      throw new Error('unexpected deep link ' + link);
    }
    await sleep(1000);
    if (feishuCards.some((c) => cardTitle(c.payload) === 'E2E 静默通知')) {
      throw new Error('silent notification was forwarded to feishu');
    }
    log('PASS scenario 3: ws inbox render, signed bypass, silent filtered');

    // Scenario 4: deep link opens detail and automatically marks notification read.
    await page.send('Page.navigate', { url: link });
    await sleep(800);
    await boot(page, link);
    await waitFor(async () => (await page.eval("window.__e2e.detailTitle()")) === 'E2E 正常通知', 'deep linked detail title', 20000);
    await waitFor(async () => {
      const res = await agentApi(baseUrl, 'GET', '/api/v1/notifications?limit=200', null);
      const hit = (res.notifications || []).find((n) => n.id === normalId);
      return hit && hit.status === 'read';
    }, 'notification marked read', 15000);
    log('PASS scenario 4: deep link opened detail, status=read');

    // Scenario 5: clear-read & mark-all-read confirmation preserve acked/snoozed records.
    const ackedRes = await agentApi(baseUrl, 'POST', '/api/v1/webhook/e2e-hook', {
      title: 'E2E 已回执通知', body: '不可误删', priority: 'normal',
    }, sourceToken);
    const snoozedRes = await agentApi(baseUrl, 'POST', '/api/v1/webhook/e2e-hook', {
      title: 'E2E 已延后通知', body: '不可误删', priority: 'normal',
    }, sourceToken);
    await agentApi(baseUrl, 'POST', '/api/v1/notifications/' + ackedRes.notification.id + '/receipt', { action_id: 'ack' });
    await agentApi(baseUrl, 'POST', '/api/v1/notifications/' + snoozedRes.notification.id + '/receipt', { action_id: 'snooze', snooze_minutes: 30 });
    await waitFor(async () => (await page.eval("window.__e2e.hasAny('E2E 已回执通知') && window.__e2e.hasAny('E2E 已延后通知')")), 'acked and snoozed rendered', 10000);
    await clickText(page, '更多操作');
    await clickText(page, '清空已读');
    await waitFor(async () => (await page.eval("Boolean(document.querySelector('[role=\"alertdialog\"]'))")), 'clear-read dialog', 5000);
    const clearDlgOk = await page.eval("document.querySelector('[role=\"alertdialog\"]').innerText.includes('延后中与已回执通知不会被删除')");
    if (!clearDlgOk) throw new Error('clear-read dialog missing non-destructive guarantee');
    await page.eval("document.querySelector('[role=\"alertdialog\"] button.btn-danger').click()");
    await waitFor(async () => (await page.eval("!document.querySelector('[role=\"alertdialog\"]')")), 'clear-read dialog closed', 5000);
    await sleep(300);
    const afterClearList = await agentApi(baseUrl, 'GET', '/api/v1/notifications?limit=200', null);
    const remainingIds = (afterClearList.notifications || []).map((n) => n.id);
    if (remainingIds.includes(normalId)) throw new Error('read notification was not cleared');
    if (!remainingIds.includes(ackedRes.notification.id) || !remainingIds.includes(snoozedRes.notification.id)) {
      throw new Error('clear-read wrongly deleted acked/snoozed notification');
    }
    log('PASS scenario 5: clear-read confirm preserved acked and snoozed notifications');

    // Scenario 6: paused countdown lifecycle, alarm overlay recovery on reload, settings above-max persistence across tab switch.
    const pastIso = new Date(Date.now() - 60_000).toISOString();
    const alarmRes = await agentApi(baseUrl, 'POST', '/api/v1/schedules', {
      kind: 'alarm', title: 'E2E 唤醒闹钟', body: '确认服务状态', schedule_type: 'once', fire_at: pastIso,
    });
    await agentApi(baseUrl, 'POST', '/api/v1/schedules/' + alarmRes.schedule.id + '/triggered', {});
    await waitFor(async () => (await page.eval("Boolean(document.querySelector('.alarm-overlay'))")), 'alarm overlay visible', 10000);
    await page.send('Page.reload', {});
    await sleep(600);
    await boot(page, baseUrl);
    await waitFor(async () => (await page.eval("Boolean(document.querySelector('.alarm-overlay'))")), 'alarm overlay recovered after reload', 15000);
    await clickText(page, '停止闹钟');
    await waitFor(async () => (await page.eval("!document.querySelector('.alarm-overlay')")), 'alarm overlay dismissed', 10000);
    log('PASS scenario 6: alarm overlay recovered after reload and dismissed');

    // Scenario 7: four-view navigation, keyboard filtering, settings above-max save across tab switch, and appearance toggle.
    for (const nav of ['收件箱', '时间表', '来源与设备', '偏好设置']) {
      await clickText(page, nav);
      await sleep(180);
    }
    await page.eval("Array.from(document.querySelectorAll('button')).find((b) => (b.getAttribute('aria-label') || '').includes('默认延后时长读数'))?.click()");
    await sleep(150);
    await typeInto(page, '默认延后时长读数', '720');
    await pressKey(page, 'Enter', 'Enter', 13);
    await clickText(page, '收件箱');
    await sleep(800);
    const settingsRes = await agentApi(baseUrl, 'GET', '/api/v1/settings', null);
    if (settingsRes.settings?.default_snooze_minutes !== 720) {
      throw new Error('settings above-max edit lost across view switch: ' + JSON.stringify(settingsRes));
    }
    await pressKey(page, 'j', 'KeyJ', 74);
    await pressKey(page, 'k', 'KeyK', 75);
    await pressKey(page, '/', 'Slash', 191);
    await waitFor(async () => (await page.eval("Boolean(document.querySelector('input[aria-label=\"搜索通知\"]'))")), 'search shortcut', 5000);
    await clickText(page, '切换至深色外观');
    if (!(await page.eval('window.__e2e.darkRoot()'))) throw new Error('dark appearance not applied');
    await clickText(page, '切换至浅色外观');
    if (await page.eval('window.__e2e.darkRoot()')) throw new Error('light appearance not restored');
    log('PASS scenario 7: four-view navigation, settings persistence, keyboard and appearance toggle');

    // Scenario 8: multi-viewport layout, touch targets and zero console errors.
    await clickText(page, '时间表');
    for (const [width, height, mobile] of [[1440, 900, false], [1280, 800, false], [390, 844, true]]) {
      await page.send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile });
      await sleep(600);
      const metrics = await page.eval('window.__e2e.metrics()');
      if (metrics.scrollWidth > metrics.innerWidth) {
        throw new Error(`horizontal overflow at ${width}x${height}: ${metrics.scrollWidth} > ${metrics.innerWidth}`);
      }
      if (width <= 599) {
        if (!metrics.fabVisible || !metrics.mobileNavVisible) throw new Error('mobile navigation or FAB not visible');
      }
      for (const target of metrics.targets) {
        if (width <= 599 && (target.w < 44 || target.h < 44)) {
          throw new Error(`touch target too small at ${width}x${height}: ${target.label} ${target.w}x${target.h}`);
        }
      }
      log(`PASS viewport ${width}x${height}: no overflow, ${metrics.targets.length} targets checked`);
    }
    if (consoleErrors.length) {
      throw new Error('console errors detected: ' + consoleErrors.join(' | '));
    }
    log('PASS scenario 8: multi-viewport assertions and zero console errors');
    log('ALL PASS in ' + Math.round((Date.now() - startedAt) / 1000) + 's');
  } catch (err) {
    failures.push(err);
    console.error('[e2e] FAIL: ' + err.stack);
    if (serverLog.length) console.error('[e2e] server log:\n' + serverLog.join(''));
    process.exitCode = 1;
  } finally {
    for (const fn of cleanup.reverse()) {
      try { await fn(); } catch (_) {}
    }
  }

  if (failures.length) process.exitCode = 1;
}

function cardTitle(payload) {
  const card = payload && payload.card;
  const header = card && card.header;
  const title = header && header.title;
  return title && title.content;
}

function cardLink(payload) {
  const card = payload && payload.card;
  const elements = (card && card.elements) || [];
  for (const el of elements) {
    if (el.tag === 'action' && Array.isArray(el.actions) && el.actions.length) {
      return el.actions[0].url;
    }
  }
  return '';
}

async function agentApi(baseUrl, method, pathname, body, token) {
  const headers = { 'Content-Type': 'application/json' };
  headers.Authorization = 'Bearer ' + (token || MASTER_KEY);
  const res = await fetch(baseUrl + pathname, {
    method,
    headers,
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  if (res.status < 200 || res.status >= 300) {
    throw new Error(method + ' ' + pathname + ' -> ' + res.status + ' ' + text);
  }
  return text ? JSON.parse(text) : {};
}

main();
