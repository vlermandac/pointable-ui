// Guides: one step at a time, points that can be dragged, and the cell behind each step.
const { assert, fs, json, load, onBoth, path, references, test } = require('./sandbox.cjs');

const fixture = path.join(references, 'guide.json');
const [guide, source] = json(fixture).pages;
source.file = path.join(references, source.file);
const ready = (async () => {
  const { build, inspect } = await load('core.mjs');
  const sheet = await build(fixture);
  const steps = guide.steps.map(({ values, ...step }) => step);
  return { build, inspect, sheet, prefix: sheet.revision + '-1.', plain: await build({ pages: [{ ...guide, diagram: undefined, steps }, source] }) };
})();

test('rules and geometry', async () => {
  const { build, sheet } = await ready;
  const { inspectGuide, prepareGuide } = await load('guide.mjs');
  const { pages } = json(path.join(sheet.dir, 'manifest.json'));
  assert.doesNotMatch(fs.readFileSync(sheet.file, 'utf8'), /residual-PA|projected-point|projection\.ipynb/);
  for (let i = 0; i < 24; i++) {
    const x = (i % 6) + 1,
      y = Math.floor(i / 6) + 1;
    const slice = inspectGuide(pages[0], 'D3S' + i + 'E3', pages);
    assert.deepEqual(slice.settings, { x, y });
    assert.deepEqual(slice.values.map((v) => v.value), [(x - y) / 2, (y - x) / 2, 0]);
    assert.equal(slice.points.at(-1).x, (x + y) / 2);
    assert.deepEqual([slice.notebook.id, slice.target.ref], ['residual', 'residual-PA']);
  }
  for (const invalid of ['D0S1', 'D1S0P4', 'D1S0E3', 'D1S24', 'D2S03', 'D4S1', 'D3S0E0'])
    assert.throws(() => inspectGuide(pages[0], invalid, pages), invalid);
  for (const change of [
    (d) => (d.points[1].x = 'unknown'),
    (d) => (d.edges[2].since = 1),
    (d) => (d.derived[0].expression = ['div', 1, ['sub', 'x', 2]]),
    (d) => (d.bounds[2] = 5),
    (d) => (d.points[0].key = 'p'),
  ]) {
    const copy = structuredClone(guide);
    change(copy.diagram);
    assert.throws(() => prepareGuide(copy), String(change));
  }
  const bad = structuredClone(guide);
  bad.steps[1].notebook.lines = [1, 90];
  await assert.rejects(build({ pages: [bad, source] }), /Missing guide/);
});

onBoth('steps, points and their cells', async ({ page, phone, open, tap, id, text, count, copies, drag, fits }) => {
  const { inspect, sheet, prefix, plain } = await ready;
  const next = '.guideNav button:last-child',
    prev = '.guideNav button:first-child',
    knob = '.guidePoint.movable';
  await open(sheet.file);
  await fits();
  assert.equal(await id(), '');
  assert.ok(await page.isDisabled(prev));
  await tap(page.locator('.guideLegend button:visible').filter({ hasText: 'O → A · Vector OA' }));
  assert.equal(inspect(await id()).guide.target.ref, 'vector-OA');
  await tap('.guideStep');
  assert.equal(await id(), prefix + 'D1S4');
  await tap('#clear');
  await tap('.guideSource');
  assert.match(await id(), /-2\.C2L1-C2L2$/);
  assert.equal(inspect(await id()).cells[0].text, 'x, y = 5, 1\nA = (x, y)');
  await tap('.expBack:has-text("Step 1")');
  // Moving on is not a mark.
  await tap(next);
  assert.equal(await text('.guideNav span, .guideNav output, .guideNav strong'), 'Step 2 of 3');
  assert.equal(await id(), '');

  // In the fixture O=(0,0) and U=(5,5). Drag A from (5,1) to (2,4).
  const [from, to] = await page.locator('.guidePlot').evaluate((svg) => {
    const at = (name) => new DOMPoint(0, 0).matrixTransform(svg.querySelector('.guidePoint[aria-label^="' + name + ' "]').getScreenCTM());
    const [o, a, u] = ['O', 'A', 'U'].map(at);
    return [{ x: a.x, y: a.y }, { x: o.x + ((u.x - o.x) * 2) / 5, y: o.y + ((u.y - o.y) * 4) / 5 }];
  });
  await drag(from, to);
  const point = await id();
  assert.equal(point, prefix + 'D2S19P2');
  assert.deepEqual(inspect(point).guide.settings, { x: 2, y: 4 });
  await tap('#addMark');
  if (phone) {
    // A call or a gesture of the system interrupts the drag: nothing moves.
    const session = await page.context().newCDPSession(page);
    for (const [type, touchPoints] of [['touchStart', [to]], ['touchMove', [from]], ['touchCancel', []]])
      await session.send('Input.dispatchTouchEvent', { type, touchPoints });
    await session.detach();
    assert.match(await page.getAttribute(knob, 'aria-label'), /\(2; 4\)/);
  }
  await page.locator(knob).press('ArrowRight');
  assert.equal(await id(), prefix + 'D2S20P2');
  await tap('#clear');
  await tap(next);
  assert.ok(await page.isDisabled(next));
  await fits();
  await tap('.guided details summary');
  await tap('.guideLegend button:has-text("Residual")');
  const edge = await id();
  assert.equal(edge, prefix + 'D3S20E3');
  assert.deepEqual(inspect(edge).guide.values.map((r) => r.value), [-0.5, 0.5, 0]);
  await copies();
  await tap('#addMark');
  await copies('#copyList', point + '\n' + edge);
  await tap('.guideSource');
  assert.match(await id(), /-2\.C4$/);
  await tap('.expBack:has-text("Step 3")');
  await tap('#list li:first-child button:first-child');
  assert.equal(await id(), point);
  assert.equal(await page.getAttribute(knob, 'aria-pressed'), 'true');
  // A reset takes the selected point back with it.
  await tap('.guideNav button:has-text("Reset")');
  assert.equal(await id(), prefix + 'D2S4P2');
  for (let i = 0; i < 4; i++) await page.locator(knob).press('ArrowLeft');
  assert.equal(await id(), prefix + 'D2S0P2');
  await tap('#clear');
  await tap('.guided details summary');
  await tap('.guideLegend button:has-text("P (")');
  assert.equal(await id(), prefix + 'D2S0P4');
  await tap('#clear');
  await tap(prev);
  assert.equal(await count('.guidePoint'), 3);

  // Without a figure, each step shows its lines.
  await open(plain.file);
  assert.match(await text('.guideSnippet'), /A = \(x, y\)/);
  await tap(next);
  await tap('.guideStep');
  assert.equal(inspect(await id()).guide.notebook.id, 'projection');
  await fits();
}, { phone: { width: 320, height: 740 } });
