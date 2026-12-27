const children = require('node:child_process');
const { syncBuiltinESMExports } = require('node:module');
const { assert, fs, load, path, references, sample, test } = require('./sandbox.cjs');

function wrap(t, module, name, wrapper) {
  const original = module[name];
  module[name] = wrapper(original);
  syncBuiltinESMExports();
  t.after(() => {
    module[name] = original;
    syncBuiltinESMExports();
  });
}

test('the viewer gets the bytes that passed verification', async (t) => {
  const { archive, open, inspect } = await load('core.mjs');
  const { revision, dir } = await archive({ file: 'cover-1.webp', zones: [[0, 0, 1, 1]] }, path.join(references, 'data'));
  const file = path.join(dir, '1.webp');
  const original = fs.readFileSync(file);
  const replacement = Buffer.from(original);
  replacement[replacement.length - 1] ^= 1;
  let reads = 0;
  wrap(t, fs, 'readFileSync', (read) => (...args) => {
    const bytes = read(...args);
    if (args[0] === file && ++reads === 1) fs.writeFileSync(file, replacement);
    return bytes;
  });
  const { sheets } = await open(revision);
  assert.equal(reads, 1);
  assert.equal(sheets[0].src, 'data:image/webp;base64,' + original.toString('base64'));
  await assert.rejects(open(revision), /Snapshot media changed/);
  assert.throws(() => inspect(revision + '-1.1'), /Snapshot media changed/);
  fs.unlinkSync(file);
  await assert.rejects(open(revision), { code: 'ENOENT' });
});

test('audio conversion and waveform start together only after verification', async (t) => {
  const { archive, open } = await load('core.mjs');
  sample('sine=frequency=440:duration=5', 'tone.wav');
  const { revision, dir } = await archive({ file: 'tone.wav' }, process.cwd());
  const file = path.join(dir, '1.wav');
  const original = fs.readFileSync(file);
  const jobs = [];
  wrap(t, children, 'execFile', (run) => (command, args, ...rest) => {
    jobs.push(args.at(-1));
    return run(command, args, ...rest);
  });
  fs.writeFileSync(file, 'changed');
  await assert.rejects(open(revision), /Snapshot media changed/);
  assert.deepEqual(jobs, []);
  fs.writeFileSync(file, original);
  const pending = open(revision);
  assert.equal(jobs.length, 2);
  assert.ok(jobs.includes('-'));
  const { sheets } = await pending;
  assert.match(sheets[0].src, /^data:audio\/mp4;/);
  assert.equal(sheets[0].wave.peaks.length, 120);
});

test('a conversion no smaller than the original must fall back to verified bytes', async (t) => {
  const { archive, open } = await load('core.mjs');
  sample('sine=frequency=440:duration=6', 'source.wav');
  const { revision, dir } = await archive({ file: 'source.wav' }, process.cwd());
  const file = path.join(dir, '1.wav');
  const original = fs.readFileSync(file);
  wrap(t, fs, 'renameSync', (rename) => (from, to) => {
    rename(from, to);
    fs.truncateSync(to, original.length);
    fs.writeFileSync(file, Buffer.alloc(original.length));
  });
  await assert.rejects(open(revision), /Snapshot media changed/);
  fs.writeFileSync(file, original);
  const { sheets } = await open(revision);
  assert.equal(sheets[0].src, 'data:audio/wav;base64,' + original.toString('base64'));
});
