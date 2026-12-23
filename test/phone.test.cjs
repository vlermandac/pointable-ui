// The same journey on the iPhone app for every kind of page: change page in the reply, open full
// screen, read by swiping, mark with a tap, change page there and go back.
const { assert, fs, launch, path, references, sample, skill, test } = require('./sandbox.cjs');
const { execFileSync } = require('node:child_process');
const { describe } = require('node:test');
const { agent, inChat } = require('./host.cjs');
const BAR = 116; // The iPhone app's title bar, which covers the top of a page in full screen.

const example = (kind, n = 0) =>
  JSON.parse([...fs.readFileSync(path.join(references, 'kinds', kind + '.md'), 'utf8').matchAll(/```json\n([\s\S]*?)```/g)][n][1]);
const sampled = (name) => path.join(skill, 'demo/samples', name);
// Relative paths in the examples start at the references folder.
const absolute = (value) =>
  JSON.parse(JSON.stringify(value), (key, v) => (key === 'file' && typeof v === 'string' ? path.resolve(references, v) : v));
// Enough pages for the arrows, or two for the tabs.
const several = (page, n = 8) => ({ pages: Array.from({ length: n }, (_, i) => ({ ...page, title: page.title + ' ' + (i + 1) })) });

// A document with pages as tall as a phone, like a PDF made for one.
function paper() {
  const zones = Array.from({ length: 9 }, (_, i) => ({ label: 'Paragraph ' + (i + 1), ref: 'p' + (i + 1), rect: [0.05, 0.04 + i * 0.104, 0.95, 0.12 + i * 0.104] }));
  const draw = zones.map((_, i) => `rectangle 31,${44 + i * 115} 590,${132 + i * 115}`).join(' ');
  execFileSync('magick', ['-size', '621x1105', 'xc:white', '-fill', '#ccd', '-draw', draw, 'paper.png']);
  return { kind: 'image', title: 'Paper', file: path.resolve('paper.png'), zones };
}
const lots = (n, make) => Array.from({ length: n }, (_, i) => make(i + 1));
const kinds = {
  'long list': () => several({ kind: 'items', title: 'Findings', items: lots(24, (i) => ({ label: 'Finding ' + i, ref: 'f' + i, detail: 'Something to look at.' })) }),
  'long table': () => several({ kind: 'table', title: 'Runs', columns: ['Run', 'Seconds'], keys: lots(60, (i) => 'r' + i), rows: lots(60, (i) => ['Run ' + i, i]) }),
  'long flow': () => several({ kind: 'flow', title: 'Steps', items: lots(16, (i) => ({ label: 'Step ' + i, ref: 's' + i, detail: 'What happens here.' })) }),
  'long chart': () => several({ kind: 'chart', title: 'Times', unit: 's', items: lots(30, (i) => ({ label: 'Stage ' + i, value: i, ref: 'c' + i })) }),
  'long text': () => (fs.writeFileSync('long.md', lots(60, (i) => 'Paragraph ' + i + ' of a long document.').join('\n\n')), several({ kind: 'text', title: 'Notes', file: path.resolve('long.md') })),
  'whole notebook': () => several({ kind: 'notebook', title: 'Transit', file: sampled('transit.ipynb') }),
  'tall picture': () => several({ kind: 'choices', title: 'Cover', options: example('choices').options }),
  'image with parts': () => several(paper()),
  'image without parts': () => several({ ...paper(), zones: undefined }),
  'wide image': () => several({ kind: 'image', title: 'Slide', file: sampled('atacama.jpg') }),
  pdf: () => several(example('pdf')),
  text: () => several(example('text')),
  notebook: () => several(example('notebook')),
  table: () => several(example('table')),
  chart: () => several(example('chart')),
  items: () => several(example('items')),
  flow: () => several(example('flow')),
  diagram: () => several(example('diagram')),
  guide: () => several(example('guide')),
  explorer: () => several(example('explorer')),
  choices: () => several(example('choices')),
  audio: () => several(example('audio')),
  video: () => several(example('video')),
  web: () => example('web'),
  'a few pages, as tabs': () => several({ ...example('text'), title: 'Notes' }, 3),
  linked: () => example('layouts', 0),
  versions: () => example('layouts', 1),
  settings: () => example('layouts', 2),
};

let browser;
test.before(async () => (browser = await launch()));
test.after(() => browser.close());

async function phone(t, spec, { platform = 'phone', over = true, ...device } = {}) {
  const server = agent();
  await server.wake();
  const sheet = await server.show(absolute(spec));
  const page = await browser.newPage({ viewport: { width: 402, height: 874 }, isMobile: true, hasTouch: true, ...device });
  page.setDefaultTimeout(8000);
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  t.after(async () => {
    server.sleep();
    await page.close();
    assert.deepEqual(errors, []);
  });
  const { frame, until, log } = await inChat(page, server, sheet, { platform, over });
  const touch = await page.context().newCDPSession(page);
  const send = (type, ...touchPoints) => touch.send('Input.dispatchTouchEvent', { type, touchPoints });
  // A finger as it moves on glass, with an optional rest before moving.
  async function swipe([x, y], [u, v], rest = 0) {
    await send('touchStart', { x, y });
    await page.waitForTimeout(rest);
    for (let i = 1; i <= 8; i++) await send('touchMove', { x: x + ((u - x) * i) / 8, y: y + ((v - y) * i) / 8 });
    await send('touchEnd');
    await page.waitForTimeout(350);
  }
  // The switcher takes a different form with many pages, a few, versions and settings.
  const switcher = async () => {
    for (const selector of ['#next', '#tabs button[aria-pressed="false"] >> nth=0', '#revisionTabs button[aria-pressed="false"] >> nth=0'])
      if (await frame.locator(selector).isVisible()) return frame.locator(selector);
  };
  const shown = () =>
    frame.locator('main').evaluate(() => {
      const on = (id) => [...document.querySelectorAll('#' + id + ' [aria-pressed="true"]')].map((b) => b.textContent).join();
      return [document.querySelector('#pageName').textContent, on('tabs'), on('revisionTabs')].join('|');
    });
  const mode = async () => (await log()).modes.at(-1) ?? 'inline';
  const settled = async (name) => {
    await until((l) => l.modes.at(-1) === name);
    await frame.locator('html[data-mode="' + name + '"] #status:not(:empty)').waitFor({ state: 'attached' });
    await page.waitForTimeout(300);
  };
  return { page, server, sheet, frame, until, swipe, switcher, shown, mode, settled };
}

// Whatever is short here can be long in real use, so each kind also comes with enough text to fold.
const words = 'The reader needs to know where these results come from before looking at them. '.repeat(12);
for (const [name, make] of Object.entries({ ...kinds }))
  if (['guide', 'explorer', 'diagram', 'audio', 'video', 'web', 'linked', 'settings', 'wide image', 'a few pages, as tabs'].includes(name))
    kinds[name + ', long'] = () => {
      const spec = make();
      return spec.pages ? { ...spec, pages: spec.pages.map((p) => ({ ...p, context: words })) } : { ...spec, context: words };
    };

describe('on a phone', { concurrency: 10 }, () => {
for (const [name, spec] of Object.entries(kinds))
  test(name, async (t) => {
    const { page, frame, swipe, switcher, shown, mode, settled } = await phone(t, spec());
    const first = await shown();
    // The page changes in the reply itself.
    let control = await switcher();
    if (control) {
      await control.tap();
      await page.waitForTimeout(400);
      assert.equal(await mode(), 'inline', 'Changing page opened full screen');
      assert.notEqual(await shown(), first, 'The page did not change in the reply');
    }
    const chosen = await shown();
    await page.waitForTimeout(400);
    await frame.locator('#open:visible, #expand:visible').first().tap();
    await settled('fullscreen');
    assert.equal(await shown(), chosen, 'Full screen opened another page');

    // Nothing starts behind the title bar.
    const starts = await frame.locator('main').evaluate((main) => {
      const tops = [...main.querySelectorAll('*')].filter((e) => e.checkVisibility() && e.getClientRects().length).map((e) => e.getBoundingClientRect().top);
      return Math.min(...tops);
    });
    assert.ok(starts >= BAR && starts < BAR + 40, 'It starts at ' + starts + ' px');

    // What it shows uses the screen.
    const wide = await frame.locator('main').evaluate((main) => {
      const el = [...main.querySelectorAll('#stage, #data, #media, #linked')].find((e) => e.getClientRects().length);
      return { used: el.getBoundingClientRect().width / main.clientWidth, sideways: document.documentElement.scrollWidth > innerWidth };
    });
    assert.ok(wide.used > 0.97, 'It uses ' + Math.round(wide.used * 100) + ' % of the width');
    assert.ok(!wide.sideways, 'The page is wider than the screen');

    // Reading: a swipe from anywhere on the content marks nothing, and scrolls when there is more.
    const top = () => frame.locator('main').evaluate(() => scrollY);
    const more = await frame.locator('main').evaluate(() => document.documentElement.scrollHeight - innerHeight);
    const before = await top();
    for (const y of [640, 420]) await swipe([200, y], [200, y - 260]);
    assert.ok(await frame.locator('#bubble').isHidden(), 'A swipe marked something');
    if (more > 60) assert.ok((await top()) > before, 'A swipe did not scroll');

    // The switcher stays in reach at the end of the page.
    control = await switcher();
    if (control) {
      await frame.locator('main').evaluate(() => scrollTo(0, 1e6));
      await page.waitForTimeout(1200); // A tap while the page still glides only stops it.
      const { y } = await control.boundingBox();
      assert.ok(y >= BAR && y < 874, 'The switcher is at ' + y + ' px');
      await control.tap();
      await page.waitForTimeout(300);
      assert.notEqual(await shown(), chosen, 'The page did not change in full screen');
    }
    const last = await shown();
    await page.locator('#close').tap();
    await settled('inline');
    assert.equal(await shown(), last, 'The reply went back to another page');
  });

for (const [name, platform] of [['the iPhone app', 'phone'], ['the web app', 'web']])
  test('an image in full screen, ' + name, async (t) => {
    const { frame, page, swipe, settled } = await phone(t, several(paper()), { platform });
    await frame.locator('#open:visible, #expand:visible').first().tap();
    await settled('fullscreen');
    const { x, y, width, height } = await frame.locator('#stage').boundingBox();
    assert.ok(width > 370, 'The image is ' + width + ' px wide');
    const summary = () => frame.locator('#summary').innerText();
    // A sideways swipe marks nothing either.
    await swipe([x + 300, y + 200], [x + 60, y + 205]);
    assert.ok(await frame.locator('#bubble').isHidden());
    await page.touchscreen.tap(x + width / 2, y + height * 0.08);
    assert.equal(await summary(), 'Paragraph 1');
    await frame.locator('#clear').tap();
    // Holding still starts a crop, which then follows the finger in any direction.
    await swipe([x + 60, y + 100], [x + 260, y + 300], 550);
    const [, w, h] = /^Area · (\d+) × (\d+) px$/.exec(await summary()).map(Number);
    assert.ok(Math.abs(w - (200 / width) * 621) < 12 && Math.abs(h - (200 / height) * 1105) < 12, w + ' × ' + h);
    await frame.locator('#clear').tap();
    // What is marked at the end of the page stays above the panel.
    await page.touchscreen.tap(x + width / 2, y + height * 0.9);
    assert.equal(await summary(), 'Paragraph 9');
    await page.waitForTimeout(600);
    const [box, panel] = [await frame.locator('.target[aria-pressed="true"]').boundingBox(), await frame.locator('#bubble').boundingBox()];
    assert.ok(box.y + box.height <= panel.y, 'The panel covers the mark');
  });

// The app keeps its message box above the keyboard, over whatever is being written in a reply.
test('a note is written in full screen, never under the message box', async (t) => {
  const { frame, page, until, settled } = await phone(t, example('audio'));
  const typing = () => frame.locator('main').evaluate(() => document.activeElement.matches('input:not([readonly]), textarea:not([readonly])'));
  await frame.locator('#from').tap();
  assert.ok(!(await typing()), 'The keyboard opened in the reply');
  await frame.getByText('Open full screen to type a time.').waitFor();
  await frame.locator('#mark').tap();
  await until((l) => l.context);
  await frame.locator('#addNote').tap();
  await settled('fullscreen');
  await frame.locator('#note').tap();
  assert.ok(await typing());
  await frame.locator('#note').fill('Fade this out');
  await page.locator('#close').tap();
  await settled('inline');
  // The note is still there, and changing it goes back to full screen.
  assert.equal(await frame.locator('#note').inputValue(), 'Fade this out');
  await frame.locator('#note').tap();
  await settled('fullscreen');
  assert.equal(await frame.locator('#note').inputValue(), 'Fade this out');
  await frame.locator('#send').tap();
  const { messages } = await until((l) => l.messages.length);
  assert.match(messages[0], /Fade this out$/);
  await settled('inline');
});

test('with the agent asleep, a mark in a reply points to the chat', async (t) => {
  const { frame, server, until } = await phone(t, example('audio'));
  server.sleep();
  await frame.locator('#mark').tap();
  await until((l) => l.context);
  await frame.locator('#addNote').waitFor({ state: 'hidden' });
  assert.match(await frame.locator('#bubble #status').innerText(), /Write your request in the chat/);
});

test('a title bar with its own room adds no gap', async (t) => {
  const { frame, settled } = await phone(t, example('audio'), { over: false });
  await frame.locator('#open:visible, #expand:visible').first().tap();
  await settled('fullscreen');
  assert.ok((await frame.locator('#intro').evaluate((e) => e.getBoundingClientRect().top)) < 20);
});

test('audio plays and pauses with its own button', async (t) => {
  const { frame, page } = await phone(t, example('audio'));
  // The player that iOS draws has no visible buttons inside the app.
  assert.ok(await frame.locator('audio').isHidden());
  const listen = frame.locator('#listen');
  const at = () => frame.locator('audio').evaluate((a) => a.currentTime);
  assert.equal(await listen.innerText(), 'Play range');
  await listen.tap();
  await listen.filter({ hasText: 'Pause' }).waitFor();
  await page.waitForTimeout(400);
  await listen.tap();
  await listen.filter({ hasText: 'Play range' }).waitFor();
  const paused = await at();
  assert.ok(paused > 0.1);
  await listen.tap();
  await page.waitForTimeout(150);
  assert.ok((await at()) >= paused, 'It started again from the beginning');
});

test('a frame of a portrait video fills the width', async (t) => {
  sample('testsrc=size=360x640:rate=10:duration=1', '-pix_fmt', 'yuv420p', 'portrait.mp4');
  const { frame, page, settled, swipe } = await phone(t, { kind: 'video', title: 'Reel', file: path.resolve('portrait.mp4') });
  await frame.locator('#open:visible, #expand:visible').first().tap();
  await settled('fullscreen');
  await frame.locator('#captureFrame:enabled').tap();
  await frame.locator('#framePhoto').waitFor();
  await frame.locator('#clear').tap();
  const { x, y, width } = await frame.locator('#stage').boundingBox();
  assert.ok(width > 370, 'The frame is ' + width + ' px wide');
  // “Mark frame” opened it to be cropped, so every drag does.
  await swipe([x + 60, y + 100], [x + 200, y + 260]);
  assert.match(await frame.locator('#summary').innerText(), /Frame/);
  assert.ok(await frame.locator('#box').isVisible());
});

test('a page that full screen cannot keep is announced', async (t) => {
  const { frame, server, settled, shown } = await phone(t, several(paper()));
  const open = frame.locator('#open');
  assert.equal(await open.innerText(), 'Open full screen');
  server.sleep();
  await frame.locator('#next').tap();
  await frame.getByText('Open full screen, from the start').waitFor();
  await frame.locator('#prev').tap();
  await open.filter({ hasNotText: 'from' }).waitFor();
  await frame.locator('#cards').tap();
  await frame.locator('#pages button').nth(4).tap();
  assert.match(await shown(), /^5 /);
  await open.tap();
  await settled('fullscreen');
  assert.match(await shown(), /^1 /);
});

test('full screen on a computer makes a page larger', async (t) => {
  const { frame, settled, page } = await phone(t, several(paper(), 2), {
    platform: 'web', isMobile: false, hasTouch: false, viewport: { width: 1400, height: 1000 },
  });
  const width = async () => (await frame.locator('#stage').boundingBox()).width;
  const before = await width();
  await frame.locator('#expand').click();
  await settled('fullscreen');
  assert.ok((await width()) > before + 40, before + ' → ' + (await width()));
  // With a mouse, a drag still crops at once.
  const { x, y } = await frame.locator('#stage').boundingBox();
  await page.mouse.move(x + 50, y + 50);
  await page.mouse.down();
  await page.mouse.move(x + 200, y + 150, { steps: 4 });
  await page.mouse.up();
  assert.match(await frame.locator('#summary').innerText(), /^Area/);
});
});
