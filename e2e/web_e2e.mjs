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
  webDist: valueOf('--web-dist') || 'client/build/web',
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
    try {
      this.ws.close();
    } catch (_) {
      // ignore
    }
  }
}

function helpersFunction() {
  window.__e2e = {
    deepAll() {
      const out = [];
      const walk = (node) => {
        const els = node.querySelectorAll ? node.querySelectorAll('*') : [];
        for (const el of els) {
          out.push(el);
          if (el.shadowRoot) walk(el.shadowRoot);
        }
      };
      walk(document);
      return out;
    },
    rect(el) {
      const r = el.getBoundingClientRect();
      return { x: r.x + r.width / 2, y: r.y + r.height / 2, w: r.width, h: r.height };
    },
    texts(text) {
      const needle = String(text).trim();
      const hits = [];
      for (const el of window.__e2e.deepAll()) {
        const label = (el.getAttribute && (el.getAttribute('aria-label') || el.getAttribute('placeholder') || '')) || '';
        const content = (el.textContent || '').trim();
        if (label === needle || content === needle) {
          const box = window.__e2e.rect(el);
          hits.push({ x: box.x, y: box.y, w: box.w, h: box.h, tag: el.tagName, label, content });
        }
      }
      hits.sort((a, b) => (a.w * a.h) - (b.w * b.h));
      return hits;
    },
    inputs() {
      const out = [];
      for (const el of window.__e2e.deepAll()) {
        const tag = el.tagName ? el.tagName.toLowerCase() : '';
        if (tag === 'input' || tag === 'textarea') {
          const box = window.__e2e.rect(el);
          out.push({
            x: box.x, y: box.y, w: box.w, h: box.h, tag,
            label: el.getAttribute('aria-label') || '',
            placeholder: el.placeholder || '',
            value: el.value || '',
          });
        }
      }
      return out;
    },
    hasAny(text) {
      const needle = String(text);
      return window.__e2e.deepAll().some((el) => {
        const label = (el.getAttribute && (el.getAttribute('aria-label') || '')) || '';
        const content = el.textContent || '';
        return label.indexOf(needle) >= 0 || content.indexOf(needle) >= 0;
      });
    },
    hasFlutter() {
      return window.__e2e.deepAll().some((el) => el.tagName && el.tagName.toLowerCase() === 'flt-glass-pane');
    },
    clickPlaceholder() {
      const el = window.__e2e.deepAll().find((e) => e.tagName && e.tagName.toLowerCase() === 'flt-semantics-placeholder');
      if (!el) return false;
      const box = window.__e2e.rect(el);
      el.click();
      return { x: box.x, y: box.y };
    },
  };
  return true;
}

async function boot(page, baseUrl) {
  await page.eval('(' + helpersFunction.toString() + ')()');
  await waitFor(() => page.eval('window.__e2e && window.__e2e.hasFlutter()'), 'flutter first frame', 40000);
  await waitFor(async () => {
    const hit = await page.eval('window.__e2e.clickPlaceholder()');
    return hit !== false;
  }, 'semantics placeholder', 20000);
  await sleep(400);
  await waitFor(async () => (await page.eval("window.__e2e.texts('设置').length")) > 0, 'app navigation', 20000);
  log('Flutter app ready at ' + baseUrl);
}

async function mouseClick(page, x, y) {
  await page.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y });
  await page.send('Input.dispatchMouseEvent', { type: 'mousePressed', x, y, button: 'left', clickCount: 1 });
  await page.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x, y, button: 'left', clickCount: 1 });
}

async function clickText(page, text, timeoutMs = 15000) {
  const hit = await waitFor(async () => {
    const hits = await page.eval('window.__e2e.texts(' + JSON.stringify(text) + ')');
    return hits && hits.length ? hits[0] : false;
  }, 'clickable text ' + text, timeoutMs);
  await mouseClick(page, hit.x, hit.y);
  await sleep(250);
}

async function typeText(page, text) {
  await page.send('Input.insertText', { text });
  await sleep(150);
}

async function main() {
  log('workspace ' + WORKSPACE);
  if (!fs.existsSync(path.join(webDist, 'index.html'))) {
    throw new Error('missing Flutter Web build at ' + webDist + ' (run flutter build web --release)');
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

  // Server binary and port.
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

    // Reuse an existing 9222 Chrome unless headless was requested.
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
      const chromeBin = process.env.CHROME_BIN || ['/usr/bin/google-chrome', '/usr/bin/google-chrome-stable', '/usr/bin/chromium', '/usr/bin/chromium-browser'].find((p) => fs.existsSync(p));
      if (!chromeBin) throw new Error('Chrome binary not found; set CHROME_BIN');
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

    // Scenario 1: login through the settings UI.
    await boot(page, baseUrl);
    await clickText(page, '设置');
    if (process.env.E2E_DEBUG) {
      await sleep(1500);
      const dump = await page.eval("({url: location.href, inputs: window.__e2e.inputs(), labels: window.__e2e.deepAll().filter(function(e){return e.getAttribute && e.getAttribute('aria-label');}).map(function(e){return e.getAttribute('aria-label');}).slice(0,150), texts: window.__e2e.deepAll().filter(function(e){return e.childElementCount===0;}).map(function(e){return (e.textContent||'').trim();}).filter(Boolean).slice(0,150)})");
      console.log('[e2e] dump ' + JSON.stringify(dump));
    }
    await waitFor(async () => (await page.eval("window.__e2e.inputs().length")) >= 2, 'gateway form');
    const inputs = await page.eval('window.__e2e.inputs()');
    log('login inputs: ' + JSON.stringify(inputs));
    let tokenRect = inputs.find((i) => i.label.indexOf('Master Key') >= 0) || (inputs.length > 1 ? inputs[1] : null);
    if (!tokenRect) throw new Error('token input not found');
    await mouseClick(page, tokenRect.x, tokenRect.y);
    await sleep(250);
    const focusInfo = await page.eval("(function(){var el=document.activeElement;return el?{tag:el.tagName,value:el.value||'',label:el.getAttribute('aria-label')||'',cls:el.className||''}:null;})()");
    log('focused element: ' + JSON.stringify(focusInfo));
    await typeText(page, MASTER_KEY);
    const afterType = await page.eval("(function(){var el=document.activeElement;return el?{tag:el.tagName,value:el.value||''}:null;})()");
    log('after insertText: ' + JSON.stringify(afterType));
    await clickText(page, '连接');
    await waitFor(async () => (await page.eval("window.__e2e.hasAny('已连接')")), 'connection status', 30000);
    await waitFor(async () => (await page.eval("window.__e2e.hasAny('飞书')")), 'feishu channel pill', 15000);
    log('PASS scenario 1: gateway login and feishu channel visible');

    // Scenario 2: settings one-click feishu test.
    await clickText(page, '测试飞书推送');
    const testCard = await waitFor(() => {
      return feishuCards.find((c) => cardTitle(c.payload) === 'Dinglin 飞书推送测试') || false;
    }, 'feishu test card', 15000);
    if (!testCard.signOk) throw new Error('feishu test card signature invalid');
    log('PASS scenario 2: signed feishu test card delivered');
    await clickText(page, '通知');

    // Scenario 3: inbound webhook notification plus silent filtering.
    const created = await agentApi(baseUrl, 'POST', '/api/v1/sources', {
      name: 'E2E Webhook', slug: 'e2e-hook', kind: 'webhook',
    });
    const sourceToken = created.token;
    const normalRes = await agentApi(baseUrl, 'POST', '/api/v1/webhook/e2e-hook', {
      title: 'E2E 正常通知', body: 'E2E 正文内容', priority: 'normal',
    }, sourceToken);
    const silentRes = await agentApi(baseUrl, 'POST', '/api/v1/webhook/e2e-hook', {
      title: 'E2E 静默通知', body: '不应转发', priority: 'silent',
    }, sourceToken);
    const normalId = (normalRes.notification && normalRes.notification.id) || (normalRes.notification && normalRes.notification.ID);
    if (!normalId) throw new Error('missing notification id: ' + JSON.stringify(normalRes));
    await waitFor(async () => (await page.eval("window.__e2e.hasAny('E2E 正常通知')")), 'inbox notification', 15000);
    const normalCard = await waitFor(() => {
      const found = feishuCards.find((c) => cardTitle(c.payload) === 'E2E 正常通知');
      return found || false;
    }, 'feishu normal card', 15000);
    if (!normalCard.signOk) throw new Error('normal card signature invalid');
    const link = cardLink(normalCard.payload);
    if (link !== baseUrl + '/?notification=' + normalId) {
      throw new Error('unexpected deep link ' + link);
    }
    await sleep(1200);
    if (feishuCards.some((c) => cardTitle(c.payload) === 'E2E 静默通知')) {
      throw new Error('silent notification was forwarded to feishu');
    }
    log('PASS scenario 3: ws inbox render, signed bypass, silent filtered');

    // Scenario 4: deep link from feishu card opens the read notification.
    await page.send('Page.navigate', { url: link });
    await sleep(800);
    await boot(page, link);
    if (process.env.E2E_DEBUG) {
      await sleep(1500);
      const dump = await page.eval("({url: location.href, labels: window.__e2e.deepAll().filter(function(e){return e.getAttribute && e.getAttribute('aria-label');}).map(function(e){return e.getAttribute('aria-label');}).slice(0,120), texts: window.__e2e.deepAll().filter(function(e){return e.childElementCount===0;}).map(function(e){return (e.textContent||'').trim();}).filter(Boolean).slice(0,120)})");
      console.log('[e2e] deep dump ' + JSON.stringify(dump));
    }
    await waitFor(async () => (await page.eval("window.__e2e.hasAny('通知详情')")), 'notification inspector', 20000);
    await waitFor(async () => (await page.eval("window.__e2e.hasAny('E2E 正常通知')")), 'deep linked title', 15000);
    const readState = await waitFor(async () => {
      const res = await agentApi(baseUrl, 'GET', '/api/v1/notifications?limit=200', null);
      const list = res.notifications || [];
      const hit = list.find((n) => n.id === normalId);
      if (!hit) return false;
      return hit.status === 'read' ? 'read' : false;
    }, 'notification marked read', 15000);
    log('PASS scenario 4: deep link opened detail, status=' + readState);

    // Scenario 5: viewport navigation regression with zero console errors.
    await page.send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 1, mobile: true });
    await sleep(1000);
    for (const tab of ['调度', '设置', '通知']) {
      await clickText(page, tab);
      await sleep(350);
    }
    await page.send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 800, deviceScaleFactor: 1, mobile: false });
    await sleep(600);
    await clickText(page, '设置');
    await sleep(400);
    if (consoleErrors.length) {
      throw new Error('console errors detected: ' + consoleErrors.join(' | '));
    }
    log('PASS scenario 5: desktop/mobile navigation with zero console errors');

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
