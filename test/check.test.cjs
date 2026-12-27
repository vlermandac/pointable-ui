// Marks sampled together by check, and marks a reader sends later.
const { assert, fs, load, path, references, test } = require('./sandbox.cjs');

test('check parses once per group and keeps each mark’s error in order', async (t) => {
  const { archive, checkMarks, inspect } = await load('core.mjs');
  fs.writeFileSync('values.csv', 'Name,Value\nA,1\nB,2\n');
  const { revision, dir } = await archive({ file: 'values.csv' }, process.cwd());
  const raw = fs.readFileSync(path.join(dir, 'manifest.json'), 'utf8');
  const parse = t.mock.method(JSON, 'parse');
  const parses = () => parse.mock.calls.filter(({ arguments: [s] }) => s === raw).length;
  const tried = new Set();
  const page = revision + '-1';
  const ids = [page + '.A2', 'bad', revision + '-2.A2', page + '-A2', page + '.Z2', page + '.B2'];
  assert.deepEqual(checkMarks(ids, tried), [
    'bad does not resolve: Expected a mark such as M3B72E-1.2',
    revision + '-2.A2 does not resolve: Page not found',
    page + '-A2 does not resolve: Expected a dot before the last part',
    page + '.Z2 does not resolve: Invalid cell range',
  ]);
  assert.equal(parses(), 1);
  assert.deepEqual(checkMarks([...ids, page + '.B3'], tried), []);
  assert.equal(parses(), 2);

  const id = page + '.B2';
  assert.equal(inspect(id).changed, undefined);
  fs.writeFileSync('values.csv', 'Name,Value\nA,9\nB,2\n');
  const mark = inspect(id);
  assert.equal(mark.changed, true);
  assert.deepEqual(mark.values, [[1]]);
  assert.equal(parses(), 4);
});

test('even within one group check verifies old manifests and page-numbered media for every mark', async () => {
  const { checkMarks, store } = await load('core.mjs');
  const { hash } = await load('tools.mjs');
  const file = path.join(references, 'data/cover-1.webp');
  const zones = [{ rect: [0, 0, 1, 1] }, { rect: [0, 0, 0.5, 0.5] }];
  const pages = [{ kind: 'image', file, sha256: hash(fs.readFileSync(file)), width: 100, height: 100, zones }];
  function save(version, length) {
    const raw = JSON.stringify({ version, pages });
    const revision = 'M' + hash(raw).slice(0, length).toUpperCase();
    const dir = path.join(store(), revision);
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, 'manifest.json'), raw);
    fs.copyFileSync(file, path.join(dir, '1.webp'));
    return { dir, page: revision + '-1.' };
  }
  const old = save(undefined, 5), longer = save(1, 6);
  const media = path.join(longer.dir, '1.webp');
  function* marks() {
    yield old.page + '1';
    fs.appendFileSync(path.join(old.dir, 'manifest.json'), ' ');
    yield old.page + '2';
    yield longer.page + '1';
    fs.copyFileSync(path.join(references, 'data/cover-2.webp'), media);
    yield longer.page + '2';
  }
  assert.deepEqual(checkMarks(marks(), new Set()), [
    old.page + '2 does not resolve: Snapshot changed: ' + old.dir,
    longer.page + '2 does not resolve: Snapshot media changed: ' + media,
  ]);
});
