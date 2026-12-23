// Two versions of a notebook, and saved results of one parameter.
const { assert, fs, json, load, onBoth, path, references, sample, test } = require('./sandbox.cjs');

sample('color=blue:size=360x640', '-frames:v', '1', '-threads', '1', 'sample.png');
const book = json(path.join(references, 'latency.ipynb'));
book.cells[1].outputs.push(
  { output_type: 'display_data', data: { 'text/html': '<b>no table here</b>' } },
  { output_type: 'display_data', data: { 'image/png': fs.readFileSync('sample.png', 'base64') } },
);
fs.writeFileSync('part.ipynb', JSON.stringify(book));
const edited = structuredClone(book);
edited.cells[1].outputs = [
  { output_type: 'stream', name: 'stdout', text: '</script> & revised' },
  { output_type: 'display_data', data: { 'text/html': '<table><tr><td>8.12</td></tr></table>' } },
];
edited.cells.unshift({ cell_type: 'markdown', id: 'added', metadata: {}, source: 'New paragraph' });
fs.writeFileSync('edited.ipynb', JSON.stringify(edited));

const make = (id, ...lines) => ({ id, lines, type: 'code' });
const chart = (value) => ({ kind: 'chart', title: 'Series', items: [{ ref: 'k', value: 10, label: 'T' }], value });
const parameter = { label: 'Time', unit: 's' };
const slice = { kind: 'notebook', title: 'v', file: 'part.ipynb', cells: [1, 2] };
const ready = (async () => {
  const { build, inspect } = await load('core.mjs');
  return {
    build,
    inspect,
    threshold: await build(path.join(references, 'threshold/review.json')),
    series: await build({ parameter, pages: [2, 4, 7, 10].map(chart) }),
    same: await build({ layout: 'compare', pages: [slice, slice] }),
    changed: await build({ layout: 'compare', pages: [slice, { ...slice, file: 'edited.ipynb', cells: [1, 3] }] }),
  };
})();

test('matching cells of two versions', async () => {
  const { compareCells, prepareViews } = await load('revisions.mjs');
  const old = { cells: [make('a', 'drop'), make('b', 'one', 'two', 'three'), make('c', 'same')] };
  const changes = compareCells(old, { cells: [make('d', 'new'), make('c', 'same'), make('b', 'one', '2', 'three')] });
  assert.deepEqual(compareCells(old, old), []);
  assert.equal(changes.length, 4);
  assert.equal(changes[0].a, undefined);
  assert.equal(changes[1].moved, true);
  assert.deepEqual(changes[2].lines, [[0, 1], [1, 1]]);
  assert.equal(changes[3].b, undefined);
  assert.deepEqual(compareCells(old, { cells: [make('insert', 'new'), ...old.cells] }).map((c) => c.b), [0]);
  assert.throws(() => compareCells(old, { cells: [make('a'), make('a')] }), /cell IDs/);
  assert.throws(() => compareCells(old, { cells: [make(undefined)] }), /cell IDs/);
  assert.throws(() => prepareViews({ layout: 'compare' }, [{ kind: 'chart' }, { kind: 'table' }]), /notebook/);
  const books = [{ kind: 'notebook' }, { kind: 'notebook' }];
  assert.throws(() => prepareViews({ layout: 'compare', pages: [{ outputs: false }, {}] }, books), /outputs/);
});

test('check also looks at what changed', async () => {
  const { check } = await load('check.mjs');
  const { images, problems } = await check({ layout: 'compare', pages: [slice, { ...slice, title: 'w', file: 'edited.ipynb', cells: [1, 3] }] });
  assert.deepEqual(problems, []);
  assert.deepEqual(images.filter((i) => i.name === 'phone').map((i) => i.title), ['w, what changed', 'v', 'w']);
  assert.equal(new Set(images.map((i) => fs.readFileSync(i.file, 'base64'))).size, 6);
});

test('rules of a parameter', async () => {
  const { build, series } = await ready;
  for (const values of [[1], [2, 2], [2, 1], [1, null]])
    await assert.rejects(build({ parameter, pages: values.map(chart) }), /parameter|value/i);
  // The unit is part of what was shown.
  const other = await build({ parameter: { ...parameter, unit: 'ms' }, pages: [2, 4, 7, 10].map(chart) });
  assert.notEqual(other.revision, series.revision);
});

onBoth('original and revised', async ({ page, open, tap, id, text, count, copies, fits }) => {
  const { inspect, threshold } = await ready;
  await open(threshold.file);
  await fits();
  assert.equal(await count('.changeGroup'), 1);
  await tap('[data-source="0"][data-code=C2L3]');
  const earlier = await id();
  assert.equal(earlier, threshold.revision + '-1.C2L3');
  assert.equal(inspect(earlier).role, 'original');
  assert.equal(await count('#data [aria-pressed=true]'), 1);
  await tap('#addMark');
  await tap('[data-source="1"][data-code=C2L3]');
  const later = await id();
  assert.match(inspect(later).cells[0].text, /x >= threshold/);
  await tap('#addMark');
  await copies('#copyList', earlier + '\n' + later);
  await page.locator('#setting').press('ArrowRight');
  assert.equal(await id(), '');
  assert.equal(await text('#paramValue'), '0.6');
  assert.match(await text('.sameResult'), /3 of 5/);
  await page.locator('#setting').press('End');
  await tap('[data-source="4"][data-code=C2O1]');
  const last = await id();
  const info = inspect(last);
  assert.deepEqual([info.parameter.value, info.role, info.cells[0].result.text], [0.8, 'revised', '1 of 5 positive\n']);
  await tap('#clear');
  await tap('#original');
  assert.ok(await page.isHidden('#setting'));
  await tap('#revised');
  assert.equal(await text('#paramValue'), '0.8');
  await tap('[data-code=C2O1]');
  assert.equal(await id(), last);
  await tap('#changes');
  await tap('#list li:nth-child(2) button:first-child');
  assert.equal(await id(), later);
  assert.equal(await text('#paramValue'), '0.5');
  assert.equal(await count('#data [aria-pressed=true]'), 1);
  await fits();
}, { phone: { width: 320, height: 740 } });

onBoth('changed cells and outputs', async ({ page, open, tap, id, text, fits }) => {
  const { inspect, same, changed } = await ready;
  await open(same.file);
  assert.ok(await page.isHidden('#parameter'));
  assert.match(await text('#changesNote'), /No differences/);
  await open(changed.file);
  const pick = async (source, code) => {
    await tap(`[data-source="${source}"][data-code=${code}]`);
    return inspect(await id()).cells[0];
  };
  assert.equal((await pick(1, 'C1L1')).text, 'New paragraph');
  assert.equal((await pick(1, 'C3O1')).result.text, '</script> & revised');
  assert.equal((await pick(1, 'C3O2')).result.rows[0][0], '8.12');
  assert.equal((await pick(0, 'C2O3')).result.type, 'image/png');
  await fits();
}, { phone: { width: 320, height: 740 } });

onBoth('a value for each saved result', async ({ page, phone, open, tap, id, text }) => {
  const { inspect, series } = await ready;
  await open(series.file);
  assert.ok(await page.isHidden('#revisionTabs'));
  const slider = await page.locator('#setting').boundingBox();
  await (phone ? page.touchscreen.tap(slider.x + slider.width * 0.36, slider.y + slider.height / 2) : page.locator('#setting').press('ArrowRight'));
  assert.equal(await text('#paramValue'), '4 s');
  await page.locator('#setting').press('End');
  await tap('#data button');
  assert.deepEqual(inspect(await id()).parameter, { ...parameter, value: 10 });
});
