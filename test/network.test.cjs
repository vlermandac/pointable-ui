// Sheets work without the network.
const { assert, command, launch, load, references, test } = require('./sandbox.cjs');
const http = require('node:http');
const { pathToFileURL } = require('node:url');

test('the browser pipe keeps large replies and errors on the right page', async () => {
  const { withBrowser } = await load('browser.mjs');
  await withBrowser(async ({ open }) => {
    await Promise.all([720, 358].map(async (width) => {
      const page = await open({ width });
      const result = await page.evaluate((n) => {
        console.error('page', n);
        return '🖼\0'.repeat(n * 100) + n;
      }, width);
      assert.equal(result, '🖼\0'.repeat(width * 100) + width);
      assert.deepEqual(page.errors, ['page ' + width]);
    }));
  });
});

test('nothing reaches the network, except a page the user asks to capture', async (t) => {
  let requests = 0;
  const server = http.createServer((_, answer) => (requests++, answer.end('<h1>Outside</h1>')));
  await new Promise((ready) => server.listen(0, '127.0.0.1', ready));
  t.after(() => server.close());
  const url = 'http://127.0.0.1:' + server.address().port + '/';

  await t.test('the browser that checks a sheet has no network', async () => {
    const { withBrowser } = await load('browser.mjs');
    await assert.rejects(withBrowser(async ({ open }) => (await open({ width: 700 })).goto(url)), /Could not open/);
    assert.equal(requests, 0);
  });

  await t.test('a sheet cannot send or load anything', async () => {
    const browser = await launch();
    t.after(() => browser.close());
    for (const file of [command('build', references + '/data/latency.csv'), command('demo')]) {
      const page = await browser.newPage();
      await page.goto(pathToFileURL(file).href);
      const refused = await page.evaluate(
        async (url) => [
          await fetch(url, { mode: 'no-cors' }).then(() => false, () => true),
          await new Promise((done) => Object.assign(new Image(), { onload: () => done(false), onerror: () => done(true), src: url })),
          await new Promise((done) => document.head.append(Object.assign(document.createElement('script'), { onload: () => done(false), onerror: () => done(true), src: url }))),
        ],
        url,
      );
      assert.deepEqual(refused, [true, true, true]);
    }
    assert.equal(requests, 0);
  });

  await t.test('a capture opens that page', async () => {
    const { build } = await load('core.mjs');
    await build(url);
    assert.ok(requests);
  });
});
