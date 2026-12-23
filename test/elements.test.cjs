// Web components: one tap selects one element, never an area.
const { assert, fs, launch, load, onBoth, sample, test } = require('./sandbox.cjs');

sample('color=blue:size=360x640', '-frames:v', '1', '-threads', '1', 'sample.png');
// The agent already has this page open in its own browser, so it measures the elements there.
const booking = (async () => {
  const { captureElements } = await load('elements.mjs');
  const { build, inspect } = await load('core.mjs');
  const browser = await launch();
  try {
    const source = await browser.newPage();
    await source.setContent(`
      <style>main { padding: 30px; width: 340px; }
        section { background: #eee; padding: 30px; }
        button { width: 70px; height: 40px; }</style>
      <main><section><button>8 PM</button><button aria-pressed="true">9 PM</button></section></main>`);
    const options = {
      title: 'Booking', origin: 'fixture', file: 'booking.png',
      targets: [
        { selector: 'section', label: 'Time slots', ref: 'Booking/slots' },
        { selector: 'button[aria-pressed]', label: '9 PM', ref: 'Booking/nine' },
      ],
    };
    const page = await captureElements(source.locator('main'), options);
    await assert.rejects(captureElements(source.locator('main'), { ...options, targets: [{ selector: 'button' }] }), /Expected one/);
    const make = (zones) => build({ pages: [{ ...page, zones }, { kind: 'image', title: 'Photo', file: 'sample.png' }] });
    return { ...(await make(page.zones)), page, make, inspect };
  } finally {
    await browser.close();
  }
})();

test('rules of measured elements', async () => {
  const { page, make, file, revision, inspect } = await booking;
  await assert.rejects(make([]), /need a label and ref/);
  await assert.rejects(make([page.zones[0], page.zones[0]]), /Duplicate/);
  assert.doesNotMatch(fs.readFileSync(file, 'utf8'), /Booking\/slots|Booking\/nine/);
  assert.throws(() => inspect(revision + '-1-3W5BNT'), /element/);
});

onBoth('measured elements', async ({ page, phone, open, tap, id, count, copies }) => {
  const { file, revision, inspect } = await booking;
  await open(file);
  const at = async (x, y) => {
    const stage = await page.locator('#stage').boundingBox();
    await (phone ? page.touchscreen.tap(stage.x + stage.width * x, stage.y + stage.height * y) : page.mouse.click(stage.x + stage.width * x, stage.y + stage.height * y));
  };
  await at(0.02, 0.02);
  assert.equal(await id(), '');
  await at(0.4, 0.5);
  // The innermost element wins.
  assert.equal(await id(), revision + '-1.2');
  assert.equal(inspect(await id()).ref, 'Booking/nine');
  assert.equal(await page.getAttribute('.target[aria-pressed=true]', 'aria-label'), '9 PM');
  assert.ok(await page.isHidden('#box'));
  await copies();
  await tap('#addMark');
  await at(0.9, 0.22);
  assert.equal(inspect(await id()).ref, 'Booking/slots');
  await tap('#tabs button:last-child');
  assert.equal(await count('.target'), 0);
  await tap('#stage');
  assert.match(await id(), /-2-[A-Z0-9]{6}$/);
  await tap('#list li:first-child button:first-child');
  assert.equal(await id(), revision + '-1.2');
  await page.getByRole('button', { name: 'Time slots' }).press('Enter');
  assert.equal(await id(), revision + '-1.1');
  await page.keyboard.press('Escape');
  assert.equal(await id(), '');
}, { desktop: { width: 1050 } });
