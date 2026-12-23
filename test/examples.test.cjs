// Every example in the documentation works exactly as written, in a reply and on a phone.
const { assert, fs, load, path, references, sample, test } = require('./sandbox.cjs');

const docs = ['inputs.md', ...fs.readdirSync(path.join(references, 'kinds')).map((name) => 'kinds/' + name)];
test('documented examples', { concurrency: 3 }, async (t) => {
  const { check } = await load('check.mjs');
  const examples = docs.flatMap((doc) =>
    [...fs.readFileSync(path.join(references, doc), 'utf8').matchAll(/```json\n([\s\S]*?)```/g)].map((m, i) => [doc + ' ' + (i + 1), m[1]]),
  );
  assert.ok(examples.length > 20);
  await Promise.all(
    examples.map(([name, example]) =>
      t.test(name, async () => assert.deepEqual((await check(JSON.parse(example), references)).problems, [])),
    ),
  );
});

// A phone opens the capture made for phones first. The other one still has its turn.
test('check looks at every page at both widths', async () => {
  const { check } = await load('check.mjs');
  const { images } = await check({ kind: 'web', file: 'data/booking.html' }, references);
  assert.deepEqual(images.map((i) => i.name + ' ' + i.title), ['desktop Desktop', 'phone Desktop', 'desktop Phone', 'phone Phone']);
  assert.equal(new Set(images.map((i) => fs.readFileSync(i.file, 'base64'))).size, 4);
});

// The reader's browser leaves images far below for later. `check` cannot wait for that moment.
test('check reaches a plot far down a notebook', async () => {
  const { check } = await load('check.mjs');
  sample('color=blue:size=90x60', '-frames:v', '1', 'plot.png');
  const plot = { output_type: 'display_data', data: { 'image/png': fs.readFileSync('plot.png', 'base64') } };
  const cells = Array.from({ length: 40 }, (_, i) => ({ cell_type: 'code', source: 'step()\n'.repeat(20), outputs: i < 39 ? [] : [plot] }));
  fs.writeFileSync('long.ipynb', JSON.stringify({ nbformat: 4, cells }));
  assert.deepEqual((await check('long.ipynb')).problems, []);
});
