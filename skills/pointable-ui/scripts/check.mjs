import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { withBrowser } from './browser.mjs';
import { build, inspect, publish } from './core.mjs';

// The two places a sheet is read: a reply on the desktop and the same reply on a phone, at T3's sizes.
const views = [
  { name: 'desktop', width: 720, height: 900 },
  { name: 'phone', width: 358, height: 844 },
];
const PAGES = 6; // Images made per width. Every page is still checked.
const REPLY = 420; // What T3's phone app shows of a sheet before it is opened.
// Whoever wrote one of these chose its order. A file is shown as it is.
const written = ({ kind, items }) => items || ['diagram', 'guide', 'explorer', 'choices'].includes(kind);

// Runs in the sheet. Opens a page, marks a few of its targets as a reader would and measures the result.
async function tryPage(n, diff, reuse) {
  const { sheet } = window;
  if (reuse) sheet.switchView(n, diff);
  else sheet.go(n, undefined, diff);
  await document.fonts.ready;
  // The reader's browser leaves images far below for later. Here every one has to load.
  for (const img of document.images) img.loading = 'eager';
  await Promise.all([...document.images].map((img) => img.decode().catch(() => {})));
  // A figure is drawn once its size is known. That happens within one frame.
  for (let i = 0; i < 2; i++) await new Promise(requestAnimationFrame);
  const problems = [];
  if (document.documentElement.scrollWidth > innerWidth) problems.push('the page is wider than the screen');
  for (const img of document.images)
    if (!img.closest('[hidden]') && img.src && !img.naturalWidth) problems.push('an image did not load');
  for (const el of document.querySelectorAll('.graph, .chartBody'))
    if (el.getBoundingClientRect().width > el.parentElement.clientWidth + 1)
      problems.push('the figure needs sideways scrolling');
  const main = document.querySelector('main');
  const height = Math.ceil(document.documentElement.getBoundingClientRect().height);
  const seen = [...main.querySelectorAll('[data-code]')].filter((b) => b.getClientRects().length && !b.disabled);
  const step = Math.max(1, Math.floor(seen.length / 6));
  const ids = [];
  for (const code of seen.filter((_, i) => i % step === 0).map((b) => b.dataset.code)) {
    const target = [...main.querySelectorAll('[data-code="' + code + '"]')].find((b) => b.getClientRects().length);
    target?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    if (sheet.id) ids.push(sheet.id);
    sheet.select(null);
  }
  scrollTo(0, 0);
  return { problems, ids: [...new Set(ids)], height };
}

export const check = (input, base) =>
  // The browser starts while the sheet is built.
  withBrowser(async ({ open }) => {
    const { revision, dir, file, sheets, comparisons } = input.revision
      ? await publish(input.revision.toUpperCase())
      : await build(input, base);
    const out = join(dir, 'check');
    mkdirSync(out, { recursive: true });
    const pages = sheets.map(({ title }, n) => ({ title, n, diff: false }));
    // Two versions of a notebook open on their differences.
    if (comparisons) pages.unshift(...pages.slice(1).map((p) => ({ ...p, title: p.title + ', what changed', diff: true })));
    const problems = new Set(),
      tried = new Set(),
      tall = [],
      images = [];
    await Promise.all(
      views.map(async ({ name, width, height }) => {
        const page = await open({ width, height });
        // Everything a sheet needs is in its file.
        await page.goto(pathToFileURL(file).href, 0);
        for (const [i, { title, n, diff }] of pages.entries()) {
          const where = name + (pages.length > 1 ? ', page ' + (n + 1) + ' “' + title + '”' : '') + ': ';
          // A table or notebook can have thousands of targets. Keep the initial render if it matches.
          const reuse = i === 0 && !diff && ['table', 'notebook'].includes(sheets[n].kind);
          const found = await page.evaluate(tryPage, n, diff, reuse);
          for (const p of found.problems) problems.add(where + p);
          if (name === 'phone' && written(sheets[n]) && found.height > REPLY) tall.push('“' + title + '”');
          for (const id of found.ids) {
            if (tried.has(id)) continue;
            tried.add(id);
            try {
              inspect(id, () => '');
            } catch (e) {
              problems.add(where + id + ' does not resolve: ' + e.message);
            }
          }
          if (i < PAGES) {
            const image = join(out, name + '-' + (i + 1) + '.jpg');
            writeFileSync(image, await page.screenshot({ x: 0, y: 0, width, height: Math.min(Math.max(found.height, 80), 2400) }, 'jpeg'));
            images.push({ file: image, name, order: i, title, failed: found.problems.length > 0 });
          }
        }
        for (const e of page.errors) problems.add(name + ': ' + e);
      }),
    );
    const notes = tall.length
      ? ['T3’s phone app first shows ' + REPLY + ' px. Put the main point there on ' + tall.slice(0, 3).join(', ') + (tall.length > 3 ? ' and ' + (tall.length - 3) + ' more' : '') + '.']
      : [];
    return { revision, file, problems: [...problems], notes, images: images.sort((a, b) => a.order - b.order || (a.name < b.name ? -1 : 1)) };
  });
