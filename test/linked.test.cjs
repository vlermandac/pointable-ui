// Linked views: the same thing in a chart, a table and a flow, joined by stable keys.
const { assert, fs, json, load, onBoth, path, references, test } = require('./sandbox.cjs');

const example = path.join(references, 'example.json');
// The same data in another order, with a table that starts far down the sheet.
const shuffled = json(example);
{
  const [chart, table, flow] = shuffled.pages;
  table.keys.reverse();
  table.rows.reverse();
  table.start = 'Z10';
  flow.items.reverse();
  table.keys[1] = flow.items[1].ref = 'PRIVATE-KEY';
  chart.items[2].ref = 'PRIVATE-KEY';
}
const ready = (async () => {
  const { build, inspect } = await load('core.mjs');
  return { build, inspect, linked: await build(example), reordered: await build(shuffled) };
})();

test('rules of linked views', async () => {
  const { build, linked, reordered } = await ready;
  const change = (work) => {
    const spec = structuredClone(shuffled);
    work(spec);
    return build(spec);
  };
  assert.notEqual((await change((s) => delete s.layout)).revision, reordered.revision);
  await assert.rejects(change((s) => (s.pages[1].keys[1] = 'other')), /keys must match/);
  await assert.rejects(change((s) => delete s.pages[1].keys), /keyed table/);
  await assert.rejects(change((s) => (s.layout = 'unknown')), /layout is/);
  assert.doesNotMatch(fs.readFileSync(reordered.file, 'utf8'), /PRIVATE-KEY/);
  assert.doesNotMatch(fs.readFileSync(linked.file, 'utf8'), /"render"/);
});

onBoth('linked views', async ({ page, open, tap, id, copies, count, fits }) => {
  const { inspect, linked, reordered } = await ready;
  const at = linked.revision + '-';
  const third = '.measurements button:nth-child(3)';
  await open(linked.file);
  await fits();
  await tap('#data [data-code="3"]');
  assert.equal(await id(), at + '1.3');
  await tap('#addMark');
  await tap('#data [data-code="3"]');
  await tap(third);
  assert.equal(await id(), at + '2.C4');
  assert.equal(await count('[aria-pressed=true][data-code], [aria-pressed=true][data-id]'), 1);
  await tap('#addMark');
  await tap('#data [data-code="3"]');
  await tap('#linked > button');
  assert.equal(await id(), at + '3.3');
  await tap('#addMark');
  await tap('#list li:nth-child(2) button:first-child');
  assert.equal(await id(), at + '2.C4');
  assert.equal(await page.locator(third).getAttribute('aria-pressed'), 'true');
  await tap('#list li:nth-child(3) button:last-child');
  await copies('#copyList', at + '1.3\n' + at + '2.C4');

  await open(reordered.file);
  await tap('#data [data-code="3"]');
  await tap(third);
  const cell = inspect(await id());
  assert.equal(cell.range, 'AB11');
  assert.deepEqual(cell.values, [[31]]);
  await tap('#linked > button');
  assert.equal(inspect(await id()).item.ref, 'PRIVATE-KEY');
  await fits();
});
