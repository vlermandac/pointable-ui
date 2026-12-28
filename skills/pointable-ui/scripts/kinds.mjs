import { readFileSync, writeFileSync } from 'node:fs';
import { basename, extname, join, resolve } from 'node:path';
import { codec } from './marks.mjs';
import { checkTable, inspectChart, prepareChart, readTableSource } from './data.mjs';
import { graph, inspectDiagram, prepareDiagram } from './diagram.mjs';
import { inspectSimulation, prepareExplorer } from './explorer.mjs';
import { inspectGuide, prepareGuide } from './guide.mjs';
import { frameTimes, inspectFrame } from './frames.mjs';
import { readDocument, readingBlocks, readNotebook, segment } from './notebook.mjs';
import { sourceLines } from './pdf.mjs';
import { all, check, hash, run, text } from './tools.mjs';

const { decode, cell, pixels, time } = codec();
const tones = ['good', 'warn', 'bad', 'info'];
function checkTone({ tone }) {
  check(tone === undefined || tones.includes(tone), 'tone is one of ' + tones.join(', '));
}
const types = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.mp3': 'audio/mpeg',
  '.wav': 'audio/wav',
  '.ogg': 'audio/ogg',
  '.m4a': 'audio/mp4',
  '.mp4': 'video/mp4',
  '.webm': 'video/webm',
};
const kindOf = {
  '.ipynb': 'notebook',
  '.csv': 'table',
  '.tsv': 'table',
  '.json': 'table',
  '.pdf': 'pdf',
  '.html': 'web',
  ...Object.fromEntries(Object.entries(types).map(([ext, mime]) => [ext, mime.split('/')[0]])),
};
export const guessKind = (file) =>
  /^https?:/.test(file) ? 'web' : (kindOf[extname(file).toLowerCase()] ?? 'text');

function media(file, kind, { base, keep }) {
  const path = resolve(base, file),
    ext = extname(path).toLowerCase(),
    mime = types[ext];
  check(mime?.startsWith(kind + '/'), basename(file) + ' is not one of the supported ' + kind + ' formats');
  const bytes = readFileSync(path);
  return { file: path, mime, sha256: hash(bytes), asset: keep(path, ext) };
}
function rectangle(r) {
  check(
    Array.isArray(r) &&
      r.length === 4 &&
      r.every((n) => Number.isFinite(n) && n >= 0 && n <= 1) &&
      r[0] < r[2] &&
      r[1] < r[3],
    'Expected normalized [left,top,right,bottom]',
  );
  return r;
}
// ImageMagick picks a decoder from the content, and some decoders run other programs. A file only gets one of these.
const formats = { png: /^\x89PNG/, jpeg: /^\xff\xd8\xff/, webp: /^RIFF[^]{4}WEBP/, gif: /^GIF8/ };
export function raster(file) {
  const start = readFileSync(file).toString('latin1', 0, 12);
  const [format] = Object.entries(formats).find(([, sign]) => sign.test(start)) ?? [];
  check(format, basename(file) + ' does not hold a PNG, JPEG or WebP image');
  return format + ':' + file;
}
// Clients refuse images over 5 MB or 8000 px. Every one of them takes JPEG.
export const forAgent = async (file, size) =>
  run('magick', [raster(file) + '[0]', '-auto-orient', '-resize', size + 'x' + size + '>', '-background', 'white', '-flatten', '-quality', 90, 'jpeg:-'], { encoding: 'buffer' });
// Reading a whole file finds a damaged one. Our own captures and drawings only need their size.
async function picture(found, ours) {
  const answer = await run('magick', ['identify', ...(ours ? ['-ping'] : []), '-format', '%w %h %n %[orientation]', raster(found.file)]);
  const [width, height, frames, turn] = answer.trim().split(' ');
  check(frames === '1' && ['Undefined', 'TopLeft'].includes(turn), 'Export a single upright frame first');
  return { ...found, width: Number(width), height: Number(height) };
}
function crop({ run, dir, id }, from, rect, width, height) {
  const [x, y, u, v] = pixels(rect, width, height);
  const geometry = u - x + 'x' + (v - y) + '+' + x + '+' + y,
    file = join(dir, id + '.png');
  run('magick', [from, '-auto-orient', '-crop', geometry, '+repage', file]);
  return { geometry, crop: file };
}
// Whether a file was edited after it was shown. Until then, its lines and cells are where a mark says.
export function changed({ file, path = file, sha256, source }) {
  if (source) return changed(source);
  if (!path || !sha256) return;
  try {
    return hash(readFileSync(path)) !== sha256 || undefined;
  } catch {
    return true; // Moved, deleted or not ours to read.
  }
}
const position = (code, list, what) => {
  const found = /^[1-9]\d*$/.test(code) && list[Number(code) - 1];
  check(found, what + ' not found');
  return found;
};
const withoutRef = (list) => list.map(({ ref, ...rest }) => rest);

function listItems(p, kind) {
  check(Array.isArray(p.items) && p.items.length, 'items must list at least one entry');
  const items = p.items.map((item, i) => {
    const { label, ref = label, value, detail, via, group, tag, tone, command, output } = item;
    const at = 'item ' + (i + 1);
    check(text(label), at + ' needs a label');
    check(text(ref), at + ' has an empty ref');
    check(kind !== 'chart' || Number.isFinite(value), at + ' needs a number in value');
    check(via === undefined || (kind === 'flow' && i > 0 && text(via)), at + ': via labels the arrow into a later flow step');
    for (const [name, v] of Object.entries({ detail, group, tag, command, output }))
      check(v === undefined || typeof v === 'string', at + ': ' + name + ' must be text');
    checkTone(item);
    return { label, ref, value, detail, via, group, tag, tone, command, output };
  });
  const seen = new Set(items.map((x) => x.ref));
  check(seen.size === items.length, 'each item needs its own ref');
  return { items, unit: p.unit };
}
const itemKind = {
  prepare: (p) => listItems(p, p.kind),
  view: (page) => ({ ...page, items: withoutRef(page.items) }),
  inspect: (page, { code }) => ({ item: position(code, page.items, 'Item'), unit: page.unit }),
};

function notebookResult({ page, ...mark }) {
  const { code, dir, id, run } = mark;
  const cropped = /^(C[1-9]\d*[OI][1-9]\d*)-([A-Z0-9]{6})$/.exec(code);
  const rect = cropped && rectangle(decode(cropped[2]));
  return segment(page.cells, cropped ? cropped[1] : code).map((span) => {
    const c = page.cells[span.n - page.cells[0].n];
    const selected = { ...span, id: c.id, type: c.type, execution: c.execution };
    if (!span.output && !span.figure)
      return { ...selected, text: c.lines.slice(span.first - 1, span.last).join('\n') };
    const { image, ...result } = span.figure ? c.images[span.figure - 1] : c.outputs[span.output - 1];
    if (cropped) check(image && result.type !== 'image/gif', 'Expected a static notebook image');
    if (span.row) {
      const values = result.rows[span.row - 1];
      const value = span.column ? values[span.column - 1] : undefined;
      return { ...selected, result: { type: 'table', headers: result.headers, values, value } };
    }
    if (image) {
      const ext = { 'image/png': '.png', 'image/jpeg': '.jpg', 'image/webp': '.webp', 'image/gif': '.gif' }[result.type];
      result.file = join(dir, (cropped ? id.slice(0, -7) : id) + ext);
      writeFileSync(result.file, Buffer.from(image, 'base64'));
      if (cropped) {
        const frame = raster(result.file) + '[0]';
        const [width, height] = run('magick', [frame, '-auto-orient', '-format', '%w %h', 'info:']).split(' ').map(Number);
        Object.assign(result, crop(mark, frame, rect, width, height));
      }
    }
    return { ...selected, result };
  });
}

function interval(page, code) {
  check(code.split('-').length === 2, 'Invalid interval');
  const [a, b] = code.split('-').map((v) => parseInt(v, 36));
  check(a >= 0 && b > a && b <= page.duration, 'Invalid interval');
  return { startMs: a, endMs: b, interval: [a, b].map(time).join(' – ') };
}
async function clip(p, kind, context) {
  check(text(p.file), 'file must name a local ' + kind + ' file');
  const found = media(p.file, kind, context);
  const [seconds, times] = await Promise.all([
    run('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', found.file]),
    kind === 'video' && frameTimes(found.file),
  ]);
  const duration = Math.floor(1000 * Number(seconds));
  check(Number.isSafeInteger(duration) && duration > 0, 'Unreadable duration');
  return { ...found, duration, frameTimes: times || undefined };
}

// Everything a kind needs, in one place: what it archives, what the viewer may see and what a mark means.
export const kinds = {
  table: {
    prepare(p, { base }) {
      if (!p.file) {
        checkTable(p);
        const { columns, rows, start = 'A1', keys } = p;
        return { columns, rows, start, keys, grid: p.start !== undefined || undefined };
      }
      const file = resolve(base, p.file);
      const { table: { total, ...table }, source } = readTableSource(file, p.range, { preview: true });
      const j = p.key === undefined ? -1 : table.columns.indexOf(p.key);
      check(p.key === undefined || j >= 0, 'key names “' + p.key + '”. Columns: ' + table.columns.join(', '));
      const keys = j < 0 ? p.keys : table.rows.map((r) => String(r[j]));
      checkTable({ ...table, keys });
      return { ...table, keys, grid: true, source };
    },
    view: ({ keys, source, ...page }) => page,
    inspect(page, { code }) {
      const [first, last = first] = code.split('-'),
        [r, c] = cell(first),
        [s, d] = cell(last),
        [y, x] = cell(page.start);
      check(
        r >= y && s >= r && s < y + page.rows.length && c >= x && d >= c && d < x + page.columns.length,
        'Invalid cell range',
      );
      const rows = page.rows.slice(r - y, s - y + 1);
      const [row] = rows;
      return {
        source: page.source?.file,
        range: code,
        columns: page.columns.slice(c - x, d - x + 1),
        keys: page.keys?.slice(r - y, s - y + 1),
        values: rows.map((v) => v.slice(c - x, d - x + 1)),
        row: rows.length === 1 ? Object.fromEntries(page.columns.map((name, j) => [name, row[j]])) : undefined,
      };
    },
  },
  chart: {
    prepare(p, { base }) {
      if (p.items) return listItems(p, 'chart');
      const file = p.file && resolve(base, p.file);
      const data = file && readTableSource(file, p.range);
      const table = data ? data.table : { start: 'A2', ...p };
      checkTable(table);
      return { ...prepareChart(p, table), source: data && data.source };
    },
    view: ({ source, ...page }) => (page.items ? itemKind.view(page) : page),
    inspect(page, mark) {
      if (page.items) return itemKind.inspect(page, mark);
      const chart = inspectChart(page, mark.code);
      return chart.series ? { source: page.source?.file, ...chart } : { ...kinds.table.inspect(page, mark), ...chart };
    },
  },
  flow: itemKind,
  items: itemKind,
  diagram: {
    prepare(p) {
      check(
        (text(p.question) || text(p.context)) && text(p.conclusion) && p.evidence,
        'a figure needs what it answers (question or context), what to take from it (conclusion) and its evidence, observed or simulated',
      );
      for (const part of [...(p.nodes ?? []), ...(p.edges ?? [])]) checkTone(part);
      return prepareDiagram(p);
    },
    view: (page) => ({ ...graph(page), nodes: withoutRef(graph(page).nodes) }),
    inspect: (page, { code }) => ({ diagram: inspectDiagram(page, code) }),
  },
  choices: {
    async prepare(p, context) {
      check(Array.isArray(p.options) && p.options.length > 1, 'options must list at least two images');
      check(p.options.length <= 12, 'show at most 12 options at once');
      const options = await all(p.options, async (option, i) => {
        const { label, detail, tag, tone, file, ref = label ?? file } = option;
        check(text(file), 'option ' + (i + 1) + ' needs a file');
        checkTone(option);
        return { label: label ?? 'Option ' + (i + 1), ref, detail, tag, tone, ...(await picture(media(file, 'image', context))) };
      });
      return { options, actions: p.actions ?? ['I choose this one'] };
    },
    view: async (page, { src }) => ({
      ...page,
      options: await all(page.options, async ({ label, detail, tag, tone, width, height, ...o }) => ({
        label, detail, tag, tone, width, height, src: await src(o),
      })),
    }),
    inspect(page, { code, path }) {
      const { asset, file, sha256, mime, ...option } = position(code, page.options, 'Option');
      return { choice: { ...option, source: file, changed: changed({ file, sha256 }), snapshot: path({ asset, sha256 }) } };
    },
  },
  text: {
    prepare(p, { base }) {
      check(text(p.file), 'file must name a text file');
      return readDocument(resolve(base, p.file), p.lines);
    },
    view: ({ path, sha256, ...page }) => ({ ...kinds.notebook.view(page), kind: 'notebook', document: true }),
    inspect(page, mark) {
      const [part] = notebookResult({ page, ...mark });
      const { n, id, type, execution, first, last, ...rest } = part;
      const lines = first && [first + page.first - 1, last + page.first - 1];
      return { source: page.path, sha256: page.sha256, lines, ...rest };
    },
  },
  notebook: {
    prepare(p, { base }) {
      check(text(p.file), 'file must name a notebook');
      return readNotebook(resolve(base, p.file), p.cells, p.outputs);
    },
    view: ({ path, sha256, ...page }) => ({
      ...page,
      cells: page.cells.map(({ id, ...c }) => ({ ...c, blocks: readingBlocks(c.blocks) })),
    }),
    inspect: (page, mark) => ({
      source: page.path,
      sha256: page.sha256,
      cells: notebookResult({ page, ...mark }),
    }),
  },
  image: {
    async prepare(p, context) {
      check(text(p.file), 'file must name a local image');
      const zones = (p.zones ?? []).map((z) => ({
        rect: rectangle(z.rect ?? z), ref: z.ref, label: z.label, text: z.text, hint: z.hint,
      }));
      if (p.selection !== undefined) {
        check(p.selection === 'elements', 'selection only accepts "elements"');
        check(zones.length && zones.every((z) => text(z.label) && text(z.ref)), 'Elements need a label and ref');
        check(new Set(zones.map((z) => z.ref)).size === zones.length, 'Duplicate element ref');
      }
      const { shown, capture, pdf } = p;
      return { ...(await picture(media(p.file, 'image', context), capture || pdf)), selection: p.selection, zones, shown, capture, pdf };
    },
    view: async ({ zones, capture, pdf, ...page }, { src }) => ({
      ...page,
      src: await src(page),
      zones: zones.map((z) => z.rect),
      labels: zones.some((z) => z.label) ? zones.map((z) => z.label) : undefined,
    }),
    inspect(page, mark) {
      const { sep, code } = mark;
      const zone = sep === '.' && /^[1-9]\d*$/.test(code) ? page.zones[Number(code) - 1] : null;
      if (page.selection === 'elements') check(zone, 'Expected an element ID');
      const rect = rectangle(sep === '-' ? decode(code) : zone?.rect);
      return {
        ref: zone?.ref,
        label: zone?.label,
        text: zone?.text,
        hint: zone?.hint,
        capture: page.capture,
        ...(page.pdf && sourceLines(mark, page.pdf, rect, zone)),
        ...crop(mark, raster(mark.snapshot), rect, page.width, page.height),
      };
    },
  },
  audio: {
    prepare: (p, context) => clip(p, 'audio', context),
    async view(page, { src, wave }) {
      const [sound, shape] = await Promise.all([src(page), wave(page, 120)]);
      return { ...page, src: sound, wave: shape };
    },
    inspect: (page, { code }) => interval(page, code),
  },
  video: {
    prepare: (p, context) => clip(p, 'video', context),
    async view(page, { src, film, wave }) {
      const [clip, pictures, shape] = await Promise.all([src(page), film(page), wave(page, 1200)]);
      // A silent track has no shape to show.
      const heard = shape?.peaks.some(Boolean) ? shape : undefined;
      return { ...page, src: clip, strip: { film: pictures ?? [], wave: heard } };
    },
    inspect(page, mark) {
      // An area can belong to a range: F<frame>R<area>-<start>-<end>.
      const [, shot, range] = /^(?:(F[1-9]\d*(?:R[A-Z0-9]{6})?)(?:-(?=.*-)|$))?(.*)$/.exec(mark.code);
      const span = range && interval(page, range);
      if (!shot) return span;
      const { rect, frame } = inspectFrame({ ...mark, code: shot }, page);
      return { ...span, frame, ...(rect && crop(mark, frame.file, rect, frame.width, frame.height)) };
    },
  },
  explorer: {
    prepare: prepareExplorer,
    view: (page) => ({ ...page, records: withoutRef(page.records) }),
    inspect: (page, { code, pages }) => ({ simulation: inspectSimulation(page, code, pages) }),
  },
  guide: {
    prepare: prepareGuide,
    view: (page) => ({
      ...page,
      points: withoutRef(page.points),
      edges: withoutRef(page.edges),
      steps: withoutRef(page.steps),
    }),
    inspect: (page, { code, pages }) => ({ guide: inspectGuide(page, code, pages) }),
  },
};
