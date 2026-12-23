// Diagrams: labeled forks, loops and joins, evidence beside the mark, and one page per scenario.
const { assert, fs, json, load, onBoth, path, references, test } = require('./sandbox.cjs');

const fixture = path.join(references, 'diagram.json');
const { pages, parameter } = json(fixture);
const sheet = async (page) => (await load('core.mjs')).build({ pages: [page] });
// Paths that meet again and go back, which a tree cannot express.
const upload = {
  kind: 'diagram', title: 'Upload', question: 'When does an upload end?', evidence: 'observed', conclusion: 'After three attempts.',
  nodes: [
    { ref: 'send', label: 'Send' },
    { ref: 'check', label: 'Check', detail: 'Compares both sums', tag: 'New', tone: 'info' },
    { ref: 'wait', label: 'Wait' },
    { ref: 'save', label: 'Save', group: 'Server' },
    { ref: 'notify', label: 'Notify', group: 'Server' },
  ],
  edges: [
    { from: 'send', to: 'check', label: 'bytes' },
    { from: 'check', to: 'save', label: 'valid', tone: 'good' },
    { from: 'check', to: 'wait', label: 'damaged', detail: 'Up to three times' },
    { from: 'wait', to: 'send', label: 'again', style: 'dashed' },
    { from: 'check', to: 'notify', label: 'skipped' },
    { from: 'save', to: 'notify' },
  ],
};

test('rules of a diagram', async () => {
  const wrong = [
    [(p) => delete p.question, /question/],
    [(p) => (p.evidence = 'unknown'), /observed or simulated/],
    [(p) => (p.conclusion = ' '), /conclusion/],
    [(p) => (p.nodes[1].ref = p.nodes[0].ref), /repeats the ref/],
    [(p) => (p.nodes[1].from = 'nowhere'), /not a node ref/],
    [(p) => delete p.nodes[2].via, /the path forks there/],
    [(p) => (p.nodes[1].output = 1), /output must be text/],
    [(p) => delete p.nodes[2].from, /not connected/],
  ];
  for (const [change, message] of wrong) {
    const page = structuredClone(pages[0]);
    change(page);
    await assert.rejects(sheet(page), message);
  }
  await assert.rejects(sheet({ ...upload, edges: [...upload.edges, { from: 'save', to: 'save', label: 'x' }] }), /to itself/);
  await assert.rejects(sheet({ ...upload, direction: 'up' }), /down or right/);
});

const scenarios = (async () => {
  const { build, inspect } = await load('core.mjs');
  const { file, revision } = await build(fixture);
  return { file, revision, inspect };
})();

test('codes outside a diagram', async () => {
  const { file, revision, inspect } = await scenarios;
  assert.doesNotMatch(fs.readFileSync(file, 'utf8'), /orders-input|free-orders|paid-orders|Hypothetical/);
  for (const suffix of ['1.0', '1.02', '1.4', '1.E0', '1.E3', '1-1', '2.1-3', '3.1']) assert.throws(() => inspect(revision + '-' + suffix), suffix);
});

onBoth('one page per scenario', async ({ page, open, tap, mark, id, text, count, copies, fits }) => {
  const { file, revision, inspect } = await scenarios;
  async function check(scenario, selected) {
    const p = pages[scenario];
    assert.equal(await text('#question'), p.question);
    assert.equal((await text('#evidence')).toLowerCase(), p.evidence);
    assert.equal(await text('#conclusion'), p.conclusion);
    assert.equal(await text('#tabs [aria-pressed=true]'), p.value + ' ' + parameter.unit);
    assert.deepEqual(await page.locator('.arrowLabel').allTextContents(), p.nodes.slice(1).map((n) => n.via));
    assert.equal(await count('.node[aria-pressed=true]'), selected == null ? 0 : 1);
    // Both branches start at the same height.
    const tops = await page.locator('.node').evaluateAll((all) => all.map((el) => Math.round(el.getBoundingClientRect().top)));
    assert.equal(tops[1], tops[2]);
    await fits();
    if (selected == null) return assert.equal(await id(), '');
    const node = p.nodes[selected];
    assert.deepEqual(await page.locator('#detail pre').allTextContents(), [node.command, node.output]);
    assert.equal(await text('#summary'), node.label);
    assert.equal(await id(), revision + '-' + (scenario + 1) + '.' + (selected + 1));
    const { diagram, parameter: at, evidence } = inspect(await id());
    assert.equal(at.value, p.value);
    assert.equal(evidence, p.evidence);
    assert.deepEqual([diagram.node.ref, diagram.node.output], [node.ref, node.output]);
    assert.deepEqual(diagram.node.incoming.map((e) => [e.ref, e.via]), node.from ? [[node.from, node.via]] : []);
    await copies();
  }
  await open(file);
  await check(0);
  await mark('2');
  await check(0, 1);
  const first = await id();
  await tap('#addMark');
  await tap('#tabs button:last-child');
  await check(1);
  await mark('2');
  await check(1, 1);
  await mark('3');
  await check(1, 2);
  // The list goes back to the scenario where the mark was made.
  await tap('#list li:first-child button:first-child');
  assert.equal(await id(), first);
  await check(0, 1);
  await tap('#clear');
  await check(0);
});

onBoth('loops, joins and groups', async ({ page, phone, open, tap, mark, id, text, fits }) => {
  const { build, inspect } = await load('core.mjs');
  const { file } = await build({ pages: [upload] });
  await open(file);
  await fits();
  const boxes = await page.locator('.node').evaluateAll((all) => all.map((el) => el.getBoundingClientRect()).map(({ left, right, top, bottom }) => ({ left, right, top, bottom })));
  assert.equal(boxes.length, 5);
  boxes.forEach((a, i) => {
    for (const b of boxes.slice(i + 1))
      assert.ok(a.right <= b.left || b.right <= a.left || a.bottom <= b.top || b.bottom <= a.top, 'Two nodes overlap');
  });
  const frame = await page.locator('.cluster').boundingBox();
  for (const i of [3, 4]) assert.ok(boxes[i].left > frame.x && boxes[i].right < frame.x + frame.width && boxes[i].bottom < frame.y + frame.height);
  await mark('E3');
  assert.equal(await text('#summary'), 'Check → Wait\ndamaged');
  assert.equal(await text('#detail'), 'Up to three times');
  const { edge } = inspect(await id()).diagram;
  assert.deepEqual([edge.from.ref, edge.to.ref, edge.label], ['check', 'wait', 'damaged']);
  // An arrow without a label is selected on its line.
  const at = await page.locator('.arrow .hit').nth(5).evaluate((path) => {
    const p = path.getPointAtLength(path.getTotalLength() / 2).matrixTransform(path.getScreenCTM());
    return { x: p.x, y: p.y };
  });
  await tap('#clear');
  await (phone ? page.touchscreen.tap(at.x, at.y) : page.mouse.click(at.x, at.y));
  assert.match(await id(), /\.E6$/);
  await mark('2');
  const { node } = inspect(await id()).diagram;
  assert.deepEqual(node.outgoing.map((e) => e.ref), ['save', 'wait', 'notify']);
  assert.equal(await page.locator('.arrow.on').count(), 4);
});

// Two groups that fit side by side on a desktop only.
const failing = {
  kind: 'diagram', title: 'Payment', question: 'What happens when a payment fails?', evidence: 'observed', conclusion: 'It is tried again.', direction: 'right',
  nodes: [
    { ref: 'charge', label: 'Charge the card', detail: 'charge() in payments.ts', group: 'Checkout service' },
    { ref: 'done', label: 'Order confirmed', tag: 'Unchanged', group: 'Checkout service' },
    { ref: 'wait', label: 'Wait 10 minutes', tag: 'New', tone: 'info', group: 'Background worker' },
    { ref: 'stop', label: 'Order stopped', group: 'Background worker' },
  ],
  edges: [
    { from: 'charge', to: 'done', label: 'approved' },
    { from: 'charge', to: 'wait', label: 'declined, up to 3 times' },
    { from: 'wait', to: 'charge', label: 'try again', style: 'dashed' },
    { from: 'charge', to: 'stop', label: 'declined again' },
  ],
};

onBoth('groups stay readable', async ({ page, phone, open, fits }) => {
  const { build } = await load('core.mjs');
  await open((await build({ pages: [failing] })).file);
  await fits();
  const inside = page.locator('.node .within');
  assert.deepEqual(await inside.allTextContents(), failing.nodes.map((n) => n.group));
  assert.equal(await inside.first().isVisible(), phone);
  assert.equal(await page.locator('.cluster').first().isVisible(), !phone);
  const { boxes, names, lines } = await page.evaluate(() => {
    const all = (selector) => [...document.querySelectorAll(selector)];
    const rect = (el) => (({ left, right, top, bottom }) => ({ left, right, top, bottom }))(el.getBoundingClientRect());
    return {
      boxes: all('.node').map(rect),
      names: all('.clusterName').filter((el) => el.checkVisibility()).map(rect),
      lines: all('.arrow .path').map((path) => {
        const size = path.getTotalLength();
        return Array.from({ length: 101 }, (_, i) => {
          const { x, y } = path.getPointAtLength((size * i) / 100).matrixTransform(path.getScreenCTM());
          return { x, y };
        });
      }),
    };
  });
  // How far a point is from a box, negative inside it.
  const away = (b, { x, y }) => Math.max(b.left - x, x - b.right, b.top - y, y - b.bottom);
  lines.forEach((points, i) => {
    const ends = [failing.edges[i].from, failing.edges[i].to].map((ref) => boxes[failing.nodes.findIndex((n) => n.ref === ref)]);
    const name = 'Arrow ' + (i + 1);
    assert.ok(Math.abs(away(ends[0], points[0])) < 3, name + ' leaves from its box');
    assert.ok(away(ends[1], points.at(-1)) < 11, name + ' ends at its box');
    for (const box of boxes) assert.ok(points.slice(1).every((p) => away(box, p) > -2), name + ' runs behind a box');
  });
  for (const name of names)
    for (const box of boxes) assert.ok(name.right <= box.left || box.right <= name.left || name.bottom <= box.top || box.bottom <= name.top, 'A group name covers a box');
});

onBoth('text stays text', async ({ page, open, tap, mark, id, text }) => {
  const { build, inspect } = await load('core.mjs');
  const long = structuredClone(pages[0]);
  long.nodes[1].command = 'touch must-never-exist';
  long.nodes[1].output = '</script><script>throw Error(1)</script>\n' + 'x'.repeat(180);
  const flow = {
    kind: 'flow', title: 'Invoice',
    items: [{ label: 'Cart', ref: 'cart' }, { label: 'Invoice', ref: 'invoice', via: 'after checkout' }],
  };
  await open((await build({ pages: [long] })).file);
  await mark('2');
  assert.equal(await page.textContent('#detail div:last-child pre'), long.nodes[1].output);
  assert.ok(await page.locator('#detail div:last-child pre').evaluate((e) => e.scrollWidth <= e.clientWidth));
  assert.equal(fs.existsSync('must-never-exist'), false);
  await open((await build({ pages: [flow] })).file);
  assert.equal(await text('.step'), '↓ after checkout');
  await mark('2');
  assert.equal(inspect(await id()).item.via, 'after checkout');
}, { phone: { width: 320 } });
