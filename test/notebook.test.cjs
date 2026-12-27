// A notebook read cell by cell: formatted text, formulas, plots, tables, errors and hidden answers.
const { assert, fs, load, onBoth, path, references, sample } = require('./sandbox.cjs');

sample('color=blue:size=360x640', '-frames:v', '1', '-threads', '1', 'sample.png');
const png = fs.readFileSync('sample.png', 'base64');
const frame = {
  output_type: 'display_data',
  data: {
    'text/html': [
      '<style>PRIVATE-STYLE</style><table><thead><tr><th></th><th>Score</th></tr></thead>',
      '<tbody><tr><th>Chapter 5 · Δ</th><td>0.0700</td></tr></tbody></table>',
    ],
  },
};
const cells = [
  {
    cell_type: 'markdown',
    source:
      '## Exercise\n\n$$\\sum_{i=1}^n\n\\frac{i}{n}$$\n\n![Plot](attachment:chart.png)\n\n![Local](sample.png)\n\n![Remote](https://example.invalid/hidden.png)',
    attachments: { 'chart.png': { 'image/png': png } },
  },
  {
    cell_type: 'code',
    source: 'import pandas as pd\n# ' + 'long line '.repeat(20),
    outputs: [frame, frame, { output_type: 'stream', name: 'stdout', text: 'fin' }],
  },
  {
    cell_type: 'code',
    source: '%%sql\nSELECT score FROM data',
    outputs: [frame, { output_type: 'error', traceback: ['Traceback', '  ValueError'] }],
  },
  { cell_type: 'code', source: '', outputs: [] },
];
fs.writeFileSync('rich.ipynb', JSON.stringify({ nbformat: 4, cells }));
const latency = path.join(references, 'latency.ipynb');

const ready = (async () => {
  const { build, inspect } = await load('core.mjs');
  const pages = [{ kind: 'notebook', title: 'Rich', file: 'rich.ipynb' }, { kind: 'notebook', title: 'Latency', file: latency }];
  const rich = await build('rich.ipynb');
  assert.doesNotMatch(fs.readFileSync(rich.file, 'utf8'), /PRIVATE-STYLE/);
  return { inspect, plain: await build(latency), rich, both: await build({ pages }) };
})();

onBoth('cells, lines and ranges', async ({ page, open, tap, mark, id, text, count, copies, fits }) => {
  const { inspect, plain } = await ready;
  await open(plain.file);
  await fits();
  await mark('C1');
  assert.equal(inspect(await id()).cells[0].id, 'intro');
  // A matching view stays mounted for check. An explicit jump still rebuilds it and restores the mark.
  const mounted = await page.locator('[data-code=C1]').evaluate((cell) => {
    window.sheet.switchView(0, false);
    const kept = cell.isConnected;
    window.sheet.go(0);
    return [kept, cell.isConnected];
  });
  assert.deepEqual(mounted, [true, false]);
  assert.equal(inspect(await id()).cells[0].id, 'intro');
  await mark('C2L2');
  assert.equal(inspect(await id()).cells[0].text, 'ms = [83, 87, 91, 95, 644]');
  await tap('#nbRange');
  await mark('C2L2');
  await tap('#nbRange');
  assert.equal(await id(), '');
  // A range may start below and end above, across cells.
  await tap('#nbRange');
  await mark('C3L1');
  await mark('C2L2');
  assert.match(await id(), /-1\.C2L2-C3L1$/);
  await copies();
  assert.deepEqual(
    inspect(await id()).cells.map((c) => [c.id, c.first, c.last]),
    [['samples', 2, 3], ['median', 1, 1]],
  );
  assert.equal(await count('.nbLine[aria-pressed=true]'), 3);
  await mark('C2O1');
  assert.equal(inspect(await id()).cells[0].result.text, 'Mean: 200 ms\n');
  await tap('#nbRange');
  await mark('C2');
  await mark('C3');
  assert.match(await id(), /-1\.C2-C3$/);
  await page.selectOption('#nbIndex', '3');
  assert.ok(await page.locator('[data-code=C3]').isVisible());
  assert.match(await text('#nbName'), /./);
});

onBoth('formulas, plots, tables and errors', async ({ page, open, tap, mark, id, text, count, copies, fits }) => {
  const { inspect, rich } = await ready;
  await open(rich.file);
  await fits();
  assert.equal(await count('math mfrac'), 1);
  // Nothing is fetched from the network, and the reader is told so.
  assert.match(await text('#data'), /Remote · image unavailable/);
  await tap('.nbRendered:has(math)');
  assert.match(await id(), /C1L3-C1L4$/);
  await tap('.nbSwitch');
  assert.ok(await page.isVisible('.nbLine[data-code=C1L3]'));
  await tap('.nbSwitch');
  assert.equal(await count('.nbImage img'), 2);
  for (const code of ['C1I1', 'C1I2']) {
    await mark(code);
    assert.deepEqual(fs.readFileSync(inspect(await id()).cells[0].result.file), fs.readFileSync('sample.png'));
  }
  assert.ok((await count('.nbCode [class^=tok-k]')) >= 2);
  assert.ok(await page.locator('.nbScroll:has([data-code=C2L1])').evaluate((e) => e.scrollWidth > e.clientWidth));
  await mark('C2O1R1V2');
  assert.equal(inspect(await id()).cells[0].result.value, '0.0700');
  await copies('#id');
  await mark('C2O2R1');
  assert.deepEqual(inspect(await id()).cells[0].result.values, ['Chapter 5 · Δ', '0.0700']);
  await mark('C2O3');
  assert.equal(inspect(await id()).cells[0].result.text, 'fin');
  await tap('details summary');
  await mark('C3O2');
  assert.equal(inspect(await id()).cells[0].result.text, 'Traceback\n  ValueError');
  await mark('C4');
  assert.equal(inspect(await id()).cells[0].text, '');
});

onBoth('hidden answers and outputs side by side', async ({ page, open, tap, text, count }) => {
  const { rich } = await ready;
  await open(rich.file);
  assert.equal(await text('#practice'), 'Hide code and outputs');
  await tap('#practice');
  assert.equal(await text('#practice'), 'Show code and outputs');
  assert.equal(await count('.nbTable:visible'), 0);
  assert.equal(await count('.nbCode:visible'), 0);
  assert.doesNotMatch(await page.textContent('#nbIndex'), /import pandas/);
  await tap('.nbCell:has([data-code=C2]) .nbReveal');
  for (const n of [2, 3]) await tap('.nbCell:has([data-code=C' + n + ']) .nbPin');
  await tap('#compare');
  assert.equal(await count('.nbTable:visible'), 3);
  assert.equal(await count('.nbCode:visible'), 0);
  await tap('#compare');
  assert.equal(await count('.nbTable:visible'), 2);
  await tap('#practice');
  assert.ok(await count('.nbCode:visible'));
  assert.equal(await count('.nbTable:visible'), 3);
});

onBoth('a page is left and found again as it was', async ({ page, open, tap, mark, id, count, fits }) => {
  const { both } = await ready;
  await open(both.file);
  await fits();
  await mark('C1I1');
  const picture = await id();
  await tap('.nbPlot:has([data-code=C1I1]) .nbControl');
  assert.equal(await count('.nbImage.zoom'), 1);
  await tap('.nbCell:has([data-code=C3]) .nbReveal');
  await tap('#tabs button:last-child');
  assert.equal(await id(), '');
  assert.equal(await count('.nbImage'), 0);
  await tap('#tabs button:first-of-type');
  assert.equal(await id(), picture);
  assert.equal(await count('.nbImage.zoom'), 1);
  assert.equal(await page.locator('.nbCell:has([data-code=C3]) .nbReveal').innerText(), 'Show');
});
