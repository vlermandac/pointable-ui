// The tour of examples. Each one is an ordinary sheet: it can be marked, resolved and left for another.
const { assert, command, fs, load, onBoth, path } = require('./sandbox.cjs');

const file = command('demo');
assert.equal(file, path.join(process.env.POINTABLE_UI_HOME, 'demo.html'));
// Nothing the reader should not see: no paths of this machine and no keys meant for the agent.
assert.doesNotMatch(fs.readFileSync(file, 'utf8'), /\/home\/|fixed-star/i);

// Something to mark in each example, and how to recognize it afterwards.
const marks = {
  Numbers: ['[data-code=C5]', (m) => m.values[0][0] === 0.88],
  'Web page': ['.target[aria-label*="Confirm booking"]', (m) => m.hint.tag === 'button'],
  Options: ['[data-code="2"]', (m) => m.choice.label === 'Dawn'],
  Document: ['.nbRendered:has-text("goes away on March 1")', (m) => /old export screen/.test(m.text)],
  Notebook: ['[data-code=C5O1R3V2]', (m) => m.cells[0].result.value === '94.00'],
  Process: ['[data-code="1"]', (m) => m.diagram.node.ref === 'charge'],
  Checks: ['[data-code="1"]', (m) => m.item.output === 'HTTP/2 404'],
  Image: ['#stage', (m) => m.geometry && fs.existsSync(m.crop)],
  'Linked data': ['.measurements button:nth-child(3)', (m) => m.values[0][0] === 20],
  'What if': ['.expTotal', (m) => m.simulation.value === 1110],
  Figure: ['#data [data-code^=D1]', (m) => m.guide],
  Versions: ['.diffLine[data-side="1"]', (m) => m.role === 'revised' && m.parameter.value === 0.5],
  Sound: ['#mark', (m) => m.endMs > 12000],
  Video: ['#captureFrame:enabled', (m) => m.frame.number === 1],
};

onBoth('every example', async ({ page, open, tap, id, copies, fits, count }) => {
  const { inspect } = await load('core.mjs');
  await open(file);
  const labels = await page.locator('.examples button').allInnerTexts();
  assert.deepEqual(labels, Object.keys(marks));
  const found = [];
  for (const [i, label] of labels.entries()) {
    await tap(page.locator('.examples button').nth(i));
    await fits();
    assert.equal(await count('main'), 1);
    const [target, right] = marks[label];
    await tap(page.locator(target).first());
    await page.waitForFunction(() => document.querySelector('#id').value);
    const mark = inspect(await id());
    assert.ok(right(mark), label + ': ' + JSON.stringify(mark).slice(0, 400));
    found.push(mark.id);
  }
  await copies();
  // Each example is found again as it was left. The last one leads back to the first.
  await tap('.advance');
  assert.equal(await id(), found[0]);
  for (const i of [1, 4, 8]) {
    await tap(page.locator('.examples button').nth(i));
    assert.equal(await id(), found[i]);
  }
});
