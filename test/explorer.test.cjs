// Explorer: live results at chosen inputs, where each mark remembers its settings.
const { assert, fs, json, load, onBoth, path, references, test } = require('./sandbox.cjs');

const fixture = path.join(references, 'explorer.json');
const [model] = json(fixture).pages;
const { controls, records } = model;
const both = {
  ...model,
  notebook: undefined,
  controls: [...controls, { key: 'weight', label: 'Weight', values: [0, 2, 5], start: 2 }],
  metrics: [
    { label: 'Test', expression: ['mul', 'weight', ['sub', 'p', 'threshold']] },
    { label: 'Div', expression: ['div', 1, 'weight'] },
  ],
};
const ready = (async () => {
  const { build, inspect } = await load('core.mjs');
  const sheet = await build(fixture);
  return { build, inspect, sheet, prefix: sheet.revision + '-1.', multi: await build({ pages: [both] }) };
})();

test('rules and results of a model', async () => {
  const { build, inspect, sheet, prefix } = await ready;
  const { prepareExplorer, simulate } = await load('explorer.mjs');
  assert.doesNotMatch(fs.readFileSync(sheet.file, 'utf8'), /"ref":"p0"/);
  const prepared = prepareExplorer(both);
  assert.equal(prepared.initial, 16);
  assert.deepEqual(simulate(prepared, 28, 2, 0).settings, { threshold: 0.6, weight: 5 });
  assert.equal(simulate(prepared, 5, 0, 1).aggregate, null);
  assert.throws(() => prepareExplorer({ ...model, metrics: [{ ...model.metrics[0], expected: 5 }] }), /initial aggregate/);
  for (const expression of [['unknown', 1], ['sub', 1], ['abs', 'missing'], ['constructor', 1], null])
    assert.throws(() => prepareExplorer({ ...model, metrics: [{ label: 'bad', expression }] }));
  assert.throws(() => prepareExplorer({ ...model, records: records.concat(records[0]) }));
  assert.throws(() => prepareExplorer({ ...model, controls: [...controls, ...controls] }));
  await assert.rejects(build({ pages: [model] }), /Missing notebook/);
  for (const code of ['S11G0R1M1', 'S6G1R4M1', 'S1G0R0M3', 'S0G3R0M2', 'S0G0R6M2', 'S00G0R0M1']) assert.throws(() => inspect(prefix + code), code);
});

onBoth('settings travel with the mark', async ({ page, open, tap, id, text, count, copies, fits }) => {
  const { inspect, sheet, prefix } = await ready;
  const simulation = async () => inspect(await id()).simulation;
  const slider = page.locator('#control0');
  await open(sheet.file);
  assert.equal(await text('.expControls output'), '0.5');
  await fits();
  await tap('.expTotal');
  const total = await id();
  assert.equal(total, prefix + 'S5G0R0M1');
  assert.equal((await simulation()).value, 4);
  await tap('#addMark');
  await tap('.expTotal');
  const row = await page.locator('.expRow').first().elementHandle();
  await slider.press('ArrowRight');
  assert.ok(await row.evaluate((el) => el.isConnected));
  // A selected result follows the setting, and the earlier mark keeps its own.
  assert.equal(await id(), prefix + 'S6G0R0M1');
  const reduced = await simulation();
  assert.deepEqual([reduced.value, reduced.baseline.value, reduced.baseline.settings.threshold], [3, 4, 0.5]);
  assert.match(await text('.expTotal'), /−1/);
  await copies();
  assert.equal(inspect(total).simulation.value, 4);
  await tap('#clear');
  await tap('[data-code=S6G0R2M1]');
  await slider.press('ArrowLeft');
  assert.equal(await id(), prefix + 'S5G0R2M1');
  await slider.press('ArrowRight');
  const second = await simulation();
  assert.deepEqual([second.value, second.baseline.value], [0, 1]);

  await page.getByLabel('Group', { exact: true }).selectOption('2');
  assert.equal(await id(), '');
  await page.getByLabel('Metric', { exact: true }).selectOption('1');
  assert.equal(await count('.expRow'), 2);
  await tap('.expFilters button');
  await tap('.expRow:last-child');
  const token = await id();
  assert.equal(token, prefix + 'S6G2R5M2');
  const info = await simulation();
  assert.deepEqual([info.record.ref, info.settings.threshold, info.group, info.baseline.value, info.notebook.id], ['p4', 0.6, 'Group 2', 0.4, 'criterion']);
  assert.ok(Math.abs(info.value - 0.3) < 1e-9);
  await copies();
  await tap('.expFilters button');
  assert.equal(await id(), token);
  assert.equal(await count('.expBar[aria-pressed=true]'), 1);

  // The formula's own cell, and back to the same settings.
  await tap('#addMark');
  await tap('.expSource');
  assert.match(await id(), /-2\.C2$/);
  await tap('.expBack');
  assert.equal(await count('.expBar'), 2);
  await tap('.expRow:last-child');
  assert.equal(await id(), token);
  await tap('.expReset');
  assert.equal(await id(), prefix + 'S5G2R5M2');
  assert.equal(await count('.bar.reference'), 0);
  await tap('#clear');
  await tap('#list li:first-child button:first-child');
  assert.equal(await id(), total);
  assert.equal(await slider.inputValue(), '5');
  assert.equal(await count('.expBar'), 5);
}, { phone: { width: 320, height: 740 } });

onBoth('several settings', async ({ page, open, tap, id, fits }) => {
  const { inspect, multi } = await ready;
  await open(multi.file);
  await page.locator('#control1').press('End');
  await page.locator('#control0').press('ArrowRight');
  await tap('.expTotal');
  assert.deepEqual(inspect(await id()).simulation.settings, { threshold: 0.6, weight: 5 });
  await page.locator('#control1').press('Home');
  await page.getByLabel('Metric', { exact: true }).selectOption('1');
  assert.ok(await page.isDisabled('.expTotal'));
  await fits();
}, { phone: { width: 320, height: 740 } });
