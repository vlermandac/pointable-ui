// The video page: mark a range on the strip or an area on the picture, correct it, and go on to the next.
const { assert, dimensions, fs, load, onBoth, sample, test } = require('./sandbox.cjs');

// 4 s at 25 frames per second, with sound only in the first half.
sample('testsrc2=size=320x180:rate=25:duration=4', '-f', 'lavfi', '-i', 'sine=frequency=440:duration=2', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-c:a', 'aac', 'talk.mp4');
sample('testsrc2=size=180x320:rate=25:duration=2', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', 'silent.mp4');
const ready = (async () => {
  const { build, inspect, open } = await load('core.mjs');
  const pages = ['talk.mp4', 'silent.mp4'].map((file) => ({ kind: 'video', title: file, file }));
  return { inspect, open, ...(await build({ pages })) };
})();

test('a strip is small, and is made once', async () => {
  const { sheets, dir, open, revision } = await ready;
  const [talk, silent] = sheets.map((s) => s.strip);
  assert.equal(talk.film.length, 40);
  assert.ok(talk.film.every((src) => src.startsWith('data:image/jpeg;base64,')));
  assert.ok(JSON.stringify(talk).length < 160_000);
  assert.ok(new Set(talk.film).size > 20, 'The thumbnails do not follow the clip');
  assert.equal(talk.wave.peaks.length, 1200);
  assert.ok(Math.abs(talk.wave.seconds - 2) < 0.1);
  assert.equal(silent.wave, undefined);
  const made = fs.readdirSync(dir).filter((f) => f.endsWith('.film.json'));
  assert.equal(made.length, 2);
  const before = made.map((f) => fs.statSync(dir + '/' + f).mtimeMs);
  assert.deepEqual((await open(revision)).sheets[0].strip, talk);
  assert.deepEqual(made.map((f) => fs.statSync(dir + '/' + f).mtimeMs), before);
});

// What the reader sees and does on the page.
async function editor({ page, phone, open, id, drag, tap }) {
  const { file, inspect } = await ready;
  const video = page.locator('video');
  const start = async (path = file) => {
    await open(path);
    await page.waitForFunction(() => document.querySelector('video').readyState >= 2);
  };
  const settled = () =>
    page.waitForFunction(() => {
      const [a, b] = [document.querySelector('.head').style.left + document.querySelector('.map span').style.width, document.querySelector('video').seeking];
      const same = window.last === a && !b;
      window.last = a;
      return same;
    }, null, { polling: 120 });
  // The strip can be close to a range, and the line in the map tells how close.
  const view = () =>
    page.evaluate(() => {
      const el = document.querySelector('.map span');
      return el.hidden ? [0, 4] : [parseFloat(el.style.left) / 25, (parseFloat(el.style.left) + parseFloat(el.style.width)) / 25];
    });
  const spot = async (seconds, by = 0) => {
    const box = await page.locator('.strip').boundingBox(), [a, b] = await view();
    return { x: box.x + (box.width * (seconds - a)) / (b - a) + by, y: box.y + 20 };
  };
  const at = async (u, v) => {
    const box = await page.locator('.pane').boundingBox();
    return { x: box.x + box.width * u, y: box.y + box.height * v };
  };
  const press = ({ x, y }) => (phone ? page.touchscreen.tap(x, y) : page.mouse.click(x, y));
  return {
    start, settled, view, spot, at, press, inspect,
    async sweep(from, to, rest) {
      await drag(from, to, rest);
      await settled();
    },
    async touch(point) {
      await press(point);
      await settled();
    },
    mark: async () => ((await id()) ? inspect(await id()) : null),
    summary: () => page.locator('#summary').innerText(),
    time: () => video.evaluate((v) => v.currentTime),
    shows: (seconds) =>
      page.waitForFunction((t) => { const v = document.querySelector('video'); return !v.seeking && Math.abs(v.currentTime - t) < 0.02; }, seconds),
    // Where the line is, in seconds, and whether it stays between the edges of the range.
    line: async () => {
      const [a, b] = await view();
      const x = await page.evaluate(() => {
        const [line, strip] = ['.head', '.strip'].map((s) => document.querySelector(s).getBoundingClientRect());
        return (line.left + line.width / 2 - strip.left) / strip.width;
      });
      return a + x * (b - a);
    },
    inside: () =>
      page.evaluate(() => {
        const [line, box] = ['.head', '.chosen'].map((s) => document.querySelector(s).getBoundingClientRect());
        return line.left >= box.left - 0.5 && line.right <= box.right + 0.5;
      }),
  };
}
const near = (found, wanted, by = 45) => assert.ok(Math.abs(found - wanted) <= by, found + ' is not ' + wanted);

onBoth('a range on the strip', async (device) => {
  const { page, tap, count, fits, phone } = device;
  const { start, mark, spot, sweep, touch, shows, view, line, inside, summary } = await editor(device);
  await start();
  await fits();

  // A tap only goes to that moment.
  for (const seconds of [2, 0.4, 3.6]) {
    await touch(await spot(seconds));
    near(await line(), seconds, 0.06);
  }
  assert.equal(await mark(), null);

  // A drag marks what it crosses, in either direction. The strip comes closer and the line waits at its start.
  await sweep(await spot(2), await spot(1));
  let range = await mark();
  near(range.startMs, 1000);
  near(range.endMs, 2000);
  assert.equal(range.startMs % 40, 0, 'A cut is not where a frame starts');
  assert.equal(range.frame, undefined);
  await shows(range.startMs / 1000 + 0.005);
  const [a, b] = await view();
  assert.ok(a < 1 && b > 2 && b - a < 2.2, 'The strip shows ' + a + '–' + b);
  assert.ok(await inside());

  // An edge moves by itself, and its handle can be tapped to correct it by one frame.
  await sweep(await spot(range.endMs / 1000, 6), await spot(range.endMs / 1000 + 0.24, 6));
  let next = await mark();
  assert.equal(next.startMs, range.startMs);
  near(next.endMs, range.endMs + 240);
  await shows(next.endMs / 1000 - 0.035); // The last frame inside the range
  await touch(await spot(next.endMs / 1000, 7));
  assert.match(await page.locator('.dial').innerText(), /^End /);
  const dial = await page.locator('.dial').boundingBox();
  const beside = { x: dial.x + dial.width * 0.85, y: dial.y + 24 };
  await touch(beside);
  range = await mark();
  assert.equal(range.endMs, next.endMs + 40);
  await sweep({ ...beside, x: dial.x + 90 }, { ...beside, x: dial.x + 90 + 27 });
  assert.equal((await mark()).endMs, range.endMs - 120);
  range = await mark();

  // Everywhere around a short range a tap moves the line, except on the handle itself.
  for (const seconds of [range.startMs / 1000 + 0.3, range.endMs / 1000 - 0.12, range.endMs / 1000 + 0.22]) {
    await touch(await spot(seconds));
    near(await line(), seconds, 0.07);
    assert.equal((await mark()).id, range.id, 'The tap changed the range');
  }

  // It plays only that range.
  await tap('.play');
  await page.locator('.play[aria-label="Pause"]').waitFor();
  await page.waitForFunction(() => document.querySelector('video').paused);
  await shows(range.endMs / 1000 - 0.035);
  assert.ok(await inside(), 'The line ends outside the range');
  assert.equal((await mark()).id, range.id);
  assert.match(await summary(), /^0:01\.000 – 0:0\d\.\d{3}$/);

  // The map goes elsewhere without letting the range go, and the whole clip is one tap away.
  const map = await page.locator('.map').boundingBox();
  await touch({ x: map.x + map.width * 0.875, y: map.y + 22 });
  near(await line(), 3.5, 0.06);
  assert.equal((await mark()).id, range.id);
  await tap('.whole button');
  await page.waitForFunction(() => document.querySelector('.map span').hidden);

  // A new range takes the place of one without a note.
  await sweep(await spot(3), await spot(3.4));
  assert.notEqual((await mark()).id, range.id);
  assert.ok(await page.isHidden('#kept'));

  // The keyboard does the same.
  await tap('#clear');
  await page.locator('.strip').press('i');
  await page.locator('.strip').press('Shift+ArrowRight');
  await page.locator('.strip').press('o');
  const typed = await mark();
  assert.equal(typed.endMs - typed.startMs, 440);
  await page.locator('.handle.first').press('ArrowRight');
  assert.equal((await mark()).startMs, typed.startMs + 40);

  assert.equal(await count('.strip'), 1);
  await tap('#tabs button:last-child');
  assert.equal(await count('.strip'), 1);
  if (phone) await fits();
});

onBoth('an area on the picture', async (device) => {
  const { page, tap, phone, id, fits } = device;
  const { start, mark, spot, sweep, touch, at, summary, press } = await editor(device);
  await start();
  await touch(await spot(2));
  // As on a photo: hold still and drag. With a mouse, just drag.
  await sweep(await at(0.3, 0.3), await at(0.7, 0.7), phone ? 550 : 0);
  let found = await mark();
  assert.equal(found.frame.number, 51);
  assert.equal(found.startMs, undefined);
  assert.equal(await summary(), 'Frame 51 · 0:02.000 · area');
  const size = async () => dimensions((await mark()).crop).split('x').map(Number);
  let [w, h] = await size();
  near(w, 128, 6);
  near(h, 72, 6);
  await fits();

  // It is moved whole or by a corner.
  await sweep(await at(0.5, 0.5), await at(0.4, 0.4));
  assert.deepEqual((await size()).map((n, i) => Math.abs(n - [w, h][i]) <= 2), [true, true]);
  await sweep(await at(0.6, 0.6), await at(0.8, 0.8));
  [w, h] = await size();
  near(w, 192, 6);
  near(h, 108, 6);
  assert.equal((await mark()).frame.number, 51);

  // The dial takes the mark to the next frame.
  const dial = await page.locator('.dial').boundingBox();
  await touch({ x: dial.x + dial.width * 0.85, y: dial.y + 24 });
  assert.match(await summary(), /^Frame 52 .* area$/);

  // A tap beside it lets it go and does not start the clip.
  await touch(await at(0.96, 0.08));
  assert.equal(await id(), '');
  assert.ok(await page.evaluate(() => document.querySelector('video').paused));

  if (phone) {
    // Sideways needs no pause. Upright scrolls the chat.
    await sweep(await at(0.3, 0.4), await at(0.6, 0.45));
    assert.match(await summary(), /area$/);
    await tap('#clear');
    await sweep(await at(0.5, 0.2), await at(0.52, 0.9));
    assert.equal(await id(), '');
  }

  // Inside a range, the area is of the whole range, and says on which frame it was drawn.
  await sweep(await spot(1), await spot(2));
  const range = await mark();
  await sweep(await at(0.2, 0.3), await at(0.6, 0.6), phone ? 550 : 0);
  found = await mark();
  assert.deepEqual([found.startMs, found.endMs], [range.startMs, range.endMs]);
  assert.equal(found.frame.timeUs, range.startMs * 1000);
  assert.ok(fs.existsSync(found.crop));
  assert.equal(await summary(), (range.interval + ' · area on frame ' + found.frame.number));
  // Correcting an edge keeps the area. A tap beside it leaves the range.
  await page.locator('.handle.last').press('ArrowRight');
  found = await mark();
  assert.equal(found.endMs, range.endMs + 40);
  assert.ok(found.crop);
  await sweep(await spot(1.5), await spot(1.5));
  await touch(await at(0.95, 0.9));
  assert.deepEqual([(await mark()).endMs, (await mark()).crop], [found.endMs, undefined]);

  // A tap on the picture plays, and another one stops.
  await tap('#clear');
  await press(await at(0.5, 0.5));
  await page.waitForFunction(() => !document.querySelector('video').paused);
  await press(await at(0.5, 0.5));
  await page.waitForFunction(() => document.querySelector('video').paused);
});

onBoth('several marks, one after another', async (device) => {
  const { page, tap, id, write, count, copies, fits } = device;
  const { start, settled, mark, spot, sweep, touch, summary } = await editor(device);
  await start();
  await sweep(await spot(0.5), await spot(1));
  await write('Slower');
  // The note is kept and the page is ready for the next one.
  await tap('#addMark');
  assert.equal(await id(), '');
  assert.ok(await page.isHidden('#bubble'));
  assert.equal(await count('#list li'), 1);
  assert.equal(await page.textContent('.kept b'), '1');
  await settled();
  await touch(await spot(3));
  await tap('.shot');
  assert.equal(await summary(), 'Frame 76 · 0:03.000');
  await write('Use this one');
  await fits();
  const before = await page.evaluate(() => document.documentElement.scrollHeight);
  await tap('#addMark');
  // A frame without a note is let go when the reader moves on.
  await touch(await spot(2));
  await tap('.shot');
  await touch(await spot(2.4));
  assert.equal(await id(), '');
  assert.equal(await count('#list li'), 2);

  // Each number opens its mark. Adjusting it keeps the note and its place.
  await tap('#list li:first-child button:first-child');
  assert.equal(await page.inputValue('#note'), 'Slower');
  const old = await mark();
  await page.locator('.handle.last').press('ArrowRight');
  assert.equal((await mark()).endMs, old.endMs + 40);
  assert.equal(await page.inputValue('#note'), 'Slower');
  assert.equal(await count('#list li'), 2);
  assert.equal(await page.locator('#list li').first().locator('button').first().getAttribute('aria-pressed'), 'true');
  assert.ok((await page.evaluate(() => document.documentElement.scrollHeight)) <= before + 60, 'The page grows with each mark');
  const all = (await id()) + ' Slower\n';
  await tap('#addMark');
  const ids = await page.locator('#list button[value]').evaluateAll((all) => all.map((b) => b.value));
  assert.ok(all.startsWith(ids[0]));
  await copies('#copyList', ids[0] + ' Slower\n' + ids[1] + ' Use this one');

  // Going to another page and back keeps them.
  await tap('#tabs button:last-child');
  await tap('#list li:last-child button:first-child');
  assert.equal(await summary(), 'Frame 76 · 0:03.000');
  await tap('#clear');
  assert.equal(await count('#list li'), 1);
});

// iOS can drop a loaded clip, as when the app comes back after a while in the background.
onBoth('a player that stops working', async (device) => {
  const { page, tap } = device;
  const { start, spot, sweep, mark } = await editor(device);
  await start();
  const video = page.locator('video');
  const good = await video.getAttribute('src');
  const shows = (seconds) =>
    page.waitForFunction((t) => { const v = document.querySelector('video'); return !v.error && v.readyState >= 2 && !v.seeking && Math.abs(v.currentTime - t) < 0.02; }, seconds);
  const fail = () => video.evaluate((v) => new Promise((done) => { v.addEventListener('error', done, { once: true }); v.src = 'data:video/mp4;base64,AAAA'; }).then(() => {}));
  const message = () => page.textContent('#error');
  await sweep(await spot(1), await spot(3));
  const range = await mark();
  await shows(range.startMs / 1000 + 0.005);

  // In the background it waits until the sheet is seen again.
  await page.evaluate(() => Object.defineProperty(document, 'hidden', { value: true, configurable: true }));
  await fail();
  assert.notEqual(await video.getAttribute('src'), good);
  await page.evaluate(() => { delete document.hidden; document.dispatchEvent(new Event('visibilitychange')); });
  await shows(range.startMs / 1000 + 0.005);
  assert.equal(await message(), '');
  assert.equal((await mark()).id, range.id);

  // If it fails again at once, it says so and leaves the next try to the user.
  await fail();
  assert.equal(await message(), 'The player stopped. Tap play to try again.');
  await tap('.play');
  await page.waitForFunction(() => { const v = document.querySelector('video'); return !v.error && !v.paused && v.currentTime > 1; });
  assert.equal(await message(), '');
});

onBoth('the line follows the clip as it plays', async (device) => {
  const { page, tap } = device;
  const { start, spot, sweep, mark } = await editor(device);
  await start();
  // Neither the line nor the end of a range may depend on the player reporting its time.
  await page.evaluate(() => addEventListener('timeupdate', (e) => e.stopImmediatePropagation(), true));
  await sweep(await spot(0), await spot(1.5));
  const { endMs } = await mark();
  await tap('.play');
  const { places, frames } = await page.evaluate(async () => {
    const places = new Set();
    let frames = 0;
    const video = document.querySelector('video');
    while (video.currentTime < 1) {
      await new Promise(requestAnimationFrame);
      places.add(document.querySelector('.head').style.left);
      frames++;
    }
    return { places: places.size, frames };
  });
  assert.ok(places > 12, places + ' places in ' + frames + ' frames');
  await page.waitForFunction(() => document.querySelector('video').paused);
  const end = await page.evaluate(() => document.querySelector('video').currentTime * 1000);
  assert.ok(end > endMs - 45 && end < endMs, 'Stopped at ' + end);
});

onBoth('a clip that loads nothing until it plays', async (device) => {
  const { page, tap, id } = device;
  const { spot, press, shows, line } = await editor(device);
  await page.addInitScript(() => {
    Object.defineProperty(HTMLMediaElement.prototype, 'preload', { set() { this.setAttribute('preload', 'none'); } });
  });
  await device.open((await ready).file);
  const state = () => page.evaluate(() => { const v = document.querySelector('video'); return [v.readyState, v.paused, v.muted]; });
  assert.deepEqual(await state(), [0, true, false]);
  // The second tap comes while the player wakes up, and wins.
  await press(await spot(1));
  await press(await spot(3));
  near(await line(), 3, 0.06);
  await page.waitForFunction(() => document.querySelector('video').readyState >= 2);
  await shows(3.005);
  assert.deepEqual((await state()).slice(1), [true, false]);
  assert.equal(await id(), '');
  await tap('.shot');
  assert.match(await id(), /\.F76$/);
});

onBoth('taps that a player or a finger could spoil', async (device) => {
  const { page, phone, id } = device;
  const { start, spot, press, line } = await editor(device);
  await start();
  const strip = page.locator('.strip');
  const send = (steps) =>
    strip.evaluate((el, [steps, pointerType]) => {
      el.setPointerCapture = () => {};
      for (const [type, clientX, clientY] of steps) el.dispatchEvent(new PointerEvent(type, { pointerId: 7, pointerType, isPrimary: true, button: 0, clientX, clientY, bubbles: true }));
    }, [steps, phone ? 'touch' : 'mouse']);
  const by = phone ? 14 : 6;
  // A finger that rolls and comes back
  let { x, y } = await spot(1);
  await send([['pointerdown', x, y], ['pointermove', x + by, y], ['pointermove', x + 1, y], ['pointerup', x + 1, y]]);
  near(await line(), 1, 0.06);
  assert.equal(await id(), '');
  // A gesture that the system takes away
  ({ x, y } = await spot(2.5));
  await send([['pointerdown', x, y], ['pointercancel', x, y]]);
  near(await line(), 2.5, 0.06);
  // A player that never finishes a seek
  await page.evaluate(() => Object.defineProperty(document.querySelector('video'), 'seeking', { get: () => true }));
  await press(await spot(1.5));
  near(await line(), 1.5, 0.06);
});

onBoth('a clip the player cannot read', async ({ page, open }) => {
  const { file } = await ready;
  const broken = file.replace(/\.html$/, '-broken.html');
  fs.writeFileSync(broken, fs.readFileSync(file, 'utf8').replaceAll(/data:video\/mp4;base64,[A-Za-z0-9+/=]+/g, 'data:video/mp4;base64,AAAA'));
  await open(broken);
  await page.waitForFunction(() => document.querySelector('#error').textContent === 'Unsupported media format.');
});
