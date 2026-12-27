import { existsSync, readFileSync, statSync } from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';
import { gunzipSync } from 'node:zlib';
import { all, check, hash, part, run } from './tools.mjs';

const PAGES = 40;
// Lossless WebP holds the same pixels as a PNG in a third of the space, up to 16383 a side.
const draw = 'pdftoppm -r 150 -f "$1" -l "$1" -singlefile "$2" | magick ppm:- -resize "16383x16383>" -define webp:lossless=true -define webp:method=1 "$3"';

// The words come from the PDF itself, so a mark carries the exact text of the paragraph.
export function blocks(xml) {
  const escaped = { lt: '<', gt: '>', amp: '&', quot: '"', apos: "'" }; // Poppler escapes only these.
  const decode = (s) => s.replace(/&(\w+);/g, (_, name) => escaped[name]);
  const box = (attrs) => ['xMin', 'yMin', 'xMax', 'yMax'].map((k) => Number(new RegExp(k + '="([^"]+)"').exec(attrs)[1]));
  const [, width, height] = /<page width="([^"]+)" height="([^"]+)"/.exec(xml).map(Number);
  const found = [...xml.matchAll(/<block ([^>]*)>([\s\S]*?)<\/block>/g)].map(([, attrs, body]) => ({
    box: box(attrs),
    text: [...body.matchAll(/<line [^>]*>([\s\S]*?)<\/line>/g)]
      .map(([, line]) => [...line.matchAll(/<word [^>]*>([\s\S]*?)<\/word>/g)].map(([, w]) => decode(w)).join(' '))
      .join('\n'),
  }));
  // The reader sees one heading or one formula where the PDF has several pieces side by side.
  // A heading number stands farther from its title than the pieces of a formula from each other.
  const beside = (a, b) => {
    const size = Math.min(a.box[3] - a.box[1], b.box[3] - b.box[1]),
      shared = Math.min(a.box[3], b.box[3]) - Math.max(a.box[1], b.box[1]),
      gap = b.box[0] - a.box[2];
    return shared > size / 2 && gap > -1 && gap < (/^(\d+(\.\d+)*|[A-Z]|[IVX]+)\.?$/.test(a.text) ? size * 3 : 8);
  };
  for (let i = 0; i < found.length; i++) {
    const a = found[i],
      next = found.findIndex((b) => b !== a && beside(a, b));
    if (next < 0) continue;
    const [b] = found.splice(next, 1);
    a.text += ' ' + b.text;
    a.box = [a.box[0], Math.min(a.box[1], b.box[1]), b.box[2], Math.max(a.box[3], b.box[3])];
    // Earlier pieces found no neighbor. Only the merged piece can now be one.
    i = found.findIndex((p) => p === a || beside(p, a)) - 1;
  }
  return { width, height, blocks: found.filter((b) => b.text.trim()) };
}

// The project's own files among those the PDF was compiled from.
function sources(synctex) {
  const bytes = readFileSync(synctex);
  const paths = (synctex.endsWith('.gz') ? gunzipSync(bytes) : bytes).toString().matchAll(/^Input:\d+:(.+\.tex)$/gm);
  const found = [...paths].map(([, path]) => resolve(dirname(synctex), path));
  return [...new Set(found)].filter((path) => !path.includes('/texmf') && existsSync(path));
}

export async function readPdf(p, { base, scratch, keep }) {
  const file = resolve(base, p.file);
  const count = Number(/^Pages:\s+(\d+)/m.exec(await run('pdfinfo', [file]))[1]);
  const [first, last] = part('pages', p.pages ?? [1, count], count);
  check(last - first < PAGES, 'the PDF has ' + count + ' pages. Set pages to a range of ' + PAGES + ' or fewer');
  const source = keep(file, '.pdf');
  const synctex = ['.synctex.gz', '.synctex'].map((ext) => file.replace(/\.pdf$/i, ext)).find(existsSync);
  const stem = source.replace(/\.pdf$/, '');
  // The positions belong to this exact build of the PDF, and the lines to the text it was made from.
  if (synctex) keep(synctex, synctex.slice(file.length - 4), stem);
  const tex =
    synctex &&
    sources(synctex).map((path, i) => ({
      file: path,
      sha256: hash(readFileSync(path)),
      // A file saved after the PDF was compiled no longer has the lines the positions speak of.
      asset: statSync(path).mtimeMs > statSync(synctex).mtimeMs ? undefined : keep(path, '.tex', stem + '-' + (i + 1)),
    }));
  const name = p.title ?? basename(file);
  const inside = (v, max) => Math.max(0, Math.min(1, v / max));
  const numbers = Array.from({ length: last - first + 1 }, (_, i) => first + i);
  const picture = (n) => join(scratch, n + '.webp');
  const [words] = await all([
    () => run('pdftotext', ['-bbox-layout', '-f', first, '-l', last, file, '-']),
    () => all(numbers, (n) => run('sh', ['-c', draw, 'draw', n, file, picture(n)])),
  ], (job) => job());
  const layouts = words.match(/<page [^]*?<\/page>/g).map(blocks);
  return numbers.map((n, i) => {
    const page = layouts[i];
    return {
      ...p,
      kind: 'image',
      title: first === last ? name : 'Page ' + n,
      origin: p.origin ?? file + ' · page ' + n,
      file: picture(n),
      pdf: { source, file, page: n, width: page.width, height: page.height, synctex: !!synctex, tex },
      zones: page.blocks
        .map((b) => ({ ...b, words: b.text.replace(/\s+/g, ' ') }))
        .map((b) => ({
          // A little air makes thin lines of text easier to hit and to see.
          rect: [
            inside(b.box[0] - 3, page.width), inside(b.box[1] - 2, page.height),
            inside(b.box[2] + 3, page.width), inside(b.box[3] + 2, page.height),
          ],
          label: b.words.length > 48 ? 'Paragraph\n' + b.words.slice(0, 90) + (b.words.length > 90 ? '…' : '') : b.words,
          text: b.text,
        }))
        .filter(({ rect: [x, y, u, v] }) => x < u && y < v),
    };
  });
}

export function sourceLines({ dir, run }, pdf, [x, y, u, v], zone) {
  const out = { file: pdf.file, page: pdf.page };
  if (!zone) {
    const [left, top, right, bottom] = [x * pdf.width, y * pdf.height, u * pdf.width, v * pdf.height].map(Math.round);
    const area = ['-x', left, '-y', top, '-W', right - left, '-H', bottom - top];
    out.text = run('pdftotext', ['-r', '72', '-f', pdf.page, '-l', pdf.page, ...area, '-layout', join(dir, pdf.source), '-']).trim();
  }
  if (!pdf.synctex) return out;
  const places = [y + 0.004, (y + v) / 2, v - 0.004].map((h) => {
    const at = [pdf.page, (((x + u) / 2) * pdf.width).toFixed(1), (h * pdf.height).toFixed(1), join(dir, pdf.source)];
    try {
      const found = run('synctex', ['edit', '-o', at.join(':')]);
      const input = /^Input:(.+)$/m.exec(found)?.[1],
        line = Number(/^Line:(\d+)$/m.exec(found)?.[1]);
      return input && line ? { file: resolve(input), line } : null;
    } catch {
      return null; // Without TeX tools the mark still has its text and crop.
    }
  });
  const [origin] = places.filter(Boolean);
  if (!origin) return out;
  const lines = places.filter((q) => q?.file === origin.file).map((q) => q.line);
  const [first, last] = [Math.min(...lines), Math.max(...lines)];
  const { asset, sha256 } = pdf.tex.find((s) => s.file === origin.file) ?? {};
  out.tex = {
    file: origin.file,
    lines: [first, last],
    text: asset && readFileSync(join(dir, asset), 'utf8').split('\n').slice(first - 1, last).join('\n'),
    changed: !asset || !existsSync(origin.file) || hash(readFileSync(origin.file)) !== sha256 || undefined,
  };
  return out;
}
