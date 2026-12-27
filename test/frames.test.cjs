// Video: one exact frame, a crop of it, and the way back to the clip.
const { assert, dimensions, fs, load, onBoth, pixels, sample, test } = require('./sandbox.cjs');
const { execFileSync } = require('node:child_process');

// Distinct frames at 0, .1, .4, .9 and 1.6 s. An average frame rate would pick the wrong one.
sample('testsrc2=size=320x180:rate=10:duration=0.5', '-vf', 'setpts=N*N', '-fps_mode', 'vfr', '-c:v', 'libvpx', '-threads', '1', 'variable.webm');
sample('sine=frequency=440:duration=2', 'sample.wav');
const ready = (async () => {
  const { build, inspect } = await load('core.mjs');
  const pages = [{ kind: 'video', title: 'VFR', file: 'variable.webm' }, { kind: 'audio', title: 'Audio', file: 'sample.wav' }];
  const reference = execFileSync('ffmpeg', ['-loglevel', 'error', '-ss', '0.4', '-i', 'variable.webm', '-frames:v', '1', '-pix_fmt', 'rgb24', '-f', 'rawvideo', 'pipe:1']);
  return { build, inspect, reference, ...(await build({ pages })) };
})();

// The index of a file tells the time of each frame, and a mark goes straight to its own.
test('frame times and late frames are those of the decoded clip', async () => {
  const { build, inspect, revision } = await ready;
  for (const bad of ['F0', 'F6', 'F03', 'F3R000000', 'F3R1', 'F3RIIIIII'])
    assert.throws(() => inspect(revision + '-1.' + bad), bad);
  const { frameTimes } = await load('frames.mjs');
  const media = (command, ...args) => execFileSync(command, ['-v', 'error', ...args], { maxBuffer: 1e8 });
  // Frames right before a key frame can depend on it and on others long before it.
  sample('testsrc2=size=160x90:rate=25:duration=15', '-c:v', 'libx264', '-g', '20', '-x264-params', 'open-gop=1:b-adapt=0:bframes=7', 'whole.mp4');
  // Cut without encoding again, the clip starts with frames that only serve to decode the others.
  media('ffmpeg', '-ss', '0.5', '-i', 'whole.mp4', '-c', 'copy', 'cut.mp4');
  for (const file of ['whole.mp4', 'cut.mp4', 'variable.webm']) {
    const { frames, format } = JSON.parse(
      media('ffprobe', '-select_streams', 'V:0', '-show_entries', 'frame=best_effort_timestamp_time:format=start_time', '-of', 'json', file),
    );
    const decoded = frames.map((f) => Math.round((f.best_effort_timestamp_time - format.start_time) * 1e6));
    assert.deepEqual(await frameTimes(file), decoded, file);
  }
  // Times that do not say in which order the frames are shown are no use.
  media('ffmpeg', '-i', 'whole.mp4', '-c', 'copy', '-bsf:v', 'setts=pts=DTS', 'lost.mp4');
  assert.equal(await frameTimes('lost.mp4'), undefined);
  for (const file of ['whole.mp4', 'cut.mp4']) {
    const { revision } = await build(file);
    const all = media('ffmpeg', '-i', file, '-pix_fmt', 'rgb24', '-f', 'rawvideo', '-');
    const size = 160 * 90 * 3;
    for (let n = 335; n < 350; n++) {
      const seen = pixels(inspect(revision + '-1.F' + n).frame.file);
      assert.ok(seen.equals(all.subarray(size * (n - 1), size * n)), file + ' frame ' + n);
    }
  }
});

test('a heavy recording', async () => {
  const { build, inspect } = await ready;
  sample('sine=frequency=440:duration=8', 'heavy.wav');
  const { revision, sheets } = await build('heavy.wav');
  const [type, copy] = sheets[0].src.split(';base64,');
  assert.equal(type, 'data:audio/mp4');
  assert.ok(copy.length < fs.statSync('heavy.wav').size / 2);
  fs.writeFileSync('copy.m4a', Buffer.from(copy, 'base64'));
  const seconds = execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', 'copy.m4a'], { encoding: 'utf8' });
  assert.equal(Math.round(seconds * 1000), sheets[0].duration);
  assert.deepEqual(fs.readFileSync(inspect(revision + '-1.0-RS').snapshot), fs.readFileSync('heavy.wav'));
});

onBoth('frames of a clip', async ({ page, open, tap, id, text, copies, fits }) => {
  const { file, inspect, reference } = await ready;
  const wait = (code) => page.waitForFunction((end) => document.querySelector('#id').value.endsWith(end), code);
  const video = page.locator('video');
  const seek = (seconds) =>
    video.evaluate(
      (v, t) =>
        new Promise((done) => {
          v.addEventListener('seeked', () => done(), { once: true });
          v.currentTime = t;
        }),
      seconds,
    );
  async function returnsTo(seconds) {
    await tap('#exitFrame');
    await page.waitForFunction(() => !document.querySelector('video').seeking);
    const { paused, time } = await video.evaluate((v) => ({ paused: v.paused, time: v.currentTime }));
    assert.ok(paused);
    assert.ok(Math.abs(time - seconds) < 0.001, 'Returned to ' + time + ', expected ' + seconds);
  }
  await open(file);
  await tap('#captureFrame');
  await wait('.F1');
  assert.ok(await page.isDisabled('#prevFrame'));
  await tap('#exitFrame');
  await seek(0.73);
  await tap('#captureFrame');
  await wait('.F3');
  await fits();
  const whole = await id();
  assert.equal(inspect(whole).frame.timeUs, 400000);
  await tap('#stage');
  const crop = await id();
  assert.match(crop, /\.F3R[A-Z0-9]{6}$/);
  const selected = inspect(crop);
  assert.deepEqual([selected.frame.index, selected.frame.time], [2, '0:00.400']);
  assert.equal(dimensions(selected.crop), selected.geometry.split('+')[0]);
  // The saved frame and its crop hold the same pixels as the clip.
  assert.deepEqual(pixels(selected.frame.file), reference);
  assert.deepEqual(
    pixels(selected.crop),
    execFileSync('magick', [selected.frame.file, '-crop', selected.geometry, '+repage', '-depth', '8', 'rgb:-']),
  );
  await tap('#addMark');
  await tap('#wholeFrame');
  assert.equal(await id(), whole);
  await tap('#clear');
  await tap('#nextFrame');
  await wait('.F4');
  const stepped = await video.evaluate((v) => v.currentTime);
  assert.ok(stepped >= 0.9 && stepped < 1.6);
  // Some players discard their position while the still is visible.
  await seek(0);
  await returnsTo(stepped);
  await tap('#captureFrame');
  await wait('.F4');
  await tap('#nextFrame');
  await wait('.F5');
  assert.ok(await page.isDisabled('#nextFrame'));
  await tap('#clear');
  await tap('#tabs button:last-child');
  assert.ok(await page.isHidden('#captureFrame'));
  assert.ok(await page.isHidden('#frameTools'));
  await tap('#list li:first-child button:first-child');
  await wait(crop);
  assert.ok(await page.isVisible('#framePhoto'));
  await copies();
  // Frame 3 spans 0.4–0.9 s. The clip returns to where it was within that frame.
  await seek(0);
  await returnsTo(0.73);
  await tap('#clear');
  assert.equal(await id(), '');
});
