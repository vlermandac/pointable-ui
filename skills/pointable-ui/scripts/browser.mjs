import { spawn } from 'node:child_process';
import { existsSync, globSync, mkdtempSync, rmSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { delimiter, join } from 'node:path';

const installed = ['chromium', 'google-chrome-stable', 'google-chrome', 'brave', 'microsoft-edge-stable'];
function findBrowser() {
  if (process.env.CHROME_BIN) return process.env.CHROME_BIN;
  const tools = join(process.env.T3CODE_HOME ?? join(homedir(), '.t3'), 'tools');
  const cache = join(process.env.XDG_CACHE_HOME ?? join(homedir(), '.cache'), 'ms-playwright');
  const bundled = [tools, join(homedir(), '.t3/tools')].flatMap((dir) =>
    globSync(join(dir, 'chrome-headless-shell/*/*/chrome-headless-shell')).sort(),
  );
  const found =
    bundled.at(-1) ??
    globSync(join(cache, 'chromium*/chrome-*/{headless_shell,chrome-headless-shell,chrome}')).sort().at(-1) ??
    installed.flatMap((name) => process.env.PATH.split(delimiter).map((dir) => join(dir, name))).find(existsSync);
  if (!found) throw Error('No Chromium found. Set CHROME_BIN to one.');
  return found;
}

// A private headless browser over a pipe. No port is opened and the profile is deleted afterwards.
// It has no network, except to capture a page the user asked for.
// Nothing goes through a graphics driver, so a stuck one cannot stop the work. Only a captured site
// may need WebGL, and asks for it.
export async function withBrowser(work, { webgl = false, network = false } = {}) {
  const profile = mkdtempSync(join(tmpdir(), 'pointable-ui-browser-'));
  const child = spawn(
    findBrowser(),
    [
      '--headless', '--disable-gpu', ...(webgl ? [] : ['--disable-software-rasterizer']), '--no-first-run', '--hide-scrollbars', '--mute-audio',
      '--disable-extensions', '--disable-background-networking', '--disable-component-update', '--disable-sync',
      ...(network ? [] : ['--host-resolver-rules=MAP * ~NOTFOUND']), '--force-color-profile=srgb',
      '--remote-debugging-pipe', '--user-data-dir=' + profile, 'about:blank',
    ],
    { stdio: ['ignore', 'ignore', 'ignore', 'pipe', 'pipe'] },
  );
  const waiting = new Map(),
    listeners = new Set();
  let next = 0,
    buffer = '',
    closed;
  const gone = new Promise((done) => {
    child.on('error', (e) => done((closed = e)));
    child.on('exit', () => done((closed ??= Error('The browser closed'))));
  });
  gone.then((e) => waiting.forEach(({ fail }) => fail(e)));
  child.stdio[3].on('error', () => {});
  child.stdio[4].setEncoding('utf8').on('data', (chunk) => {
    // A screenshot can span hundreds of chunks. Only search the new text for message boundaries.
    const parts = chunk.split('\0');
    parts[0] = buffer + parts[0];
    buffer = parts.pop();
    for (const part of parts) {
      const m = JSON.parse(part);
      const call = waiting.get(m.id);
      waiting.delete(m.id);
      if (!call) listeners.forEach((fn) => fn(m));
      else if (m.error) call.fail(Error(m.error.message));
      else call.done(m.result);
    }
  });
  function send(method, params = {}, sessionId) {
    if (closed) return Promise.reject(closed);
    const id = ++next;
    return new Promise((done, fail) => {
      const late = setTimeout(() => {
        waiting.delete(id);
        fail(Error('The browser did not answer in 40 s (' + method + ')'));
      }, 40000);
      const end = (then) => (value) => (clearTimeout(late), then(value));
      waiting.set(id, { done: end(done), fail: end(fail) });
      child.stdio[3].write(JSON.stringify({ id, method, params, sessionId }) + '\0');
    });
  }
  async function open({ width, height = 900, scale = 1, dark = false, touch = width < 600, script }) {
    const { targetId } = await send('Target.createTarget', { url: 'about:blank' });
    const { sessionId } = await send('Target.attachToTarget', { targetId, flatten: true });
    const call = (method, params) => send(method, params, sessionId);
    const errors = [],
      pending = new Set();
    let loaded, quiet;
    const listen = (m) => {
      if (m.sessionId !== sessionId) return;
      const { method, params } = m;
      if (method === 'Runtime.exceptionThrown') {
        const { exception, text } = params.exceptionDetails;
        errors.push((exception?.description ?? text).split('\n')[0]);
      } else if (method === 'Runtime.consoleAPICalled' && params.type === 'error')
        errors.push(params.args.map((a) => a.value ?? a.description).join(' '));
      else if (method === 'Page.loadEventFired') loaded?.();
      else if (method === 'Page.javascriptDialogOpening') call('Page.handleJavaScriptDialog', { accept: false });
      else if (method === 'Network.requestWillBeSent') pending.add(params.requestId);
      else if (/^Network\.loadingF/.test(method)) pending.delete(params.requestId);
      else return;
      quiet = Date.now();
    };
    listeners.add(listen);
    // Only web captures wait for network activity. On a sheet, request events repeat entire data URLs.
    await Promise.all([call('Page.enable'), call('Runtime.enable'), network && call('Network.enable')]);
    await call('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: scale, mobile: touch });
    if (touch) await call('Emulation.setTouchEmulationEnabled', { enabled: true });
    await call('Emulation.setEmulatedMedia', {
      features: [
        { name: 'prefers-color-scheme', value: dark ? 'dark' : 'light' },
        { name: 'prefers-reduced-motion', value: 'reduce' },
      ],
    });
    if (script) await call('Page.addScriptToEvaluateOnNewDocument', { source: script });
    const page = {
      errors,
      async goto(url, calm = 500) {
        const ready = new Promise((done) => (loaded = done));
        const { errorText } = await call('Page.navigate', { url });
        if (errorText) throw Error('Could not open ' + url + ': ' + errorText);
        // Unreferenced, or the command would stay open until the limit passes.
        await Promise.race([ready, new Promise((done) => setTimeout(done, 15000).unref())]);
        // Settled means half a second without requests. A page that polls gets five seconds.
        const limit = Date.now() + 5000;
        quiet = Date.now();
        while (Date.now() < limit && (pending.size || Date.now() - quiet < calm))
          await new Promise((done) => setTimeout(done, 50));
      },
      async evaluate(fn, ...args) {
        const { result, exceptionDetails } = await call('Runtime.evaluate', {
          expression: `(${fn})(...${JSON.stringify(args)})`,
          awaitPromise: true,
          returnByValue: true,
        });
        if (exceptionDetails) throw Error((exceptionDetails.exception?.description ?? exceptionDetails.text).split('\n')[0]);
        return result.value;
      },
      async screenshot(clip, format = 'png') {
        const { data } = await call('Page.captureScreenshot', {
          format,
          quality: format === 'png' ? undefined : 90,
          captureBeyondViewport: true,
          clip: clip && { ...clip, scale: 1 },
        });
        return Buffer.from(data, 'base64');
      },
      async close() {
        listeners.delete(listen);
        await send('Target.closeTarget', { targetId });
      },
    };
    return page;
  }
  try {
    return await work({ open });
  } finally {
    child.kill('SIGKILL');
    await gone;
    rmSync(profile, { recursive: true, force: true, maxRetries: 5 });
  }
}
