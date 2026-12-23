import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { build, bundle, embed, page, store } from '../scripts/core.mjs';
import { examples } from './examples.mjs';

const read = (file) => readFileSync(new URL(file, import.meta.url), 'utf8');

// A tour of ordinary sheets in the viewer every other sheet uses.
export async function buildDemo() {
  const tour = await Promise.all(
    examples.map(async ({ label, tip, ask, spec, base }) => {
      const { dir, file, ...sheet } = await build(spec, base);
      return { label, tip, ask, sheet };
    }),
  );
  const { css, code } = bundle(tour.flatMap(({ sheet }) => sheet.sheets));
  const [main] = /<main[\s\S]*<\/main>/.exec(read('../assets/sheet.html'));
  const out = join(store(), 'demo.html');
  writeFileSync(
    out,
    page(
      css + read('./site.css'),
      [code, 'const tour = ' + embed(tour) + ';', read('./site.js')].join('\n'),
      read('./shell.html').replace('<!--main-->', () => main),
    ),
  );
  return out;
}
