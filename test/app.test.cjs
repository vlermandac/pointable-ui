// The sheet inside T3: what reaches the agent, on the web app and on the iPhone app, awake or asleep.
const { assert, dimensions, launch, load, fs, path, references, sample, test } = require('./sandbox.cjs');
const { execFileSync } = require('node:child_process');
const { describe } = require('node:test');
const { agent, inChat } = require('./host.cjs');

const data = (name) => path.join(references, 'data', name);
const items = (n) => Array.from({ length: n }, (_, i) => ({ label: 'Finding ' + (i + 1), ref: 'file-' + (i + 1) + '.md:4', detail: 'Something to look at.' }));
const short = { pages: [{ kind: 'items', title: 'Review', actions: ['Fix it', 'Leave it'], items: items(3) }] };
const long = { pages: [{ kind: 'items', title: 'Long review', items: items(16) }] };
const cover = {
  pages: [{ kind: 'choices', title: 'Cover', options: [{ label: 'Night', file: data('cover-1.webp') }, { label: 'Dawn', file: data('cover-2.webp') }] }],
};

let browser;
test.before(async () => {
  browser = await launch();
});
test.after(() => browser.close());

// Waits until the server has written these words down for one showing.
async function saved({ result }, ...words) {
  const [revision, view] = result.structuredContent.view.split('-');
  const file = path.join(process.env.POINTABLE_UI_HOME, revision, 'view-' + view + '.json');
  for (let i = 0; i < 300; i++) {
    const text = fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : '';
    if (words.every((word) => text.includes(word))) return;
    await new Promise((ok) => setTimeout(ok, 50));
  }
  throw Error('Never saved: ' + words);
}
const devices = {
  desktop: { platform: 'web', viewport: { width: 760, height: 900 } },
  'web on a phone': { platform: 'web', viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true },
  'iPhone app': { platform: 'phone', viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true },
};
async function chat(t, device, spec) {
  const { platform, ...options } = devices[device];
  const server = agent();
  await server.wake();
  const sheet = await server.show(spec);
  const page = await browser.newPage(options);
  page.setDefaultTimeout(20000);
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  t.after(async () => {
    server.sleep();
    await page.close();
    assert.deepEqual(errors, []);
  });
  const { frame, ...rest } = await inChat(page, server, sheet, { platform });
  const find = (target) => (typeof target === 'string' ? frame.locator(target) : target);
  const tap = (target) => find(target)[options.hasTouch ? 'tap' : 'click']();
  return {
    ...rest,
    page,
    server,
    sheet,
    frame,
    tap,
    mark: (code) => tap('[data-code="' + code + '"]'),
    text: (selector) => frame.locator(selector).first().innerText(),
    async write(note) {
      if (await frame.locator('#addNote').isVisible()) await tap('#addNote');
      await frame.locator('#note').fill(note);
    },
    // A reply that scrolls out of sight loses its page.
    async reload() {
      await page.evaluate(() => (document.querySelector('iframe').srcdoc += ' '));
      await frame.locator('#status:not(:empty)').waitFor({ state: 'attached' });
    },
    height: () => page.evaluate(() => document.querySelector('iframe').clientHeight),
    mode: () => page.evaluate(() => hostLog.modes.at(-1)),
  };
}
const each = (name, list, work) =>
  test(name, { concurrency: true }, (t) => Promise.all(list.map((device) => t.test(device, (inner) => work(inner, device)))));
const all = Object.keys(devices);

describe('the sheet inside T3', { concurrency: 3 }, () => {
each('a tap reaches the agent with the next message', all, async (t, device) => {
  const { mark, text, until, log, sheet, tap, write, frame } = await chat(t, device, short);
  await mark('2');
  const { context } = await until((l) => l.context);
  assert.match(context, new RegExp('The user marked this in the sheet “Review”:\\n- ' + sheet.revision + '-1\\.2 · Finding 2\\n'));
  assert.match(await text('#bubble #status'), /^The agent sees what is marked here\. Write your request/);
  // Nothing to copy, and no ID to read.
  assert.ok(await frame.locator('#copy').isHidden());
  // Removing the mark removes it from the agent too.
  await tap('#clear');
  await until((l) => l.context === null);
  await mark('3');
  await write('Too long');
  await until((l) => /1\.3 · Finding 3\n {2}Note: Too long/.test(l.context));
  await tap('#send');
  const { messages, beside } = await until((l) => l.messages.length);
  assert.equal(messages[0], '> Finding 3 (' + sheet.revision + '-1.3)\n\nToo long');
  assert.equal(beside[0], null, 'The agent reads the note once');
  await until((l) => l.context === null);
  assert.equal((await log()).errors.length, 0);
});

test('a long title and cell leave room for the note and the exact mark', async (t) => {
  const title = 'a'.repeat(119) + '👩‍💻'.repeat(2500);
  const value = 'b'.repeat(119) + 'e\u0301'.repeat(6000);
  const table = { kind: 'table', title, columns: ['Detail'], rows: [[value]], evidence: 'simulated' };
  const { mark, write, tap, until, frame, sheet, server, reload, page } = await chat(t, 'desktop', { pages: [table, short.pages[0]] });
  const id = sheet.revision + '-1.A1';
  const note = '  Check this.\nKeep the spaces.  ';
  await mark('A1');
  await write(note);
  const { context } = await until((l) => l.context?.includes(note));
  assert.ok(context.length < 600 && context.isWellFormed());
  assert.ok(context.includes(id + ' · ' + 'a'.repeat(119) + '… · Simulated · Detail · ' + 'b'.repeat(119) + '…'));
  assert.deepEqual(JSON.parse((await server.call('inspect', { id })).content[0].text).values, [[value]]);
  await saved(sheet, value, 'Keep the spaces.');
  await reload();
  await frame.locator('[data-code=A1][aria-pressed=true]').waitFor();
  assert.equal(await frame.locator('#summary').textContent(), 'Detail\n' + value);
  assert.equal(await frame.locator('#note').inputValue(), note);
  await page.evaluate(() => (window.hostDeclines = true));
  await tap('#send');
  await frame.getByText('Not sent. Your notes are still here.').waitFor();
  await until((l) => l.context === context);
  await page.evaluate(() => (window.hostDeclines = false));
  await tap('#send');
  const { messages, beside } = await until((l) => l.messages.length);
  assert.ok(messages[0].length < 350 && messages[0].isWellFormed());
  assert.ok(messages[0].endsWith('… (' + id + ')\n\n' + note));
  assert.deepEqual(beside, [null]);
});

test('notes take priority over previews and can still be sent beyond the context limit', async (t) => {
  const { mark, write, tap, until, sheet, frame } = await chat(t, 'desktop', short);
  const id = sheet.revision + '-1.';
  const first = '🪴'.repeat(3000);
  const prefix = id + '2\n' + first + '\n' + id + '1\n';
  const second = 'x'.repeat(12000 - prefix.length);
  await mark('2');
  await write(first);
  await tap('#addMark');
  await mark('1');
  await write(second);
  const { context } = await until((l) => l.context?.includes(second));
  assert.equal(context, prefix + second);
  const longer = second + 'y';
  await write(longer);
  const { context: warning } = await until((l) => l.context?.includes('Notes omitted'));
  assert.ok(warning.includes(id + '2 ' + id + '1') && !warning.includes(first));
  await frame.getByText(/context limit.*Send/).waitFor();
  await tap('#sendList');
  const { messages, beside } = await until((l) => l.messages.length);
  assert.deepEqual(messages, ['> Finding 2 (' + id + '2)\n\n' + first + '\n\n> Finding 1 (' + id + '1)\n\n' + longer]);
  assert.deepEqual(beside, [null]);
});

each('the bubble opens where it can be seen', ['desktop', 'web on a phone'], async (t, device) => {
  const { page, frame, mark, write, tap } = await chat(t, device, long);
  // T3 writes messages over the end of the chat.
  await page.addStyleTag({ content: '#chat { padding-bottom: 160px } #composer { position: fixed; inset: auto 0 0; height: 110px }' });
  const at = async (selector) => {
    const { y, height } = await frame.locator(selector).first().boundingBox();
    return { top: y, bottom: y + height };
  };
  const screen = page.viewportSize().height;
  async function tapAt(code, y) {
    const { top } = await at('[data-code="' + code + '"]');
    await page.evaluate((by) => scrollBy(0, by), top - y);
    await mark(code);
    await page.waitForTimeout(80);
    return [await at('[data-code="' + code + '"]'), await at('#bubble')];
  }
  let [line, bubble] = await tapAt('5', 250);
  assert.ok(bubble.top >= line.bottom && bubble.top < line.bottom + 20);
  await tap('#clear');
  [line, bubble] = await tapAt('13', screen - 190);
  assert.ok(bubble.bottom <= line.top && bubble.top > 50, JSON.stringify([line, bubble]));
  // It keeps its side while a note grows.
  await write('One line.\nAnother.\nAnd one more.');
  bubble = await at('#bubble');
  assert.ok(bubble.bottom <= line.top + 1 && bubble.bottom > line.top - 20);
});

each('one tap per item, then one message', all, async (t, device) => {
  const { tap, mark, until, text, sheet, frame } = await chat(t, device, short);
  await mark('1');
  assert.deepEqual(await frame.locator('#quick button').allInnerTexts(), ['Fix it', 'Leave it']);
  await tap('#quick button:first-child');
  await mark('2');
  await tap('#quick button:last-child');
  await until((l) => /1\.1.*\n {2}Note: Fix it\n.*1\.2.*\n {2}Note: Leave it/.test(l.context));
  assert.equal(await text('#sendList'), 'Send 2 notes');
  await tap('#sendList');
  const { messages } = await until((l) => l.messages.length);
  assert.equal(messages.length, 1);
  assert.match(messages[0], new RegExp('Finding 1 \\(' + sheet.revision + '-1\\.1\\)\\n\\nFix it\\n\\n> Finding 2'));
});

each('choosing an image is one message', all, async (t, device) => {
  const { tap, mark, until, sheet } = await chat(t, device, cover);
  await mark('2');
  await tap('#quick button');
  const { messages } = await until((l) => l.messages.length);
  assert.equal(messages[0], '> Dawn (' + sheet.revision + '-1.2)\n\nI choose this one');
});

each('marks survive a reload while the agent is awake', all, async (t, device) => {
  const { page, frame, mark, write, until, reload } = await chat(t, device, short);
  await mark('2');
  await write('Keep me');
  const { updates } = await until((l) => /Keep me/.test(l.context));
  await reload();
  await frame.locator('[data-code="2"][aria-pressed="true"]').waitFor();
  assert.equal(await frame.locator('#note').inputValue(), 'Keep me');
  // The agent already has them.
  await page.waitForTimeout(400);
  assert.equal((await until(() => true)).updates, updates);
});

test('marks from before a reload wait for the agent to wake up', async (t) => {
  const { server, sheet, mark, write, tap, until, reload, frame } = await chat(t, 'desktop', short);
  await mark('1');
  await write('First');
  await tap('#addMark');
  await saved(sheet, 'First');
  server.sleep();
  await reload();
  await mark('2');
  await write('Second');
  await until((l) => /Second/.test(l.context) && !/First/.test(l.context));
  await tap('#addMark');
  await server.wake();
  await mark('3');
  await until((l) => /First[^]*Second[^]*Finding 3/.test(l.context));
  assert.deepEqual(await frame.locator('#list q').allInnerTexts(), ['First', 'Second']);
  // What was being marked stays open.
  assert.equal(await frame.locator('#summary').innerText(), 'Finding 3');
  await saved(sheet, 'First', 'Second', 'Finding 3');
});

test('a tap before the saved marks arrive loses neither', async (t) => {
  const { mark, write, tap, until, reload, sheet, page } = await chat(t, 'desktop', short);
  await mark('1');
  await write('First');
  await tap('#addMark');
  await saved(sheet, 'First');
  await page.evaluate(() => (window.hostSlow = 700));
  await reload();
  await mark('2');
  await until((l) => /First[^]*Finding 2/.test(l.context));
  await saved(sheet, 'First', 'Finding 2');
});

test('showing the same sheet again starts without marks', async (t) => {
  const { server, sheet, mark, until, page } = await chat(t, 'desktop', short);
  await mark('2');
  await until((l) => l.context);
  const again = await server.show({ revision: sheet.revision });
  assert.equal(again.revision, sheet.revision);
  const other = await browser.newPage(devices.desktop);
  t.after(() => other.close());
  const { frame } = await inChat(other, server, again);
  await page.waitForTimeout(200);
  assert.equal(await frame.locator('[aria-pressed="true"]').count(), 0);
});

test('a long sheet waits closed on the iPhone app', async (t) => {
  const { tap, mark, until, height, mode, text, frame, page } = await chat(t, 'iPhone app', long);
  assert.equal(await height(), 420);
  assert.equal(await text('#open'), 'Open full screen');
  await tap('#open');
  await until((l) => l.modes.length);
  assert.equal(await mode(), 'fullscreen');
  await frame.locator('[data-code="16"]').scrollIntoViewIfNeeded();
  await mark('16');
  assert.match(await text('#bubble #status'), /Send a note, or go back/);
  // What was tapped stays above the panel.
  await page.waitForTimeout(500);
  const target = await frame.locator('[data-code="16"]').boundingBox();
  const panel = await frame.locator('#bubble').boundingBox();
  assert.ok(target.y + target.height <= panel.y, 'The panel covers what was tapped');
  assert.ok(Math.abs(panel.y + panel.height - (844 - 34)) < 2);
  await tap('#addMark');
  await mark('15');
  await tap('#addMark');
  assert.match(await text('#tally'), /2 marked/);
  await tap('#tally');
  assert.equal(await frame.locator('#list li').count(), 2);
  await tap(page.locator('#close'));
  await until((l) => l.modes.at(-1) === 'inline');
  await frame.locator('#open').filter({ hasText: 'Open full screen · 2 marked' }).waitFor();
  assert.match((await until((l) => l.context)).context, /1\.16 · Finding 16\n.*1\.15/);
});

test('the iPhone app with the agent asleep', async (t) => {
  const { tap, mark, until, text, server, frame, page, write } = await chat(t, 'iPhone app', short);
  server.sleep();
  await mark('1');
  await until((l) => /Finding 1/.test(l.context));
  // Full screen opens another copy, which cannot ask for the marks.
  await tap('#expand');
  await frame.getByText('Full screen starts without these marks. Tap again to open it.').waitFor();
  await tap('#expand');
  await until((l) => l.modes.at(-1) === 'fullscreen');
  await mark('3');
  await until((l) => /Finding 3/.test(l.context));
  await write('Shorter, please');
  await tap('#send');
  const { messages } = await until((l) => l.messages.length);
  assert.match(messages[0], /Finding 3 .*\n\nShorter, please$/);
  // The answer appears in the chat, so the sheet goes back to it.
  await until((l) => l.modes.at(-1) === 'inline');
  await page.waitForTimeout(400);
  assert.equal((await until(() => true)).context, null);
});

test('the iPhone app says when marks could not be kept', async (t) => {
  const { tap, mark, frame, page } = await chat(t, 'iPhone app', short);
  await page.evaluate(() => (window.hostToolFails = true));
  await mark('1');
  await tap('#expand');
  await frame.getByText('Full screen starts without these marks. Tap again to open it.').waitFor();
});

test('a mark made right before closing is not lost', async (t) => {
  const { tap, mark, until, page } = await chat(t, 'iPhone app', long);
  await tap('#open');
  await until((l) => l.modes.length);
  await mark('2');
  await page.evaluate(() => document.querySelector('#close').click());
  await until((l) => l.modes.at(-1) === 'inline');
  assert.match((await until((l) => l.context)).context, /Finding 2/);
});

each('one tap opens full screen, also right after scrolling the chat', ['desktop', 'web on a phone'], async (t, device) => {
  const { tap, mark, mode, until, page, frame } = await chat(t, device, short);
  const waiting = frame.locator('#expand[aria-busy="true"]');
  await tap(page.locator('#before'));
  await tap('#expand');
  await waiting.waitFor();
  // Doing something else calls it off.
  await mark('1');
  await waiting.waitFor({ state: 'detached' });
  await page.waitForTimeout(5500);
  assert.equal(await mode(), undefined);
  await tap(page.locator('#before'));
  await tap('#expand');
  await until((l) => l.modes.at(-1) === 'fullscreen');
  assert.equal(await waiting.count(), 0);
});

each('T3 can say no', ['desktop', 'iPhone app'], async (t, device) => {
  const { tap, mark, write, until, page, frame } = await chat(t, device, short);
  await page.evaluate(() => (window.hostBusy = true));
  await tap('#expand');
  await frame.getByText('Tap full screen once more.').waitFor();
  await page.evaluate(() => (window.hostBusy = false));
  await tap('#expand');
  await until((l) => l.modes.at(-1) === 'fullscreen');
  assert.ok(await frame.getByText('Tap full screen once more.').isHidden());
  await page.evaluate(() => (window.hostDeclines = true));
  await mark('2');
  await write('Change it');
  await tap('#send');
  await frame.getByText('Not sent. Your notes are still here.').waitFor();
  assert.equal(await frame.locator('#note').inputValue(), 'Change it');
  await until((l) => /Change it/.test(l.context));
  // Without a way to share, the ID can still be copied.
  await page.evaluate(() => (window.hostDeaf = true));
  await mark('3');
  await frame.getByText('Could not share this. Copy the ID and paste it in the chat.').waitFor();
  assert.ok(await frame.locator('#copy').isVisible());
});

const page = async (server) => (await server.rpc('resources/read', { uri: 'ui://marks/sheet' })).contents[0].text;
test('queued sheets share viewer code and keep their escaped data', async (t) => {
  const server = agent({ name: 'codex' });
  t.after(server.sleep);
  await server.wake();
  const title = 'Café 🎶 </script> = $& /*sheets*/';
  const chart = { kind: 'chart', title, columns: ['Name', 'Count'], rows: [['A', 2], ['B', 3]] };
  const a = await server.show({ pages: [chart] });
  assert.doesNotMatch(a.html, /function renderDiagram/);
  const b = await server.show({ file: path.join(references, 'diagram.json') });
  const c = await server.show({ revision: a.revision });
  for (const html of [b.html, c.html, await page(server)]) {
    assert.equal(html.match(/function renderChart\(/g).length, 1);
    assert.equal(html.match(/function renderDiagram\(/g).length, 1);
    assert.ok(!html.includes(title));
    const data = /\nconnect\((\[.*\])\);/.exec(html)[1];
    assert.ok(!/[<=]/.test(data));
    const sheets = JSON.parse(data);
    assert.deepEqual(sheets.map((s) => s.revision).sort(), [a.revision, b.revision].sort());
    assert.equal(sheets.find((s) => s.revision === a.revision).sheets[0].title, title);
  }
});

test('the app limit counts UTF-8 bytes after escaping, including the viewer', async (t) => {
  const server = agent();
  t.after(server.sleep);
  await server.wake();
  const spec = (n) => ({ pages: [{ kind: 'items', title: 'Size', items: [{ label: 'One', detail: '🎶<=é' + 'x'.repeat(n) }] }] });
  const limit = Math.floor(4.8 * 1024 * 1024);
  const room = limit - Buffer.byteLength((await server.show(spec(0))).html);
  const exact = await server.show(spec(room));
  assert.ok(exact.revision);
  assert.equal(Buffer.byteLength(exact.html), limit);
  const over = await server.call('show', spec(room + 1));
  assert.equal(over.structuredContent, undefined);
  assert.match(over.content[0].text, /too large to show/);
});

for (const order of ['in order', 'the other way around'])
  test('two quick calls each open their own sheet, read ' + order, async (t) => {
    const server = agent();
    t.after(server.sleep);
    await server.wake();
    const [a, b] = await Promise.all([server.call('show', short), server.call('show', cover)]);
    const shown = [[a, 'Review'], [b, 'Cover']];
    if (order !== 'in order') shown.reverse();
    for (const [result, code] of shown) {
      const tab = await browser.newPage(devices.desktop);
      tab.setDefaultTimeout(20000);
      t.after(() => tab.close());
      const { frame, until } = await inChat(tab, server, { result, html: await page(server) });
      await frame.locator('#question').filter({ hasText: code }).waitFor();
      await frame.locator('[data-code="1"]').click();
      await until((l) => l.context?.includes(result.structuredContent.revision + '-1.1'));
    }
  });

test('two large sheets do not push each other out', async (t) => {
  const server = agent();
  t.after(server.sleep);
  await server.wake();
  const noise = (name) => {
    execFileSync('magick', ['-size', '1800x1800', 'xc:gray', '+noise', 'Random', '-quality', '95', name + '.jpg']);
    return { kind: 'image', title: name, file: name + '.jpg' };
  };
  const show = (p) => server.call('show', { pages: [p] });
  const [one, two] = [noise('One'), noise('Two')];
  const a = await show(one);
  const later = show(two);
  const first = await page(server);
  assert.ok(first.includes('"' + a.structuredContent.revision + '"'));
  const b = await later;
  const second = await page(server);
  assert.ok(second.includes('"' + b.structuredContent.revision + '"'));
  for (const html of [first, second]) assert.ok(html.length > 2.5e6 && html.length < 5 * 1024 * 1024, String(html.length));
});

// T3 keeps a copy of the page with every reply, and a phone has to load it.
test('a page leaves out what was shown long before', async (t) => {
  // The clock of this server runs a hundred times faster.
  const clock = 'const { now } = Date; Date.now = () => now() * 100';
  const server = agent({ node: ['--import', 'data:text/javascript,' + encodeURIComponent(clock)] });
  t.after(server.sleep);
  await server.wake();
  const before = await server.show(cover);
  await new Promise((ok) => setTimeout(ok, 300));
  const { revision, html } = await server.show(short);
  assert.ok(html.includes('"' + revision + '"'));
  assert.ok(!html.includes('"' + before.revision + '"'));
  // Codex also reads after a call that failed.
  assert.equal(await page(server), html);
});

test('another sheet never takes the place of a missing one', async (t) => {
  const server = agent();
  t.after(server.sleep);
  await server.wake();
  await server.call('show', short);
  const html = await page(server);
  for (const [result, message] of [
    [{ isError: true, content: [] }, 'This sheet could not be built.'],
    [{ content: [{ type: 'text', text: 'Built' }] }, 'This sheet is too large to show here.'],
    [{ content: [], structuredContent: { revision: 'M12345', view: 'M12345-00000000' } }, 'This sheet did not load. Ask to see M12345 again.'],
  ]) {
    const tab = await browser.newPage(devices.desktop);
    tab.setDefaultTimeout(20000);
    t.after(() => tab.close());
    const { frame } = await inChat(tab, server, { result, html }, { ready: 'main' });
    await frame.getByText(message).waitFor();
    assert.equal(await frame.locator('[data-code]').count(), 0);
  }
});

test('images reach an agent in a size it accepts', async (t) => {
  const server = agent();
  t.after(server.sleep);
  await server.wake();
  sample('testsrc2=s=3000x2600', '-frames:v', '1', 'big.png');
  const { revision } = await server.show({ pages: [{ kind: 'choices', title: 'Big', options: [{ file: 'big.png' }, { file: data('cover-1.webp') }] }] });
  for (const [id, size] of [[revision + '-1.1', '800x693'], [revision + '-1.2', undefined]]) {
    const [, image] = (await server.call('inspect', { ids: [id] })).content;
    assert.equal(image.mimeType, 'image/jpeg');
    assert.ok(image.data.length < 3e6);
    fs.writeFileSync('seen.jpg', Buffer.from(image.data, 'base64'));
    assert.equal(dimensions('seen.jpg'), size ?? dimensions(data('cover-1.webp')));
  }
  // A mark still leads to its source when its picture cannot be read.
  const output = { output_type: 'display_data', data: { 'image/png': Buffer.from('not a picture').toString('base64') }, metadata: {} };
  const cell = { cell_type: 'code', id: 'plot', source: 'draw()', execution_count: 1, metadata: {}, outputs: [output] };
  fs.writeFileSync('broken.ipynb', JSON.stringify({ nbformat: 4, nbformat_minor: 5, metadata: {}, cells: [cell] }));
  const broken = await server.show({ file: path.resolve('broken.ipynb') });
  const { isError, content } = await server.call('inspect', { ids: [broken.revision + '-1.C1O1'] });
  assert.ok(!isError, content[0].text);
  assert.equal(content.length, 1);
  assert.equal(JSON.parse(content[0].text).cells[0].id, 'plot');
});

// A check keeps a browser open while others capture the web pages it is about.
test('several web pages checked at once all get an answer', { timeout: 30000 }, async (t) => {
  const server = agent();
  t.after(server.sleep);
  await server.wake();
  const answers = await Promise.all(
    [1, 2, 3, 4, 5].map((n) => {
      const file = path.resolve('site-' + n + '.html');
      fs.writeFileSync(file, '<title>Site ' + n + '</title><button>Go</button>');
      return server.call('check', { file });
    }),
  );
  for (const { content } of answers) assert.match(content[0].text, /^No problems found\./);
});

test('the server as an agent sees it', async (t) => {
  const server = agent();
  t.after(server.sleep);
  const { instructions, serverInfo } = await server.wake();
  assert.equal(serverInfo.name, 'pointable-ui');
  // Some clients read no further.
  assert.ok(/show/.test(instructions) && instructions.length <= 512);
  const { tools } = await server.rpc('tools/list');
  assert.deepEqual(tools.map((x) => x.name), ['show', 'check', 'inspect', 'help', 'sheet_state']);
  // Only the sheet itself uses the last one.
  assert.deepEqual(tools.at(-1)._meta.ui.visibility, ['app']);
  const text = (r) => r.content[0].text;
  const file = path.join(process.cwd(), 'sizes.csv');
  fs.writeFileSync(file, 'name,size\na,1\nb,2\n');
  const shown = await server.call('show', { file });
  const { revision } = shown.structuredContent;
  assert.match(text(shown), new RegExp('^Shown to the user as ' + revision + ' \\(sizes\\.csv\\)'));
  const mark = JSON.parse(text(await server.call('inspect', { ids: [revision + '-1.B3'] })));
  assert.deepEqual([mark.values, mark.source, mark.origin, mark.changed], [[[2]], file, undefined, undefined]);
  // It says when the file is no longer the one that was shown. An agent may also write `id`.
  fs.appendFileSync(file, 'c,3\n');
  assert.equal(JSON.parse(text(await server.call('inspect', { id: revision + '-1.B3' }))).changed, true);
  // Nor does it need to read the file to answer.
  fs.chmodSync(file, 0);
  assert.equal(JSON.parse(text(await server.call('inspect', { id: revision + '-1.B3' }))).changed, true);
  const picture = await server.call('inspect', { ids: [(await server.show(cover)).revision + '-1.2'] });
  assert.equal(picture.content[1].type, 'image');
  assert.match(text(await server.call('help')), /- chart · /);
  assert.match(text(await server.call('help', { kind: 'web, table' })), /^# web[^]+\n# table/);
  // The agent gets the pictures of a phone, and learns where the others are.
  const { content } = await server.call('check', short);
  assert.deepEqual(content.map((c) => c.type), ['text', 'image']);
  assert.match(content[0].text, /^No problems found\.\nBelow, on a phone: Review\. Also in \/\S+\/check: desktop-1\.jpg\.\n/);
  for (const [tool, args, message] of [
    ['show', {}, /Give a file, or pages/],
    ['show', { file: 'none.csv' }, /no such file/],
    ['show', { pages: [{ kind: 'pie', title: 'P' }] }, /Page 1 “P”: kind is one of/],
    // Everything missing at once, so the agent writes the page a second time and not a fourth.
    ['show', { pages: [{ kind: 'diagram', title: 'D', nodes: [{}, {}] }] }, /question or context.*conclusion.*evidence/],
    ['inspect', { ids: ['M00000-1.1'] }, /No sheet M00000 in [^]+another machine/],
    ['inspect', {}, /Give ids, such as/],
    ['show', { revision: '../../etc' }, /Expected a revision such as M3B72E/],
    ['help', { kind: 'pie' }, /No help for “pie”/],
    ['sheet_state', { view: '../../etc' }, /Unknown sheet/],
  ]) {
    const result = await server.call(tool, args);
    assert.ok(result.isError, tool);
    assert.match(text(result), message);
  }
  await assert.rejects(server.rpc('tools/call', { name: 'paint', arguments: {} }), /Unknown tool/);
  await assert.rejects(server.rpc('resources/read', { uri: 'ui://other' }), /Unknown resource/);
  await assert.rejects(server.rpc('nothing/here'), /Method not found/);
});

test('other clients get the file to show', async (t) => {
  const server = agent({ name: 'grok' });
  t.after(server.sleep);
  await server.wake();
  const { content, structuredContent } = await server.call('show', short);
  assert.equal(structuredContent, undefined);
  const file = /It is in (\S+): show that file/.exec(content[0].text)[1];
  assert.match(fs.readFileSync(file, 'utf8'), /Finding 1/);
});
});
