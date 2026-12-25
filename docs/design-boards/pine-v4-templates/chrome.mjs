// One headless Chrome with one tab, driven over its debug port. Set CHROME if it is not in the default Windows location.
import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { env } from 'node:process';
import { setTimeout as sleep } from 'node:timers/promises';

export async function openChrome() {
  const profile = mkdtempSync(join(tmpdir(), 'everkeep-kit-'));
  const chrome = spawn(env.CHROME ?? 'C:/Program Files/Google/Chrome/Application/chrome.exe',
    ['--headless=new', '--remote-debugging-port=0', `--user-data-dir=${profile}`, '--hide-scrollbars', 'about:blank'], { stdio: 'ignore' });
  const portFile = join(profile, 'DevToolsActivePort');
  for (let i = 0; i < 100 && !existsSync(portFile); i++) await sleep(100);
  await sleep(200);
  const [port] = readFileSync(portFile, 'utf8').split('\n');
  const target = (await (await globalThis.fetch(`http://127.0.0.1:${port}/json`)).json()).find((item) => item.type === 'page');
  const socket = new globalThis.WebSocket(target.webSocketDebuggerUrl);
  await new Promise((done) => socket.addEventListener('open', done));
  let id = 0;
  const waiting = new Map();
  const problems = [];
  let loaded = () => {};
  socket.addEventListener('message', ({ data }) => {
    const message = JSON.parse(data);
    if (message.id) waiting.get(message.id)(message);
    else if (message.method === 'Page.loadEventFired') loaded();
    // Blocked or missing files and content security policy errors.
    else if (message.method === 'Log.entryAdded' && message.params.entry.level === 'error') problems.push(`${message.params.entry.text} ${message.params.entry.url ?? ''}`);
  });
  const call = (method, params = {}) => new Promise((done, fail) => {
    waiting.set(++id, (message) => (message.error ? fail(new Error(`${method}: ${message.error.message}`)) : done(message.result)));
    socket.send(JSON.stringify({ id, method, params }));
    sleep(20000, undefined, { ref: false }).then(() => fail(new Error(`${method} took over 20 s`)));
  });
  const run = async (expression) => {
    const { result, exceptionDetails } = await call('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
    if (exceptionDetails) throw new Error(exceptionDetails.exception.description);
    return result.value;
  };
  for (const domain of ['Page', 'Log', 'DOM', 'CSS']) await call(`${domain}.enable`);
  return {
    call, run, problems,
    size: (width, height, deviceScaleFactor = 1) => call('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor, mobile: false }),
    async open(url) { const done = new Promise((resolve) => { loaded = resolve; }); await call('Page.navigate', { url }); await done; await run('document.fonts.ready.then(() => 1)'); },
    async shot(options = {}) { return globalThis.Buffer.from((await call('Page.captureScreenshot', { format: 'png', ...options })).data, 'base64'); },
    close() { socket.close(); chrome.kill(); },
  };
}
