// The strip under a video: choose a range by dragging, then correct each edge by one frame.
const { assert, fs, load, onBoth, sample, test } = require('./sandbox.cjs');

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
  assert.equal(talk.film.length, 10);
  assert.ok(talk.film.every((src) => src.startsWith('data:image/jpeg;base64,')));
  assert.ok(JSON.stringify(talk).length < 120_000);
  assert.ok(new Set(talk.film).size > 5, 'The thumbnails do not follow the clip');
  assert.equal(talk.wave.peaks.length, 120);
  assert.ok(Math.abs(talk.wave.seconds - 2) < 0.1);
  assert.equal(silent.wave, undefined);
  const made = fs.readdirSync(dir).filter((f) => f.endsWith('.film.json'));
  assert.equal(made.length, 2);
  const before = made.map((f) => fs.statSync(dir + '/' + f).mtimeMs);
  assert.deepEqual((await open(revision)).sheets[0].strip, talk);
  assert.deepEqual(made.map((f) => fs.statSync(dir + '/' + f).mtimeMs), before);
});

onBoth('a range chosen on the strip', async ({ page, phone, open, tap, id, drag, count, fits }) => {
  const { file, inspect } = await ready;
  await open(file);
  await page.waitForFunction(() => document.querySelector('video').readyState >= 2);
  await fits();
  const video = page.locator('video');
  const box = await page.locator('.strip').boundingBox();
  const spot = (seconds) => ({ x: box.x + (box.width * seconds) / 4, y: box.y + 20 });
  const range = async () => [Number(await page.inputValue('#from')), Number(await page.inputValue('#to'))];
  const near = (found, wanted) => found.forEach((n, i) => assert.ok(Math.abs(n - wanted[i]) <= 0.045, found + ' is not ' + wanted));
  const onFrame = (seconds) => assert.equal(Math.round(seconds * 1000) % 40, 0, seconds + ' is not where a frame starts');
  const shows = (seconds) =>
    page.waitForFunction((t) => { const v = document.querySelector('video'); return !v.seeking && Math.abs(v.currentTime - t) < 0.02; }, seconds);

  // A tap only goes to that moment.
  await tap(page.locator('.strip')); // Its middle
  await shows(2.005);
  assert.deepEqual(await range(), [0, 4]);

  // From the very start too, a drag chooses what it crosses.
  await drag(spot(0.01), spot(1));
  near(await range(), [0, 1]);
  // Backwards as well, and away from both edges it starts a new range.
  await drag(spot(3), spot(1));
  const [a, b] = await range();
  near([a, b], [1, 3]);
  onFrame(a);
  onFrame(b);
  // The player shows the frame at the edge that moved.
  await shows(a + 0.005);

  // An edge moves alone.
  await drag(spot(1), spot(1.6));
  near(await range(), [1.6, b]);
  const [from] = await range();
  await shows(from + 0.005);
  await drag(spot(b), spot(2.4));
  near(await range(), [from, 2.4]);
  const [, to] = await range();
  await shows(to - 0.035); // The last frame inside the range

  // One frame at a time.
  await tap('#fromNext');
  await tap('#toPrev');
  assert.deepEqual(await range(), [from, to].map((n, i) => Number((n + (i ? -0.04 : 0.04)).toFixed(3))));
  await shows(to - 0.075);
  await tap('#fromPrev');
  await tap('#toNext');
  assert.deepEqual(await range(), [from, to]);

  await tap('#mark');
  const clip = inspect(await id());
  assert.deepEqual([clip.startMs, clip.endMs], [from * 1000, to * 1000].map(Math.round));
  await tap('#listen');
  await page.waitForFunction((t) => document.querySelector('video').paused && document.querySelector('video').currentTime >= t, to);
  assert.equal(await id(), clip.id);
  // A new choice lets the old mark go.
  await drag(spot(0.4), spot(0.9));
  assert.equal(await id(), '');

  // An edge stops one frame before the other.
  await page.fill('#from', '3.92');
  await page.fill('#to', '3.96');
  await tap('#fromNext');
  await tap('#toPrev');
  assert.deepEqual(await range(), [3.92, 3.96]);
  await tap('#toNext');
  await tap('#toNext');
  assert.deepEqual(await range(), [3.92, 4]);

  // The still of a frame is taken where the strip was tapped.
  await tap(page.locator('.strip'));
  await shows(2.005);
  await tap('#captureFrame');
  await page.waitForFunction(() => document.querySelector('#id').value.endsWith('.F51'));
  assert.ok(await page.isHidden('.strip'));
  await tap('#exitFrame');
  assert.ok(await page.isVisible('.strip'));

  assert.equal(await count('.strip .sound'), 1);
  await tap('#tabs button:last-child');
  assert.equal(await count('.strip'), 1);
  assert.equal(await count('.strip .sound'), 0);
});

// iOS can drop a loaded clip, as when the app comes back after a while in the background.
onBoth('a player that stops working', async ({ page, open, tap }) => {
  const { file } = await ready;
  await open(file);
  const video = page.locator('video');
  const good = await video.getAttribute('src');
  const shows = (seconds) =>
    page.waitForFunction((t) => { const v = document.querySelector('video'); return !v.error && v.readyState >= 2 && !v.seeking && Math.abs(v.currentTime - t) < 0.02; }, seconds);
  const fail = () => video.evaluate((v) => new Promise((done) => { v.addEventListener('error', done, { once: true }); v.src = 'data:video/mp4;base64,AAAA'; }).then(() => {}));
  const message = () => page.textContent('#error');
  await page.waitForFunction(() => document.querySelector('video').readyState >= 2);
  await page.fill('#from', '1');
  await page.fill('#to', '3');
  await tap(page.locator('.strip'));
  await shows(2.005);

  // In the background it waits until the sheet is seen again.
  await page.evaluate(() => Object.defineProperty(document, 'hidden', { value: true, configurable: true }));
  await fail();
  assert.notEqual(await video.getAttribute('src'), good);
  await page.evaluate(() => { delete document.hidden; document.dispatchEvent(new Event('visibilitychange')); });
  await shows(2.005);
  assert.equal(await message(), '');
  assert.deepEqual([await page.inputValue('#from'), await page.inputValue('#to')], ['1', '3']);

  // If it fails again at once, it says so and leaves the next try to the user.
  await fail();
  assert.equal(await message(), 'The player stopped. Tap Play range to try again.');
  await tap('#listen');
  await page.waitForFunction(() => { const v = document.querySelector('video'); return !v.error && !v.paused && v.currentTime > 1; });
  assert.equal(await message(), '');
});

onBoth('the line follows the clip as it plays', async ({ page, open, tap }) => {
  await open((await ready).file);
  await page.waitForFunction(() => document.querySelector('video').readyState >= 2);
  // Neither the line nor the end of a range may depend on the player reporting its time.
  await page.evaluate(() => addEventListener('timeupdate', (e) => e.stopImmediatePropagation(), true));
  await page.fill('#to', '1.5');
  await tap('#listen');
  const { places, frames } = await page.evaluate(async () => {
    const places = new Set();
    let frames = 0;
    const video = document.querySelector('video');
    while (video.currentTime < 1) {
      await new Promise(requestAnimationFrame);
      places.add(document.querySelector('.strip > span').style.left);
      frames++;
    }
    return { places: places.size, frames };
  });
  assert.ok(places > 12, places + ' places in ' + frames + ' frames');
  await page.waitForFunction(() => document.querySelector('video').paused);
  const end = await page.evaluate(() => document.querySelector('video').currentTime);
  assert.ok(end >= 1.5 && end < 1.65, 'Stopped at ' + end);
});

onBoth('a clip the player cannot read', async ({ page, open }) => {
  const { file } = await ready;
  const broken = file.replace(/\.html$/, '-broken.html');
  fs.writeFileSync(broken, fs.readFileSync(file, 'utf8').replaceAll(/data:video\/mp4;base64,[A-Za-z0-9+/=]+/g, 'data:video/mp4;base64,AAAA'));
  await open(broken);
  await page.waitForFunction(() => document.querySelector('#error').textContent === 'Unsupported media format.');
});
