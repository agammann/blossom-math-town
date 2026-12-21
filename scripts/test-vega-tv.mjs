import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const delay = ms => new Promise(resolve => setTimeout(resolve, ms));
const tvUrl = 'http://127.0.0.1:4173/tv.html';
const startupTimeout = 30_000;

async function waitForServer() {
  const deadline = Date.now() + startupTimeout;
  let status;
  while (Date.now() < deadline) {
    try {
      const response = await fetch(tvUrl, { signal: AbortSignal.timeout(2000) });
      if (response.ok) return;
      status = 'HTTP ' + response.status;
    } catch (error) { status = error.cause?.code || error.name; }
    await delay(100);
  }
  throw new Error('Vega HTTP server did not start: ' + status);
}

await waitForServer();
const profile = await mkdtemp(join(tmpdir(), 'vega-chrome-'));
const chrome = spawn(process.argv[2] || 'google-chrome', [
  '--headless', '--no-sandbox', '--disable-gpu', '--no-first-run', '--no-default-browser-check',
  '--user-data-dir=' + profile, '--remote-debugging-address=127.0.0.1', '--remote-debugging-port=0', tvUrl,
], { stdio: ['ignore', 'ignore', 'pipe'] });
const closed = new Promise(resolve => chrome.once('close', resolve));
let launchError;
chrome.on('error', error => { launchError = error.code; });
// Keep startup diagnostics useful without printing profile paths, URLs or raw browser logs.
let reason = '';
chrome.stderr.on('data', chunk => {
  const match = chunk.toString().match(/No usable sandbox|error while loading shared libraries|ProcessSingleton|Address already in use|DevTools remote debugging requires a non-default data directory/i);
  if (match) reason = ' (' + match[0] + ')';
});

async function waitForPage() {
  const deadline = Date.now() + startupTimeout;
  let status = 'waiting for DevToolsActivePort';
  while (Date.now() < deadline) {
    if (launchError) throw new Error('Chrome launch failed: ' + launchError);
    if (chrome.exitCode !== null || chrome.signalCode) {
      throw new Error('Chrome exited during startup: ' + (chrome.signalCode || chrome.exitCode) + reason);
    }
    try {
      // Chrome records its ephemeral debugging port in this profile only.
      const port = parseInt(await readFile(join(profile, 'DevToolsActivePort'), 'utf8'), 10);
      if (port > 0 && port <= 65535) {
        const response = await fetch(`http://127.0.0.1:${port}/json/list`, { signal: AbortSignal.timeout(2000) });
        status = 'DevTools /json/list HTTP ' + response.status;
        if (response.ok) {
          const page = (await response.json()).find(target => target.type === 'page' && target.url === tvUrl);
          if (page?.webSocketDebuggerUrl) return page.webSocketDebuggerUrl;
          status = 'DevTools ready, TV page not found';
        }
      }
    } catch (error) {
      if (error.code !== 'ENOENT') status = error.cause?.code || error.code || error.name;
    }
    await delay(100);
  }
  throw new Error('Chrome startup timed out after 30s: ' + status + reason);
}

let socket;
let nextId = 0;
const pending = new Map();
function onMessage(event) {
  const data = JSON.parse(event.data);
  if (!data.id) return;
  const entry = pending.get(data.id);
  if (!entry) return;
  pending.delete(data.id);
  clearTimeout(entry.timer);
  if (data.error) entry.reject(new Error(data.error.message)); else entry.resolve(data.result);
}
function send(method, params = {}) {
  return new Promise((resolve, reject) => {
    const id = ++nextId;
    const timer = setTimeout(() => { pending.delete(id); reject(new Error('CDP timeout: ' + method)); }, 10000);
    pending.set(id, { resolve, reject, timer });
    socket.send(JSON.stringify({ id, method, params }));
  });
}
async function evaluate(expression) {
  const result = await send('Runtime.evaluate', { expression, returnByValue: true });
  if (result.exceptionDetails) throw new Error(result.exceptionDetails.text);
  return result.result.value;
}
async function waitFor(expression) {
  for (let i = 0; i < 100; i++) {
    if (await evaluate(expression)) return;
    await delay(100);
  }
  throw new Error('Timed out waiting for ' + expression);
}
async function key(key, code, keyCode) {
  const common = { key, code, windowsVirtualKeyCode: keyCode, nativeVirtualKeyCode: keyCode };
  await send('Input.dispatchKeyEvent', { type: 'keyDown', ...common, ...(key === 'Enter' ? { text: '\r', unmodifiedText: '\r' } : {}) });
  await send('Input.dispatchKeyEvent', { type: 'keyUp', ...common });
}
try {
  socket = new WebSocket(await waitForPage());
  await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('DevTools WebSocket open timed out')), 10_000);
    socket.onopen = () => { clearTimeout(timer); resolve(); };
    socket.onerror = () => { clearTimeout(timer); reject(new Error('DevTools WebSocket connection failed')); };
  });
  socket.onmessage = onMessage;
  await send('Page.bringToFront');
  await waitFor("document.querySelectorAll('.destination').length === 10");
  await delay(500);
  assert.equal(await evaluate("document.documentElement.dataset.tv"), 'true');
  await evaluate("document.querySelector('#open-count').focus()");
  await key('ArrowRight', 'ArrowRight', 39);
  assert.equal(await evaluate("document.activeElement !== document.querySelector('#open-count') && document.activeElement.tagName === 'BUTTON'"), true, 'ArrowRight should move focus');
  await evaluate("document.querySelector('#open-count').focus()");
  await key('Enter', 'Enter', 13);
  await waitFor("location.hash === '#count' && !!document.querySelector('#practice-tab')");
  await key('Escape', 'Escape', 27);
  await waitFor("location.hash === '' && document.querySelectorAll('.destination').length === 10");
  console.log('Vega browser smoke passed: town, arrow focus, Select and Back.');
} finally {
  socket?.close();
  chrome.kill();
  const forceKill = setTimeout(() => chrome.kill('SIGKILL'), 5000);
  await closed;
  clearTimeout(forceKill);
  await rm(profile, { recursive: true, force: true, maxRetries: 5 });
}
