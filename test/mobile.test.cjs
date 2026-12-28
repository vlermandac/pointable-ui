// Each kind of page on the iPhone app. Switch to it in a reply, read it in full screen,
// switch again and check which page comes back to the chat.
const { assert, fs, launch, path, references, sample, skill, test } = require('./sandbox.cjs');
const { execFileSync } = require('node:child_process');
const { describe } = require('node:test');
const { setTimeout: delay } = require('node:timers/promises');
const { agent, inChat } = require('./host.cjs');
const BAR = 116; // The iPhone app's title bar, which covers the top of a page in full screen.

const example = (kind, n = 0) =>
  JSON.parse([...fs.readFileSync(path.join(references, 'kinds', kind + '.md'), 'utf8').matchAll(/```json\n([\s\S]*?)```/g)][n][1]);
const sampled = (name) => path.join(skill, 'demo/samples', name);
// Relative paths in the examples start at the references folder.
const absolute = (value) =>
  JSON.parse(JSON.stringify(value), (key, v) => (key === 'file' && typeof v === 'string' ? path.resolve(references, v) : v));
// The reader switches to the second page. Give it enough neighbors for arrows or tabs
// without making eight copies of a video, PDF or notebook.
const several = (page, n = 8) => ({
  pages: Array.from({ length: n }, (_, i) =>
    i === 1 ? page : { kind: 'items', title: 'Page ' + (i + 1), items: [{ label: 'Next', ref: 'next' }] },
  ),
});

// A document with pages as tall as a phone, like a PDF made for one.
const paper = (() => {
  const zones = Array.from({ length: 9 }, (_, i) => ({ label: 'Paragraph ' + (i + 1), ref: 'p' + (i + 1), rect: [0.05, 0.04 + i * 0.104, 0.95, 0.12 + i * 0.104] }));
  const draw = zones.map((_, i) => `rectangle 31,${44 + i * 115} 590,${132 + i * 115}`).join(' ');
  execFileSync('magick', ['-size', '621x1105', 'xc:white', '-fill', '#ccd', '-draw', draw, 'paper.png']);
  return { kind: 'image', title: 'Paper', file: path.resolve('paper.png'), zones };
})();
const lots = (n, make) => Array.from({ length: n }, (_, i) => make(i + 1));
const kinds = {
  'long list': () => several({ kind: 'items', title: 'Findings', items: lots(24, (i) => ({ label: 'Finding ' + i, ref: 'f' + i, detail: 'Something to look at.' })) }),
  'long table': () => several({ kind: 'table', title: 'Runs', columns: ['Run', 'Seconds'], keys: lots(60, (i) => 'r' + i), rows: lots(60, (i) => ['Run ' + i, i]) }),
  'long flow': () => several({ kind: 'flow', title: 'Steps', items: lots(16, (i) => ({ label: 'Step ' + i, ref: 's' + i, detail: 'What happens here.' })) }),
  'long chart': () => several({ kind: 'chart', title: 'Times', unit: 's', items: lots(30, (i) => ({ label: 'Stage ' + i, value: i, ref: 'c' + i })) }),
  'long text': () => (fs.writeFileSync('long.md', lots(60, (i) => 'Paragraph ' + i + ' of a long document.').join('\n\n')), several({ kind: 'text', title: 'Notes', file: path.resolve('long.md') })),
  'whole notebook': () => several({ kind: 'notebook', title: 'Transit', file: sampled('transit.ipynb') }),
  'tall picture': () => several({ kind: 'choices', title: 'Cover', options: example('choices').options }),
  'image with parts': () => several(paper),
  'image without parts': () => several({ ...paper, zones: undefined }),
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
  web: () => ({ pages: [example('web')] }),
  'a few pages, as tabs': () => several({ ...example('text'), title: 'Notes' }, 3),
  linked: () => example('layouts', 0),
  versions: () => example('layouts', 1),
  settings: () => example('layouts', 2),
};

let browser;
test.before(async () => (browser = await launch()));
test.after(() => browser.close());

// Node 24's t.waitFor can keep polling a closed page if its timer fires during an async assertion.
async function eventually(check) {
  const deadline = performance.now() + 8000;
  for (;;) {
    try {
      return await check();
    } catch (error) {
      if (error.code !== 'ERR_ASSERTION' || performance.now() >= deadline) throw error;
      await delay(50);
    }
  }
}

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
    const move = (i) => send('touchMove', { x: x + ((u - x) * i) / 8, y: y + ((v - y) * i) / 8 });
    const start = send('touchStart', { x, y });
    // Queue the first movement immediately so a slow round trip cannot turn a swipe into a hold.
    if (rest) {
      await start;
      await page.waitForTimeout(rest);
      await move(1);
    } else await Promise.all([start, move(1)]);
    for (let i = 2; i <= 8; i++) await move(i);
    // Stop the finger before lifting it. Otherwise a tap can just stop the fling.
    await page.waitForTimeout(120);
    await send('touchEnd');
  }
  // Many pages have arrows, a few have tabs. Comparisons have their own tabs.
  const switcher = frame.locator('#next:visible, #tabs button[aria-pressed="false"]:visible, #revisionTabs button[aria-pressed="false"]:visible').first();
  const shown = () =>
    frame.locator('main').evaluate(() => {
      const on = (id) => [...document.querySelectorAll('#' + id + ' [aria-pressed="true"]')].map((b) => b.textContent).join();
      return [document.querySelector('#pageName').textContent, on('tabs'), on('revisionTabs')].join('|');
    });
  const mode = async () => (await log()).modes.at(-1) ?? 'inline';
  const settled = async (name, expected) => {
    await until((l) => l.modes.at(-1) === name);
    await frame.locator('html[data-mode="' + name + '"] #status:not(:empty)').waitFor({ state: 'attached' });
    // A new frame starts on the default page until the agent returns its saved state.
    if (expected !== undefined) await eventually(async () => assert.equal(await shown(), expected));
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
    await switcher.tap();
    assert.equal(await mode(), 'inline', 'Changing page opened full screen');
    const chosen = await shown();
    assert.notEqual(chosen, first, 'The page did not change in the reply');
    await frame.locator('#open:visible, #expand:visible').first().tap();
    await settled('fullscreen', chosen);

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
    if (more > 60) await eventually(async () => assert.ok((await top()) > before, 'A swipe did not scroll'));

    // The switcher stays in reach at the end of the page.
    await frame.locator('main').evaluate(async () => {
      scrollTo(0, 1e6);
      await new Promise(requestAnimationFrame);
      await new Promise(requestAnimationFrame);
    });
    const { y } = await switcher.boundingBox();
    assert.ok(y >= BAR && y < 874, 'The switcher is at ' + y + ' px');
    await switcher.tap();
    const last = await shown();
    assert.notEqual(last, chosen, 'The page did not change in full screen');
    await page.locator('#close').tap();
    await settled('inline', last);
  });

for (const [name, platform] of [['the iPhone app', 'phone'], ['the web app', 'web']])
  test('an image in full screen, ' + name, async (t) => {
    const { frame, page, swipe, settled } = await phone(t, { pages: [paper] }, { platform });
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
  await eventually(async () => assert.equal(await frame.locator('#note').inputValue(), 'Fade this out'));
  await frame.locator('#note').tap();
  await settled('fullscreen');
  await eventually(async () => assert.equal(await frame.locator('#note').inputValue(), 'Fade this out'));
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

test('a portrait video is marked and annotated in the app', async (t) => {
  sample('testsrc=size=360x640:rate=10:duration=2', '-pix_fmt', 'yuv420p', 'portrait.mp4');
  const { frame, page, settled, swipe, until } = await phone(t, { kind: 'video', title: 'Reel', file: path.resolve('portrait.mp4') });
  const seen = async (selector) => {
    const { y, height } = await frame.locator(selector).boundingBox();
    assert.ok(y >= 0 && y + height <= 874, selector + ' is at ' + y + ' px');
  };
  await frame.locator('.strip').waitFor();
  const strip = await frame.locator('.strip').boundingBox();
  await swipe([strip.x + 60, strip.y + 30], [strip.x + 180, strip.y + 30]);
  await until((l) => /0:00\.\d+ – 0:01/.test(l.context));
  // The note is written in full screen, with the same range in hand.
  await frame.locator('#note').tap();
  await settled('fullscreen');
  const summary = () => frame.locator('#summary').innerText();
  await eventually(async () => assert.match(await summary(), / – /));
  await frame.locator('#note').fill('Slower here');
  // Title bar and keyboard leave a phone of this height about 116 to 474 px.
  for (const selector of ['.pane', '#summary', '#note', '#addMark', '#send']) {
    const { y, height } = await frame.locator(selector).boundingBox();
    assert.ok(y >= 116 && y + height <= 474, selector + ' is at ' + y + ' px, ' + height + ' tall, while writing');
  }
  // The picture can be played meanwhile, and the note goes on.
  const video = frame.locator('video');
  await frame.locator('.pane').tap();
  await eventually(async () => assert.ok(await video.evaluate((v) => v.currentTime > 0.5)));
  assert.equal(await frame.locator('#note').evaluate((el) => el === document.activeElement), true);
  assert.equal(await frame.locator('#note').inputValue(), 'Slower here');
  await frame.locator('#note').evaluate((el) => el.blur());
  for (const selector of ['.pane', '.strip', '.dial', '#note', '#send']) await seen(selector);
  const [note, dial] = [await frame.locator('#bubble').boundingBox(), await frame.locator('.dial').boundingBox()];
  assert.ok(dial.y + dial.height <= note.y, 'The note covers the dial: ' + [dial.y + dial.height, note.y]);
  await frame.locator('#addMark').tap();
  // A swipe that starts sideways draws an area.
  const { x, y, width, height } = await frame.locator('.pane').boundingBox();
  assert.ok(height > 240, 'The picture is ' + height + ' px tall');
  await swipe([x + 20, y + 40], [x + width - 30, y + 120]);
  await eventually(async () => assert.match(await summary(), /^Frame \d+ .* area$/));
  await frame.locator('#note').fill('Brighter');
  assert.equal(await frame.locator('#send').innerText(), 'Send 2');
  await frame.locator('#addMark').tap();
  // All the notes go in one message.
  await frame.locator('#sendList', { hasText: 'Send 2 notes' }).tap();
  const { messages } = await until((l) => l.messages.length);
  assert.equal(messages.length, 1);
  assert.match(messages[0], /Slower here[\s\S]*Frame \d+ [\s\S]*Brighter$/);
  await settled('inline');
});

test('a page that full screen cannot keep is announced', async (t) => {
  const { frame, server, settled, shown } = await phone(t, { pages: Array(8).fill(paper) });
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
  const { frame, settled, page } = await phone(t, { pages: [paper] }, {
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
