// Lists, tables, images, clips and notebooks in one sheet, with notes and several marks.
const { assert, command, dimensions, fs, json, load, onBoth, path, references, sample, test } = require('./sandbox.cjs');
const { syncBuiltinESMExports } = require('node:module');

sample('sine=frequency=440:duration=2', 'sample.wav');
sample('testsrc2=size=320x180:rate=10:duration=2', '-c:v', 'libvpx', '-threads', '1', 'sample.webm');
sample('color=blue:size=360x640', '-frames:v', '1', '-threads', '1', 'sample.png');
const book = json(path.join(references, 'latency.ipynb'));
book.cells[0].source = 'PRIVATE-INTRO';
book.cells[1].outputs.push(
  { output_type: 'display_data', data: { 'text/html': '<script>PRIVATE-HTML</script>' } },
  { output_type: 'display_data', data: { 'image/png': fs.readFileSync('sample.png', 'base64') } },
);
book.cells[2].source = 'print("</script>")\r\n\r\npass\n';
delete book.cells[2].id;
fs.writeFileSync('part.ipynb', JSON.stringify(book));
const spec = {
  pages: [
    ...json(path.join(references, 'example.json')).pages,
    { kind: 'image', title: 'Poster', file: 'sample.png', zones: [[0, 0, 1, 1], [0.4, 0.4, 0.6, 0.6]] },
    { kind: 'audio', title: 'Audio', file: 'sample.wav' },
    { kind: 'video', title: 'Video', file: 'sample.webm' },
    {
      kind: 'items',
      title: 'Checks',
      items: [
        { group: 'Open', label: '</script> & <test>', ref: 'k1', detail: 'test', tag: 'Broken', tone: 'bad', command: 'ls', output: '</script>\nnone' },
        { group: 'Done', label: 'Second', ref: 'k2' },
      ],
    },
    { kind: 'notebook', title: 'Segment', file: 'part.ipynb', cells: [2, 3] },
  ],
};
fs.writeFileSync('spec.json', JSON.stringify(spec));

const ready = (async () => {
  const { build, inspect } = await load('core.mjs');
  const sheet = await build('spec.json');
  return { build, inspect, ...sheet };
})();

onBoth('mixed pages', async ({ page, phone, open, tap, mark, write, id, text, count, copies, drag, fits }) => {
  const { file, inspect, revision } = await ready;
  await open(file);
  await fits();
  assert.equal(await page.locator('html').getAttribute('lang'), 'en');
  assert.equal(await count('#tabs button, .brand'), 0);
  // The next step is always written down, first under the result and then beside the selection.
  assert.equal(await text('#dock #status'), 'Tap a bar.');
  await mark('3');
  assert.match(await text('#bubble #status'), /^Copy the ID/);
  const chart = await id();
  assert.equal(inspect(chart).item.ref, 'render');
  await tap('#cards');
  await tap('#pages [aria-current]');
  assert.equal(await id(), chart);
  await tap('#cards');
  await page.mouse.click(2, 2);
  assert.equal(await id(), chart);
  await copies();
  await copies('#id');

  await tap('#next');
  await fits();
  await mark('C4');
  assert.deepEqual(inspect(await id()).values, [[31]]);
  assert.equal(await text('#summary'), '2 (s)\nRendering · 31');
  await mark('D4');
  await tap('#more');
  await mark('B3');
  const cells = inspect(await id());
  await copies();
  assert.equal(cells.range, 'B3-D4');
  assert.deepEqual(cells.keys, ['compose', 'render']);
  assert.deepEqual(cells.values, [[11, 13, 12], [26, 31, 27]]);
  // "start" says where the rows live, so their addresses are shown.
  assert.match(await text('.table tr'), /B · 1/);

  await tap('#next');
  await mark('4');
  assert.equal(inspect(await id()).item.ref, 'compress');

  await tap('#next');
  await fits();
  await tap('#stage');
  assert.equal(await id(), revision + '-4.2');
  assert.equal(inspect(await id()).geometry, '72x128+144+256');
  const { x, y } = await page.locator('#stage').boundingBox();
  await drag({ x: x + 5, y: y + 5 }, { x: x + 100, y: y + 120 }, 500);
  assert.match(await id(), /-4-[A-Z0-9]{6}$/);
  const crop = inspect(await id());
  assert.equal(dimensions(crop.crop), crop.geometry.split('+')[0]);
  await copies();
  await page.locator('#stage').press('Escape');
  assert.equal(await id(), '');
  await page.locator('#stage').press('ArrowRight');
  assert.match(await id(), /-4-[A-Z0-9]{6}$/);
  await tap('#clear');
  assert.equal(await id(), '');

  await tap('#next');
  await fits();
  await page.waitForFunction(() => document.querySelector('audio').readyState >= 1);
  assert.equal(await count('.wave'), 1);
  await page.fill('#from', '1.75');
  await page.fill('#to', '1');
  await tap('#mark');
  assert.equal(await id(), '');
  await page.fill('#from', '0.125');
  await tap('#mark');
  const clip = inspect(await id());
  assert.deepEqual([clip.startMs, clip.endMs], [125, 1000]);
  await tap('#listen');
  await page.waitForFunction(() => document.querySelector('audio').currentTime > 0.2);
  await page.waitForFunction(() => document.querySelector('audio').paused);
  assert.equal(await id(), clip.id);
  await copies();

  // The video has its own editor. The fields of the sound are not on its page.
  await tap('#next');
  await fits();
  assert.equal(await count('.wave'), 0);
  assert.ok(await page.isHidden('#from'));
  assert.ok(await page.isHidden('#mark'));
  await tap('.shot');
  assert.equal(inspect(await id()).frame.number, 1);
  await copies();

  await tap('#next');
  assert.deepEqual(await page.locator('#data h2').allInnerTexts(), ['Open', 'Done']);
  await mark('1');
  assert.equal(await text('#detail pre'), '</script>\nnone');
  const { item } = inspect(await id());
  assert.deepEqual([item.ref, item.command, item.tone], ['k1', 'ls', 'bad']);
  // Tapping another line moves the bubble right under it, whatever was open above.
  const below = () =>
    page.evaluate(() => {
      const [line, bubble] = ['.item[aria-pressed=true]', '#bubble'].map((s) => document.querySelector(s).getBoundingClientRect());
      return bubble.top - line.bottom;
    });
  const gap = await below();
  await mark('2');
  assert.equal(await below(), gap);
  await mark('1');
  assert.equal(await below(), gap);

  // Two marks on different pages, each with its own request.
  await write('Fix this one');
  assert.equal(await text('#copy'), 'Copy with note');
  const first = await id();
  await copies('#copy', first + ' Fix this one');
  await tap('#addMark');
  assert.equal(await id(), '');
  await tap('#cards');
  await tap('#pages button:last-child');
  assert.equal(await count('.nbCell'), 2);
  await mark('C3');
  assert.equal(inspect(await id()).cells[0].text, 'print("</script>")\n\npass');
  await write('Explain');
  const second = await id();
  assert.equal(await count('#list li'), 2);
  await copies('#copyList', first + ' Fix this one\n' + second + ' Explain');
  await tap('#list li:first-child button:first-child');
  assert.equal(await id(), first);
  assert.equal(await page.inputValue('#note'), 'Fix this one');
  await tap('#list li:last-child button:last-child');
  await tap('#clear');
  assert.ok(await page.isHidden('#kept'));
  if (!phone) return;
  // Some embedded viewers have no Clipboard API, and some allow no copy at all.
  await mark('1');
  await page.evaluate(() =>
    Object.defineProperty(navigator.clipboard, 'writeText', { configurable: true, value: () => Promise.reject(Error('no')) }),
  );
  await copies();
  await page.evaluate(() => (document.execCommand = () => false));
  await tap('#copy');
  assert.match(await text('#status'), /^Could not copy/);
});

// Two agents can show the same thing at once. The slower one finds the archive in place.
test('another agent archives the same sheet first', async (t) => {
  const { build } = await ready;
  const rename = fs.renameSync;
  const use = (f) => {
    fs.renameSync = f;
    syncBuiltinESMExports();
  };
  t.after(() => use(rename));
  let times = 0;
  use((from, to) => {
    times++;
    fs.cpSync(from, to, { recursive: true });
    rename(from, to);
  });
  const { file } = await build({ kind: 'image', title: 'At once', file: 'sample.png' });
  assert.equal(times, 1);
  assert.deepEqual(fs.readdirSync(path.dirname(file)).sort(), ['1.png', 'manifest.json', 'sheet.html']);
  assert.deepEqual(fs.readdirSync(process.env.POINTABLE_UI_HOME).filter((name) => !/^M[0-9A-F]{5,}$/.test(name)), []);
});

test('archive', async () => {
  const { build, inspect, file, revision: old } = await ready;
  for (const f of [file, path.join(path.dirname(file), 'manifest.json')])
    assert.doesNotMatch(fs.readFileSync(f, 'utf8'), /PRIVATE-INTRO|PRIVATE-HTML/);
  // The command line and the library are the same code.
  assert.equal(command('build', 'spec.json'), file);
  assert.deepEqual(JSON.parse(command('inspect', old + '-1.3', old + '-1.4')).map((m) => m.item.ref), ['render', 'compress']);
  // A mark with a picture, which only `inspect` makes.
  assert.equal(dimensions(JSON.parse(command('inspect', old + '-4.1')).crop), '360x640');
  // From another folder too: IDs do not depend on where the agent stands.
  fs.mkdirSync('elsewhere');
  process.chdir('elsewhere');
  try {
    assert.equal(JSON.parse(command('inspect', old.toLowerCase() + '-1.3')).item.value, 28);
  } finally {
    process.chdir('..');
  }
  assert.throws(() => command('inspect', 'M00000-1.1'), /No sheet M00000/);
  assert.throws(() => command('build', 'missing.csv'), /no such file/);
  // The list is all that an agent without the server gets, in the order it needs them.
  assert.match(command(), /Usage[^]+ help [^]+ check [^]+ build [^]+ inspect [^]+ demo [^]+html_render/);
  assert.throws(() => command('paint'), /Usage/);

  const slice = spec.pages.at(-1);
  const bare = await build({ pages: [{ ...slice, outputs: false }] });
  assert.doesNotMatch(fs.readFileSync(bare.file, 'utf8'), /Mean: 200 ms/);
  assert.throws(() => inspect(bare.revision + '-1.C2O1'));
  // Editing a source later never changes what an old ID means.
  const changed = structuredClone(book);
  changed.cells.reverse();
  fs.writeFileSync('part2.ipynb', JSON.stringify(changed));
  const reordered = await build({ pages: [{ ...slice, file: 'part2.ipynb' }] });
  assert.equal(inspect(old + '-8.C2').cells[0].id, 'samples');
  const now = inspect(reordered.revision + '-1.C3');
  assert.deepEqual([now.cells[0].id, now.changed], ['samples', undefined]);
  fs.appendFileSync('part2.ipynb', '\n');
  assert.equal(inspect(reordered.revision + '-1.C3').changed, true);
  const next = structuredClone(spec);
  next.pages[0].items[2].value = 29;
  const { revision } = await build(next);
  assert.notEqual(old, revision);
  assert.equal(inspect(old + '-1.3').item.value, 28);
  assert.equal(inspect(revision + '-1.3').item.value, 29);
  for (const invalid of [
    '2.A1', '2.D4-B3', '3.0', '4-000000', '4.888', '5.0-ZZZZ', '6.0-0', '7.9', '1.1E0', '8.C1', '8.C2L4', '8.C2O4',
    '8.C3-C2', '8.C2L3-C2L1', '8.C2O1-C3', '9.1',
  ])
    assert.throws(() => inspect(old + '-' + invalid), undefined, invalid);
  const manifest = path.join(process.env.POINTABLE_UI_HOME, revision, 'manifest.json');
  fs.writeFileSync(manifest, fs.readFileSync(manifest, 'utf8').replace('29', '30'));
  assert.throws(() => inspect(revision + '-1.3'), /Snapshot changed/);
});

test('errors name the page and the field', async () => {
  const { build } = await ready;
  fs.writeFileSync('drawing.png', '<svg xmlns="http://www.w3.org/2000/svg" width="300" height="80"><text y="40">Hi</text></svg>');
  sample('testsrc2=size=60x40:rate=2:duration=1', 'moving.webp');
  const page = { kind: 'table', title: 'T', columns: ['a', 'b'], rows: [[1, 2]] };
  for (const [input, message] of [
    [{ pages: [] }, /at least one page/],
    [{ pages: [page], layout: 'grid' }, /layout is/],
    [{ pages: [page, { ...page, rows: [[1]] }] }, /Page 2 “T”: row 1 needs 2 values/],
    [{ kind: 'pie', title: 'P' }, /kind is one of/],
    // Pages are prepared at once. The first mistake is still the one that is told.
    [{ pages: [{ kind: 'image', title: 'I', file: 'moving.webp' }, { kind: 'pie', title: 'P' }] }, /Page 1 “I”: Export a single upright frame/],
    [{ kind: 'notebook', title: 'N', file: 'part.ipynb', cells: [2, 9] }, /cells must be \[first, last\] within 1–4/],
    [{ kind: 'items', title: 'I', items: [{ label: 'x' }, { label: 'x' }] }, /its own ref/],
    [{ kind: 'items', title: 'I', items: [{ label: 'x', tone: 'red' }] }, /tone is one of/],
    [{ kind: 'image', title: 'I', file: 'sample.wav' }, /sample\.wav is not one of the supported image/],
    // Its name does not decide how a file is read. A drawing would start another program.
    [{ kind: 'image', title: 'I', file: 'drawing.png' }, /drawing\.png does not hold a PNG, JPEG or WebP image/],
    [{ ...page, question: 3 }, /question must be text/],
    [{ ...page, evidence: 'guess' }, /observed or simulated/],
  ])
    await assert.rejects(build(input), message);
  // The wrong ending is harmless when the image is a real one.
  sample('color=blue:size=60x40', '-frames:v', '1', 'photo.jpg');
  fs.renameSync('photo.jpg', 'photo.png');
  const { revision } = await build({ kind: 'image', title: 'I', file: 'photo.png', zones: [[0, 0, 0.5, 0.5]] });
  assert.equal(dimensions((await ready).inspect(revision + '-1.1').crop), '30x20');
});
