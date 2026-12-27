// What the pointable-ui tests share. Each test file runs in its own process, folder and archive.
//   npm test
// Needs Node 24, playwright-core, Chromium, ffmpeg, ffprobe and ImageMagick.
// CHROME_BIN optionally overrides Playwright's headless Chromium.
const { chromium } = require('playwright-core');
const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
const { test } = require('node:test');
const { pathToFileURL } = require('node:url');

const skill = path.resolve(__dirname, '../skills/pointable-ui');
const references = path.join(skill, 'references');
const cli = path.join(skill, 'scripts/pointable.mjs');
const sandbox = fs.mkdtempDisposableSync(path.join(require('node:os').tmpdir(), 'pointable-ui-'));
process.on('exit', () => {
  process.chdir(__dirname);
  sandbox.remove();
});
process.chdir(sandbox.path);
process.env.POINTABLE_UI_HOME = path.join(sandbox.path, 'store');

const load = (name) => import(pathToFileURL(path.join(skill, 'scripts', name)));
const command = (...args) => execFileSync('node', [cli, ...args], { encoding: 'utf8', stdio: 'pipe' }).trim();
const json = (file) => JSON.parse(fs.readFileSync(file, 'utf8'));
const sample = (input, ...output) => execFileSync('ffmpeg', ['-loglevel', 'error', '-f', 'lavfi', '-i', input, ...output]);
const pixels = (file) => execFileSync('magick', [file, '-depth', '8', 'rgb:-'], { maxBuffer: 1e8 });
const dimensions = (file) => execFileSync('magick', ['identify', '-format', '%wx%h', file], { encoding: 'utf8' });

// Drawn without any graphics driver, so the tests neither use nor wait for the shared card.
const launch = () =>
  chromium.launch({ executablePath: process.env.CHROME_BIN, args: ['--disable-gpu', '--disable-software-rasterizer'] });

// Both devices share one browser, and so one clipboard. Only one copies at a time.
let copying = Promise.resolve();

// A reader on one device. The sheet must work from the file alone, so any request is an error.
async function visit(browser, { phone = false, width = phone ? 360 : 728, height = 800 } = {}) {
  const page = await browser.newPage({
    viewport: { width, height },
    isMobile: phone,
    hasTouch: phone,
    permissions: ['clipboard-read', 'clipboard-write'],
  });
  page.setDefaultTimeout(20000); // A busy machine is not a broken sheet.
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('request', (r) => {
    if (/^https?:/.test(r.url())) errors.push(r.url());
  });
  const find = (target) => (typeof target === 'string' ? page.locator(target) : target);
  const id = () => page.locator('#id').evaluate((b) => b.value);
  // On a phone an image is cropped by holding still first. `rest` is that pause.
  async function drag(from, to, rest = 0) {
    if (!phone) {
      await page.mouse.move(from.x, from.y);
      await page.mouse.down();
      await page.mouse.move(to.x, to.y, { steps: 6 });
      return page.mouse.up();
    }
    const session = await page.context().newCDPSession(page);
    await session.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [from] });
    await page.waitForTimeout(rest);
    await session.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [to] });
    await session.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await session.detach();
  }
  return {
    page,
    phone,
    id,
    drag,
    open: (file) => page.goto(pathToFileURL(file).href),
    tap: (target) => find(target)[phone ? 'tap' : 'click'](),
    mark: (code) => find('[data-code="' + code + '"]')[phone ? 'tap' : 'click'](),
    // In a reply on a phone the note field appears after one tap.
    async write(note) {
      if (await page.isVisible('#addNote')) await page.tap('#addNote');
      await page.fill('#note', note);
    },
    text: (selector) => page.locator(selector).first().innerText(),
    count: (selector) => page.locator(selector).count(),
    async fits() {
      const [page_, view] = await page.evaluate(() => [document.documentElement.scrollWidth, innerWidth]);
      assert.ok(page_ <= view, 'The sheet is ' + page_ + ' px wide on a screen of ' + view);
    },
    async copies(control = '#copy', expected) {
      expected ??= await id();
      assert.ok(expected);
      const turn = copying.then(async () => {
        await page.evaluate(() => navigator.clipboard.writeText('before').catch(() => {}));
        await find(control)[phone ? 'tap' : 'click']();
        await page.waitForFunction(async (text) => (await navigator.clipboard.readText()) === text, expected);
      });
      copying = turn.catch(() => {});
      await turn;
      assert.equal(await page.evaluate(() => getSelection().toString()), '');
      assert.match(await page.textContent('#status'), /^Copied/);
    },
    async close() {
      await page.close();
      assert.deepEqual(errors, []);
    },
  };
}

// Share the browser process within a file. Each visit still gets a fresh context.
let shared;
test.after(async () => (await shared)?.close());

function onBoth(name, work, sizes = {}) {
  test(name, { concurrency: true }, async (t) => {
    const browser = await (shared ??= launch());
    await Promise.all(
      [false, true].map((phone) =>
        t.test(phone ? 'phone' : 'desktop', async (device) => {
          const reader = await visit(browser, { phone, ...sizes[phone ? 'phone' : 'desktop'] });
          device.after(reader.close);
          await work(reader);
        }),
      ),
    );
  });
}

module.exports = { assert, cli, command, dimensions, fs, json, launch, load, onBoth, path, pixels, references, sample, skill, test, visit };
