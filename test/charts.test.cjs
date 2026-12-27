// Tables from files, and charts whose values keep the address of their cell.
const { assert, fs, load, onBoth, path, references, test } = require('./sandbox.cjs');
const { syncBuiltinESMExports } = require('node:module');

const data = (name) => path.join(references, 'data', name);
const write = (name, text) => (fs.writeFileSync(name, text), path.resolve(name));
const max = Number.MAX_VALUE, min = Number.MIN_VALUE;
const bounds = [
  [[4e15, 0], [4e15 + 1, 1]],
  [[0, -4e15], [1, -4e15 + 1]],
  [[min, min], [2 * min, 2 * min]],
  [[-max, -max], [max, max]],
  [[max, -max], [max, -max]],
  [[1, 1000000], [2, 1000004]],
  [[-1e14, 1e14], [-1e14 + 1, 1e14 + 1]],
];
const ready = (async () => {
  const { build, inspect } = await load('core.mjs');
  const methods = {
    kind: 'chart', title: 'Methods', file: data('methods.csv'), x: 'Dataset', series: 'Method',
    measures: [{ label: 'Accuracy', y: 'Accuracy' }, { label: 'Time', y: 'Seconds', unit: 's' }],
  };
  const sales = write('sales.csv', 'day,sales,rate\n20240115,1234567,0.8234567891\n20240116,7654321.256,0.00000000000123456789\n');
  const years = Array.from({ length: 31 }, (_, i) => [1990 + i, 1000000 + i * 51234.5]);
  const days = [20240130, 20240131, 20240201].map((day, i) => [day, i]);
  return {
    sales: await build(sales),
    table: await build({ kind: 'table', title: 'T', columns: ['a'], rows: [[1234567], [-0.123456789]] }),
    population: await build({ kind: 'chart', title: 'People', columns: ['year', 'people'], rows: years, unit: 'people' }),
    dates: await build({ kind: 'chart', title: 'Days', type: 'line', columns: ['day', 'n'], rows: days }),
    build,
    inspect,
    methods: await build({ pages: [methods] }),
    demand: await build({ pages: [{ kind: 'chart', title: 'Demand', file: data('demand.csv'), unit: 'MWh' }] }),
    axes: await build({
      pages: bounds.map((rows) => ({
        kind: 'chart', title: 'Bounds', type: rows[0][0] === rows[1][0] ? 'point' : 'line', columns: ['x', 'y'], rows,
      })),
    }),
    change: await build({
      pages: [{ kind: 'chart', title: 'Change', columns: ['Name', 'Change'], rows: [['Search', -12], ['Export', 8]], unit: '%' }],
    }),
  };
})();

test('reading a data file', async () => {
  const { readTable } = await load('data.mjs');
  const read = (text, range, name = 'data.csv') => readTable(write(name, text), range);
  const quoted = read('Name;Note;Code\n"A; ""quoted"" one";"two\nlines";007\nB;;012\n');
  assert.deepEqual(quoted.rows, [['A; "quoted" one', 'two\nlines', '007'], ['B', null, '012']]);
  assert.deepEqual(read('\uFEFFa,b\r\n1,2.50\r\n').rows, [[1, 2.5]]);
  const part = read('a,b,c\n1,2,3\n4,5,6\n7,8,9\n', 'B3:C4');
  assert.deepEqual([part.columns, part.rows, part.start], [['b', 'c'], [[5, 6], [8, 9]], 'B3']);
  assert.throws(() => read('a,b\n1,2\n', 'A1:D9'), /outside A2:B2/);
  assert.throws(() => read('a,b\n1,2,3\n'), /row 2 has 3 fields, the header has 2/);
  assert.throws(() => read('a,b\n'), /no data rows/);
  // An empty line is a row of the spreadsheet, except at the end.
  assert.deepEqual(read('a,b\n1,2\n\n3,4\n\n\n').rows, [[1, 2], [null, null], [3, 4]]);
  assert.deepEqual(read('name\tprice, USD\npen\t2\n', undefined, 'data.tsv').columns, ['name', 'price, USD']);
  const objects = read('[{"a":1},{"a":2,"b":{"c":3}}]', undefined, 'data.json');
  assert.deepEqual([objects.columns, objects.rows, objects.start], [['a', 'b'], [[1, null], [2, '{"c":3}']], 'A1']);
  const json = (text) => read(text, undefined, 'data.json');
  for (const text of ['[null]', '[{"a":1},null]', '[{"a":9007199254740993},null]', '[["a"],{"a":1}]', '[1]', '{"a":1}'])
    assert.throws(() => json(text), /expected a JSON array of objects or rows/, text);
  assert.throws(() => json('[["a","b"],[3]]'), /row 2 has 1 fields, the header has 2/);
});

test('a table and a chart track an edit between their reads', async (t) => {
  const { build, inspect } = await ready;
  const file = write('changing.csv', '\uFEFFx,y\na,1\n');
  const read = fs.readFileSync;
  t.after(() => {
    fs.readFileSync = read;
    syncBuiltinESMExports();
  });
  let reads = 0;
  fs.readFileSync = (name, ...args) => {
    const data = read(name, ...args);
    if (name === file && ++reads === 1) write(file, '\uFEFFx,y\na,2\n');
    return data;
  };
  syncBuiltinESMExports();
  const { revision } = await build({ pages: [{ kind: 'table', file }, { kind: 'chart', file }] });
  assert.equal(reads, 2);
  const table = inspect(revision + '-1.B2');
  const chart = inspect(revision + '-2.B2');
  assert.deepEqual([table.values, table.changed], [[[1]], true]);
  assert.deepEqual([chart.values, chart.changed], [[[2]], undefined]);
});

test('a sparse table uses the full header and keeps the selected cell addresses', async () => {
  const { readTable, readTableSource, shorten } = await load('data.mjs');
  const { build, inspect } = await ready;
  const records = Array.from({ length: 26 }, (_, i) => {
    const row = { x: i, id: i + 1, n: -i };
    for (let j = 0; j < 12; j++) row['sensor' + (12 * i + j)] = j;
    return row;
  });
  records[24].id = 3; // A duplicate outside the shown rows.
  records[25].late = 42;
  const file = write('sparse.json', '\uFEFF' + JSON.stringify(records));
  const range = 'B3:LD25';
  const { table } = readTableSource(file, range, { preview: true });
  assert.deepEqual(table, shorten(readTable(file, range)));
  assert.deepEqual([table.total, table.start, table.cut], [26, 'B3', 'Rows 3–22 of 25.']);
  assert.equal(readTableSource(file, range).table.rows.length, 23);
  assert.equal(readTableSource(file, 'B3:C25', { preview: true }).table.rows.length, 23);
  const page = { kind: 'table', file, range, key: 'id' };
  const { revision } = await build({ pages: [page, { kind: 'chart', file, type: 'line', y: 'late' }] });
  const part = inspect(revision + '-1.B21-C22');
  assert.deepEqual([part.keys, part.values], [['21', '22'], [[21, -20], [22, -21]]]);
  assert.throws(() => inspect(revision + '-1.B23'), /Invalid cell range/);
  assert.deepEqual(inspect(revision + '-2.LD26').values, [[42]]);
  await assert.rejects(build({ ...page, key: 'late' }), /distinct key/);
  const original = await build(page);
  records[25].late++;
  write(file, '\uFEFF' + JSON.stringify(records));
  assert.equal(inspect(original.revision + '-1.B3').changed, true);
  assert.notEqual((await build(page)).revision, original.revision);
  write(file, JSON.stringify([...records, null]));
  await assert.rejects(build({ ...page, range: 'A1:A99' }), /expected a JSON array/);
});

// A number that would change on its way to the reader stays text.
test('values stay what the file says', async () => {
  const { readTable } = await load('data.mjs');
  const { build, inspect } = await ready;
  const read = (text, name = 'codes.csv') => readTable(write(name, text)).rows;
  const id = '12345678901234567890';
  assert.deepEqual(read('id,part,rate\n' + id + ',1E5,1e-05\n98765432109876543210,3E8,2.5E3\n'), [[id, '1E5', 0.00001], ['98765432109876543210', '3E8', 2500]]);
  assert.deepEqual(read('[{"id":' + id + ',"n":7}]', 'codes.json'), [[id, 7]]);
  const { revision } = await build('codes.csv');
  assert.deepEqual(inspect(revision + '-1.A2').values, [[id]]);
  // Also in a spec with its rows inside.
  write('spec.json', '{"kind":"table","title":"T","columns":["id"],"rows":[[' + id + ']]}');
  assert.deepEqual(inspect((await build('spec.json')).revision + '-1.A1').values, [[id]]);
});

test('JSON keeps unsafe integer literals as text', async () => {
  const { parseJson } = await load('data.mjs');
  assert.equal(parseJson('9007199254740992'), '9007199254740992');
  assert.equal(parseJson(' \n-9007199254740993'), '-9007199254740993');
  assert.deepEqual(parseJson('[-9007199254740992]'), ['-9007199254740992']);
  assert.deepEqual(parseJson('[0,9007199254740993]'), [0, '9007199254740993']);
  const huge = '9'.repeat(320);
  assert.deepEqual(parseJson('{"n":' + huge + '}'), { n: huge });
  for (const text of [
    '{"n":1,"n":[-0,999999999999999,0.1234567890123456789,1e20,"9007199254740993"]}',
    '[-0,9007199254740991,-9007199254740991,9007199254740993e0]',
    '{"id":9007199254740993,"id":9007199254740992.0}',
  ]) assert.deepEqual(parseJson(text), JSON.parse(text));
  assert.deepEqual(parseJson('{"id":9007199254740992.0,"\\u0069d":9007199254740993}'), { id: '9007199254740993' });
  for (const text of ['[01]', '[1e]', '[1,]', '[09007199254740993]', '[9007199254740993e]', '[9007199254740993,]'])
    assert.throws(() => parseJson(text), SyntaxError);
});

test('adjacent JSON IDs stay distinct in table keys and chart labels', async () => {
  const { build, inspect } = await ready;
  const ids = ['9007199254740992', '9007199254740993'];
  const text = '[{"id":9007199254740992,"n":1},{"id":9007199254740993,"n":2}]';
  const file = write('ids.json', '\uFEFF' + text);
  const { revision } = await build({ pages: [{ kind: 'table', file, key: 'id' }, { kind: 'chart', file }] });
  const table = inspect(revision + '-1.A1-A2');
  assert.deepEqual(table.keys, ids);
  assert.deepEqual(table.values, [[ids[0]], [ids[1]]]);
  assert.equal(table.changed, undefined);
  const chart = inspect(revision + '-2.M1S1');
  assert.deepEqual(chart.series[0].values, [[ids[0], 1], [ids[1], 2]]);
  assert.equal(chart.changed, undefined);
  write(file, text);
  assert.equal(inspect(revision + '-2.A2').changed, true);
});

onBoth('numbers as people read them', async ({ page, open, mark, text, fits }) => {
  const { sales, table, population, dates } = await ready;
  await open(sales.file);
  assert.deepEqual(await page.locator('td').allInnerTexts(), ['20240115', '1234567', '0.823457', '20240116', '7654321.26', '1.23457e-12']);
  await mark('C2');
  assert.match(await text('#summary'), /0\.8234567891$/);
  await fits();
  // Someone wrote these for a reader, so they get separators.
  await open(table.file);
  assert.deepEqual(await page.locator('td').allInnerTexts(), ['1,234,567', '−0.123457']);
  await open(population.file);
  await page.locator('#data svg text', { hasText: '2M' }).waitFor();
  const labels = await page.locator('#data svg text').allTextContents();
  assert.ok(['1990', '2010', '2020', '2M'].every((s) => labels.includes(s)) && !labels.includes('2K'), labels.join(' '));
  await page.locator('.chartBody svg').press('ArrowRight');
  await page.locator('.chartBody svg').press('ArrowRight');
  assert.equal(await text('#summary'), '1991 · 1,051,234.5 people');
  // Days written as one number are as far apart as they are in the calendar.
  await open(dates.file);
  await page.locator('.dot').nth(2).waitFor();
  const [a, b, c] = await page.locator('.dot').evaluateAll((all) => all.map((el) => Number(el.getAttribute('cx'))));
  assert.ok(Math.abs(b - a - (c - b)) < 0.5, [a, b, c].join(' '));
  assert.ok((await page.locator('#data svg text').allTextContents()).includes('20240130'));
});

test('rules of a chart', async () => {
  const { build } = await ready;
  const chart = (p) => build({ pages: [{ kind: 'chart', title: 'T', columns: ['x', 'y', 'z'], rows: [['a', 1, 'k'], ['b', 2, 'l']], ...p }] });
  await assert.rejects(chart({ y: 'speed' }), /y names “speed”\. Columns: x, y, z/);
  await assert.rejects(chart({ y: 'z' }), /holds no numbers/);
  await assert.rejects(chart({ rows: [['a', 1, 'k'], ['a', 2, 'k']] }), /several values for one x/);
  await assert.rejects(chart({ type: 'pie' }), /bar, stacked, line or point/);
  await assert.rejects(chart({ type: 'stacked', rows: [['a', -1, 'k']] }), /zero or more/);
  const many = Array.from({ length: 9 }, (_, i) => ['a', i, 's' + i]);
  await assert.rejects(chart({ rows: many, series: 'z' }), /9 series are too many/);
});

onBoth('grouped bars', async ({ page, open, tap, mark, id, text, count, copies, fits }) => {
  const { inspect, methods } = await ready;
  await open(methods.file);
  await fits();
  assert.deepEqual(await page.locator('.legend button').allInnerTexts(), ['Baseline', 'Fine-tuned', 'Ensemble']);
  assert.equal(await count('#data [data-code^=C]'), 9);
  await tap('.chartTop .tabs button:last-child');
  await mark('D5');
  assert.equal(await text('#summary'), 'Baseline\nNews topics · 1.9 s');
  assert.equal(await text('#detail'), 'Fine-tuned 6.2 s · Ensemble 15.4 s');
  const bar = await id();
  const found = inspect(bar);
  assert.deepEqual([found.measure, found.unit, found.values, found.source], ['Time', 's', [[1.9]], data('methods.csv')]);
  assert.deepEqual(found.row, { Dataset: 'News topics', Method: 'Baseline', Accuracy: 0.88, Seconds: 1.9 });
  await copies();
  // The same value has the same ID in the table.
  await tap('.chartTop .plain');
  assert.equal(await page.getAttribute('td button[aria-pressed=true]', 'data-code'), 'D5');
  assert.equal(await id(), bar);
  await tap('.chartTop .plain');
  await tap('#clear');
  await tap('.legend button:nth-child(2)');
  const series = inspect(await id());
  assert.deepEqual(series.series, [{ label: 'Fine-tuned', values: [['Reviews', 3.9], ['News topics', 6.2], ['Support tickets', 3.9]] }]);
});

onBoth('a line over time', async ({ page, phone, open, tap, id, text, drag, fits }) => {
  const { inspect, demand } = await ready;
  await open(demand.file);
  await fits();
  const { x, y, width, height } = await page.locator('.chartBody svg').boundingBox();
  const at = { x: x + width * 0.55, y: y + height * 0.4 };
  await (phone ? page.touchscreen.tap(at.x, at.y) : page.mouse.click(at.x, at.y));
  assert.match(await id(), /-1\.[BC]\d+$/);
  const one = inspect(await id());
  assert.equal(one.unit, 'MWh');
  assert.match(one.row.Day, /^2026-/);
  await tap('#clear');
  await drag({ x: x + width * 0.3, y: y + 60 }, { x: x + width * 0.6, y: y + 80 });
  assert.match(await id(), /-1\.M1X\d+-X\d+$/);
  const stretch = inspect(await id());
  assert.deepEqual(stretch.series.map((s) => s.label), ['Observed', 'Model']);
  assert.ok(stretch.from < stretch.to);
  assert.equal(stretch.series[0].values.at(-1)[0], stretch.to);
  assert.equal(await text('#summary'), stretch.from + ' – ' + stretch.to);
  if (phone) return;
  // Every value is within reach of the keyboard.
  await tap('#clear');
  await page.locator('.chartBody svg').press('ArrowRight');
  assert.equal(await id(), demand.revision + '-1.B2');
  await page.locator('.chartBody svg').press('ArrowRight');
  assert.equal(await id(), demand.revision + '-1.B3');
  await page.locator('.chartBody svg').press('ArrowUp');
  assert.equal(await id(), demand.revision + '-1.C3');
});

test('split points keep first-seen labels, column order and original cells', async () => {
  const { chartSeries, inspectChart, prepareChart } = await load('data.mjs');
  const page = prepareChart({
    type: 'point', series: 'group', measures: [{ y: 'b' }, { label: 'Both', y: ['a', 'b'] }],
  }, {
    columns: ['x', 'group', 'a', 'b'], start: 'C7',
    rows: [[3, null, null, 9], [2, 2, 5, null], [2, null, 6, null], [2, '—', 7, null], [1, { text: '2' }, 4, null]],
  });
  assert.deepEqual(chartSeries(page, 1), {
    xs: [1, 2, 3],
    series: [
      { label: '— · a', points: [{ x: 1, value: 6, code: 'E9', row: 2 }, { x: 1, value: 7, code: 'E10', row: 3 }] },
      { label: '2 · a', points: [{ x: 0, value: 4, code: 'E11', row: 4 }, { x: 1, value: 5, code: 'E8', row: 1 }] },
      { label: '— · b', points: [{ x: 2, value: 9, code: 'F7', row: 0 }] },
    ],
  });
  assert.deepEqual(inspectChart(page, 'M2S2').series, [{ label: '2 · a', values: [[1, 4], [2, 5]] }]);
  assert.deepEqual(inspectChart(page, 'M2X2-X3').series, [
    { label: '— · a', values: [[2, 6], [2, 7]] },
    { label: '2 · a', values: [[2, 5]] },
    { label: '— · b', values: [[3, 9]] },
  ]);
});

test('sparse charts read each split label once and count only nonempty series', async () => {
  const { chartSeries, prepareChart } = await load('data.mjs');
  let reads = 0;
  const rows = Array.from({ length: 100 }, (_, i) => {
    const group = { get text() { reads++; return String(i); } };
    return [i, group, i < 3 ? i : null, i === 99 ? i : null];
  });
  const table = { columns: ['x', 'group', 'a', 'b'], start: 'A2', rows };
  const prepare = () => prepareChart({ type: 'line', series: 'group' }, table);
  const page = prepare();
  assert.equal(reads, rows.length);
  const { xs, series } = chartSeries(page);
  assert.equal(xs.length, 100);
  assert.deepEqual(series.map((s) => s.label), ['0 · a', '1 · a', '2 · a', '99 · b']);
  for (const row of rows) row[2] = 1;
  assert.throws(prepare, { message: '101 series are too many to tell apart. Show 8 or fewer.' });
});

onBoth('values below zero', async ({ open, mark, text, page }) => {
  const { change } = await ready;
  await open(change.file);
  await mark('B2');
  assert.equal(await text('#summary'), 'Search · −12%');
  const [down, up] = await page.locator('#data .column').evaluateAll((all) => all.map((el) => el.getBoundingClientRect()).map((r) => [r.top, r.bottom]));
  assert.ok(Math.abs(down[0] - up[1]) < 2, 'Both bars start at zero');
});

onBoth('numeric axes keep close and extreme values in the plot', async ({ page, open, tap, id, drag, fits }) => {
  const { axes, inspect } = await ready;
  // Stop a regression before a stalled grid index can fill the browser's heap.
  await page.addInitScript(() => {
    const precision = Number.prototype.toPrecision;
    let ticks = 0;
    Number.prototype.toPrecision = function (digits) {
      if (digits === 12 && ++ticks > 256) throw Error('Too many chart ticks');
      return precision.call(this, digits);
    };
  });
  await open(axes.file);
  const plot = page.locator('.chartBody svg');
  for (const [i, rows] of bounds.entries()) {
    if (i) await tap('#next');
    const [[a, c], [b, d]] = rows;
    await fits();
    const { dots, xs, ys } = await plot.evaluate((svg) => {
      const dots = [...svg.querySelectorAll('.dot')].map((el) => [el.cx.baseVal.value, el.cy.baseVal.value]);
      const axis = (anchor) => [...svg.querySelectorAll('text[text-anchor=' + anchor + ']')].map((el) => {
        const { x, width } = el.getBBox();
        return [el.textContent, x, x + width];
      });
      return { dots, xs: axis('middle'), ys: axis('end') };
    });
    const { width, height } = await plot.boundingBox();
    assert.equal(dots.length, 2);
    for (const [cx, cy] of dots) assert.ok(cx > 0 && cx < width && cy > 0 && cy < height, JSON.stringify(rows));
    assert.ok(a === b ? dots[0][0] === dots[1][0] : dots[0][0] < dots[1][0]);
    assert.ok(c === d ? dots[0][1] === dots[1][1] : dots[0][1] > dots[1][1]);
    assert.ok(xs.length >= (a === b ? 1 : 2) && ys.length >= 2);
    for (const labels of [xs, ys]) {
      assert.equal(new Set(labels.map(([s]) => s)).size, labels.length);
      for (const [, l, r] of labels) assert.ok(l >= -1 && r <= width + 1, JSON.stringify(labels));
    }
    for (let i = 1; i < xs.length; i++) assert.ok(xs[i - 1][2] < xs[i][1], JSON.stringify(xs));
  }

  // Select both endpoints and their range on the last chart, whose ticks used to coincide.
  const prefix = axes.revision + '-' + bounds.length + '.';
  await plot.press('ArrowRight');
  assert.equal(await id(), prefix + 'B2');
  await tap('.dot[data-code=B3]');
  const second = await id();
  assert.equal(second, prefix + 'B3');
  assert.deepEqual(inspect(second).values, [[1e14 + 1]]);
  await tap('.chartTop .plain');
  assert.equal(await page.getAttribute('td button[aria-pressed=true]', 'data-code'), 'B3');
  assert.equal(await id(), second);
  await tap('#clear');
  await tap('.chartTop .plain');
  const { x, y, width } = await plot.boundingBox();
  await drag({ x: x + 10, y: y + 60 }, { x: x + width - 10, y: y + 60 });
  assert.equal(await id(), prefix + 'M1X1-X2');
  assert.deepEqual(inspect(await id()).series[0].values, bounds.at(-1));
});
