// Documents as the reader knows them: Markdown, code, PDF pages, web pages and options to choose from.
const { assert, dimensions, fs, load, onBoth, path, pixels, references, test } = require('./sandbox.cjs');
const { execFileSync } = require('node:child_process');

const data = (name) => path.join(references, 'data', name);
fs.writeFileSync('area.py', 'def area(r):\n    # r in metres\n    return 3.14 * r * r\n\n\nprint(area(2))\n');
const notes = fs.readFileSync(data('field-notes.md'), 'utf8').split('\n');
const ready = (async () => {
  const { build, inspect } = await load('core.mjs');
  const choices = {
    kind: 'choices', title: 'Cover', question: 'Which cover should we develop?',
    options: [1, 2, 3].map((n) => ({ label: 'Cover ' + n, ref: 'c' + n, file: data('cover-' + n + '.webp') })),
  };
  return {
    build,
    inspect,
    text: await build(data('field-notes.md')),
    code: await build({ kind: 'text', title: 'Area', file: 'area.py', lines: [2, 6] }),
    pdf: await build(data('note.pdf')),
    web: await build(data('booking.html')),
    choices: await build(choices),
  };
})();

test('rules of documents', async () => {
  const { build } = await ready;
  await assert.rejects(build({ kind: 'text', title: 'T', file: 'area.py', lines: [2, 60] }), /lines/);
  await assert.rejects(build({ kind: 'pdf', file: data('note.pdf'), pages: [1, 9] }), /within 1–1/);
  await assert.rejects(build({ kind: 'web', file: data('booking.html'), selector: '#nowhere', widths: [800] }), /Nothing matches #nowhere/);
  await assert.rejects(build({ kind: 'web', file: 'missing.html' }), /no such file/);
  await assert.rejects(build({ kind: 'choices', title: 'T', options: [{ file: data('cover-1.webp') }] }), /at least two/);
});

// Each one is drawn in its own place. In a shared one, both pages would show the second file.
test('two PDFs and two web pages in one sheet', async () => {
  const { build } = await ready;
  execFileSync('magick', ['-size', '300x200', 'xc:white', 'other.pdf']);
  fs.writeFileSync('other.html', '<h1>Another page</h1>');
  const files = [data('note.pdf'), 'other.pdf', data('booking.html'), 'other.html'];
  const { sheets } = await build({ pages: files.map((file) => ({ file, ...(file.endsWith('html') && { widths: 800 }) })) });
  assert.equal(new Set(sheets.map((p) => p.src)).size, 4);
});

test('a long PDF', async () => {
  const { build, inspect } = await ready;
  // Only page 16 has text, so drawing the wrong page cannot produce a matching crop.
  execFileSync('magick', ['-size', '60x90', 'xc:white', 'blank.pdf']);
  const pages = Array(41).fill('blank.pdf');
  pages[15] = data('note.pdf');
  execFileSync('pdfunite', [...pages, 'long.pdf']);
  await assert.rejects(build('long.pdf'), /41 pages\. Set pages to a range of 40 or fewer/);
  const { revision, sheets } = await build({ file: 'long.pdf', pages: [3, 16] });
  assert.deepEqual(sheets.map((p) => p.title), Array.from({ length: 14 }, (_, i) => 'Page ' + (i + 3)));
  const { page, crop, geometry } = inspect(revision + '-14.2');
  assert.equal(page, 16);
  // A page is stored without loss.
  const drawn = execFileSync('sh', ['-c', 'pdftoppm -r 150 -f 16 -l 16 -singlefile long.pdf | magick ppm:- -crop "$1" +repage -depth 8 rgb:-', 'draw', geometry]);
  assert.deepEqual(pixels(crop), drawn);
  // A web page saved as a single page can be longer than a picture may be. It is drawn smaller.
  execFileSync('magick', ['-size', '60x9000', 'xc:white', 'tall.pdf']);
  assert.equal((await build('tall.pdf')).sheets[0].height, 16383);
});

// T3 refuses to show a file with a height that follows the screen, also when the sheet only quotes such code.
test('T3 accepts the file of a sheet', async () => {
  const { build, inspect } = await ready;
  const hero = 'export default () => <div style="height: 100vh">Hi</div>;';
  fs.writeFileSync('hero.jsx', hero + '\n');
  const { file, revision } = await build('hero.jsx');
  const html = fs.readFileSync(file, 'utf8');
  const styles = html.matchAll(/<style[^>]*>([^]*?)<\/style>|\sstyle\s*=([^>]*)/gi);
  for (const [found] of styles) assert.doesNotMatch(found, /\d[sld]?v(h|b|max)\b/i);
  assert.equal(inspect(revision + '-1.C1L1').text, hero);
});

onBoth('Markdown and code', async ({ page, open, tap, mark, id, text, count, copies, fits }) => {
  const { inspect, text: doc, code } = await ready;
  await open(doc.file);
  await fits();
  const line = notes.findIndex((l) => l.startsWith('- Exports')) + 1;
  await tap(page.locator('.nbRendered', { hasText: 'Exports open in the background' }));
  assert.match(await text('#summary'), new RegExp('^Line ' + line + '\nExports open'));
  const entry = inspect(await id());
  assert.deepEqual([entry.source, entry.lines, entry.text], [data('field-notes.md'), [line, line], notes[line - 1]]);
  await copies();
  // Several lines at once: from the first to the last one tapped.
  await tap('#more');
  await tap(page.locator('.nbRendered', { hasText: 'goes away on March 1' }));
  assert.deepEqual(inspect(await id()).lines, [line, line + 1]);
  await open(code.file);
  await fits();
  assert.equal(await count('.nbLine'), 5);
  await mark('C1L2');
  // Lines keep the number they have in the file.
  const formula = inspect(await id());
  assert.deepEqual([formula.lines, formula.text], [[3, 3], '    return 3.14 * r * r']);
  assert.match(await text('#summary'), /^Line 3\n/);
});

test('PDF merges preserve the first match and the order of surviving blocks', async () => {
  const { blocks } = await load('pdf.mjs');
  const join = (...pieces) => {
    const xml = pieces.map(([text, x, y]) =>
      `<block xMin="${x}" yMin="${y}" xMax="${x + 10}" yMax="${y + 10}"><line ><word >${text}</word></line></block>`
    );
    return blocks(`<page width="100" height="100">${xml.join('')}</page>`).blocks;
  };
  // Both earlier pieces can take the new neighbor. The first wins.
  assert.deepEqual(join(['first', 0, 0], ['also', 1, 0], ['second', 12, 6], ['third', 24, 2]), [
    { text: 'first second third', box: [0, 0, 34, 16] },
    { text: 'also', box: [1, 0, 11, 10] },
  ]);
  // Removing “right” shifts “left” back one place, where it can now take “tail”.
  assert.deepEqual(join(['right', 12, 6], ['keep', 55, 30], ['left', 0, 2], ['tail', 24, 0]), [
    { text: 'keep', box: [55, 30, 65, 40] },
    { text: 'left right tail', box: [0, 0, 34, 16] },
  ]);
  // A previous merge can gain a neighbor too.
  assert.deepEqual(join(['left', 0, 0], ['piece', 12, 0], ['mid', 24, 6], ['end', 36, 2]), [
    { text: 'left piece mid end', box: [0, 0, 46, 16] },
  ]);
  // The number takes the first eligible piece, then loses its wider gap allowance.
  assert.deepEqual(join(['1', 0, 0], ['far', 31, 0], ['near', 12, 0], ['last', 52, 0]), [
    { text: '1 far', box: [0, 0, 41, 10] },
    { text: 'near', box: [12, 0, 22, 10] },
    { text: 'last', box: [52, 0, 62, 10] },
  ]);
});

onBoth('a page of a PDF', async ({ page, phone, open, tap, id, text, drag, fits }) => {
  const { inspect, pdf } = await ready;
  await open(pdf.file);
  await fits();
  const stage = await page.locator('#stage').boundingBox();
  const at = (x, y) => ({ x: stage.x + stage.width * x, y: stage.y + stage.height * y });
  const press = ({ x, y }) => (phone ? page.touchscreen.tap(x, y) : page.mouse.click(x, y));
  await press(at(0.2, 0.328));
  assert.equal(await text('#summary'), '2 Results');
  await tap('#clear');
  await press(at(0.5, 0.17));
  assert.match(await text('#summary'), /^Paragraph\nWe measure the latency/);
  const paragraph = inspect(await id());
  assert.deepEqual([paragraph.page, paragraph.file], [1, data('note.pdf')]);
  assert.match(paragraph.text, /^We measure the latency of every/);
  assert.equal(dimensions(paragraph.crop), paragraph.geometry.split('+')[0]);
  await tap('#clear');
  await drag(at(0.1, 0.3), at(0.6, 0.42), 500);
  assert.match(inspect(await id()).text, /2 +Results[\s\S]*The median stays/);
});

test('a PDF mark leads to its LaTeX lines', async (t) => {
  try {
    fs.copyFileSync(data('note.tex'), 'note.tex');
    execFileSync('pdflatex', ['-synctex=1', '-interaction=batchmode', 'note.tex'], { stdio: 'ignore' });
  } catch {
    return t.skip('needs pdflatex');
  }
  const { build, inspect } = await ready;
  const { revision, sheets } = await build('note.pdf');
  const n = sheets[0].labels.findIndex((l) => l.startsWith('2 Results')) + 1;
  const { tex } = inspect(revision + '-1.' + n);
  assert.equal(path.basename(tex.file), 'note.tex');
  const before = fs.readFileSync('note.tex', 'utf8');
  const source = before.split('\n');
  assert.match(source.slice(tex.lines[0] - 2, tex.lines[1] + 1).join('\n'), /\\section\{Results\}/);
  assert.equal(tex.text, source.slice(tex.lines[0] - 1, tex.lines[1]).join('\n'));
  assert.equal(tex.changed, undefined);
  // After an edit the lines point somewhere else. The mark keeps what it was made on, and says so.
  fs.writeFileSync('note.tex', '% One\n% Two\n% Three\n' + before);
  assert.deepEqual(inspect(revision + '-1.' + n).tex, { ...tex, changed: true });
  // The PDF is older than its source now, so its lines cannot be trusted at all.
  const late = await build('note.pdf');
  assert.notEqual(late.revision, revision);
  assert.deepEqual(inspect(late.revision + '-1.' + n).tex, { ...tex, text: undefined, changed: true });
});

onBoth('a web page', async ({ page, phone, open, tap, id, text, count, fits }) => {
  const { inspect, web } = await ready;
  await open(web.file);
  await fits();
  // Each device starts with the capture made for it.
  assert.equal(await text('#tabs [aria-pressed=true]'), phone ? 'Phone' : 'Desktop');
  await tap('.target[aria-label*="Confirm booking"]');
  assert.equal(await text('#summary'), 'Button · Confirm booking');
  const button = inspect(await id());
  assert.equal(button.hint.tag, 'button');
  assert.equal(button.text, 'Confirm booking');
  assert.ok(button.ref && button.capture);
  const area = dimensions(button.crop).split('x').map(Number);
  assert.ok(area[0] > 60 && area[1] > 20);
  assert.ok(await count('.target') > 10);
});

onBoth('choosing an image', async ({ open, mark, id, text, tap, copies }) => {
  const { inspect, choices } = await ready;
  await open(choices.file);
  assert.equal(await text('#question'), 'Which cover should we develop?');
  await mark('2');
  const { choice } = inspect(await id());
  assert.deepEqual([choice.ref, choice.source], ['c2', data('cover-2.webp')]);
  // Outside T3 the answer is copied, ready to paste.
  await copies('#quick button', (await id()) + ' I choose this one');
  await tap('#clear');
});
