import { randomUUID } from 'node:crypto';
import {
  constants, copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, statSync, writeFileSync,
} from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { basename, dirname, extname, join, resolve } from 'node:path';
import { renderChart } from '../assets/chart.mjs';
import { renderDiagram } from '../assets/diagram.mjs';
import { renderExplorer } from '../assets/explorer.mjs';
import { renderGuide } from '../assets/guide.mjs';
import { videoFrames } from '../assets/video.mjs';
import { timeline } from '../assets/timeline.mjs';
import { waveform } from '../assets/waveform.mjs';
import { chartSeries, parseJson } from './data.mjs';
import { createEvaluator, simulate } from './explorer.mjs';
import { guideFrame } from './guide.mjs';
import { changed, guessKind, kinds, raster } from './kinds.mjs';
import { linkedRows } from './linked.mjs';
import { codec } from './marks.mjs';
import { segment } from './notebook.mjs';
import { readPdf } from './pdf.mjs';
import { compareCells, prepareViews } from './revisions.mjs';
import { all, check, hash, run, runNow, text } from './tools.mjs';
import { captureWeb } from './web.mjs';

// One archive per user, so an ID resolves from any project or thread on this machine.
export const store = () =>
  resolve(process.env.POINTABLE_UI_HOME || join(process.env.XDG_DATA_HOME || join(homedir(), '.local/share'), 'pointable-ui'));
const read = (file) => readFileSync(new URL(file, import.meta.url), 'utf8');
const notes = ['question', 'context', 'conclusion'];

// A file or URL is a complete request. A spec is for choosing, combining or explaining.
export function load(input, base = process.cwd()) {
  if (typeof input !== 'string') return { spec: input, base };
  if (/^https?:/.test(input)) return { spec: { pages: [{ url: input }] }, base };
  const file = resolve(base, input);
  check(existsSync(file), 'no such file: ' + file);
  if (extname(file).toLowerCase() === '.json') {
    const spec = parseJson(readFileSync(file, 'utf8'));
    if (!Array.isArray(spec) && (spec.pages || spec.kind)) return { spec, base: dirname(file) };
  }
  return { spec: { pages: [{ file: basename(file) }] }, base: dirname(file) };
}

const nameOf = (p, i) => 'Page ' + (i + 1) + (text(p?.title) ? ' “' + p.title + '”' : '') + ': ';
async function inPage(p, i, work) {
  try {
    return await work();
  } catch (e) {
    throw Error(nameOf(p, i) + e.message, { cause: e });
  }
}

// ---- Archive ----
export async function archive(spec, base) {
  // A page can stand alone. In a PDF its own "pages" are page numbers.
  const { layout = 'pages' } = spec;
  const given = spec.kind || spec.file || spec.url ? [spec] : spec.pages;
  check(Array.isArray(given) && given.length, 'pages must list at least one page');
  check(['pages', 'linked', 'compare'].includes(layout), 'layout is pages, linked or compare');
  const scratch = mkdtempSync(join(tmpdir(), 'pointable-ui-'));
  try {
    const files = new Map(); // Name in the archive → file to copy
    const keep = (name) => (from, ext, stem = name) => {
      files.set(stem + ext, from);
      return stem + ext;
    };
    const each = (list, work) => all(list, (p, i) => inPage(p, i, () => work(p, i)));
    // A web page and a PDF turn into several pages.
    const parts = await each(given, (p, i) => {
      const kind = p.kind ?? guessKind(p.file ?? p.url ?? '');
      const page = { ...p, kind },
        own = join(scratch, String(i));
      if (kind !== 'web' && kind !== 'pdf') return page;
      mkdirSync(own);
      if (kind === 'web') return captureWeb(page, { base, scratch: own });
      return readPdf(page, { base, scratch: own, keep: keep('source' + (i + 1)) });
    });
    const expanded = parts.flat();
    const pages = await each(expanded, async (p, i) => {
      const { kind, evidence } = p;
      check(Object.hasOwn(kinds, kind), 'kind is one of ' + [...Object.keys(kinds), 'web', 'pdf'].join(', '));
      const title = p.title ?? (p.file ? basename(p.file) : undefined);
      check(text(title), 'title must say what this is');
      for (const field of [...notes, 'origin'])
        check(p[field] === undefined || text(p[field]), field + ' must be text');
      check(evidence === undefined || ['observed', 'simulated'].includes(evidence), 'evidence is observed or simulated');
      const { actions } = p;
      check(
        actions === undefined || (Array.isArray(actions) && actions.length && actions.length < 6 && actions.every((a) => text(a) && a.length < 41)),
        'actions takes up to five short texts',
      );
      let n = 0;
      const context = {
        base,
        keep: (from, ext) => keep(i + 1 + (kind === 'choices' ? '-' + ++n : ''))(from, ext),
      };
      const page = await kinds[kind].prepare({ ...p, title }, context);
      // A capture lives in the archive. Its temporary path means nothing later.
      if (p.capture || p.pdf) delete page.file;
      const origin = p.origin ?? page.file ?? page.path ?? page.source?.file ?? 'this conversation';
      return { kind, title, origin, ...Object.fromEntries([...notes, 'evidence', 'actions'].map((k) => [k, p[k]])), ...page };
    });
    await each(pages, checkAnchors(layout === 'pages' && spec.parameter === undefined, pages));
    const comparisons = prepareViews({ ...spec, layout, pages: expanded }, pages);
    if (layout === 'linked') linkedRows(pages);
    const manifest = JSON.stringify({ version: 2, ...(layout === 'pages' ? {} : { layout }), pages });
    const revision = claim(manifest, files);
    return { revision, dir: join(store(), revision), comparisons };
  } finally {
    rmSync(scratch, { recursive: true, force: true });
  }
}

// A guide and an explorer can point at a notebook cell of the same sheet.
function checkAnchors(plain, pages) {
  const target = (a) => {
    const source = pages[a.page - 1];
    return source?.kind === 'notebook' && source.cells.find((c) => c.n === a.cell);
  };
  return (p) => {
    if (p.kind !== 'guide' && p.kind !== 'explorer') return;
    check(plain, p.kind + ' needs the pages layout without a parameter');
    if (p.notebook) check(target(p.notebook), 'Missing notebook cell for explorer');
    for (const { notebook: a } of p.steps ?? []) {
      const cell = a && target(a);
      check(!a || (cell && (!a.lines || a.lines[1] <= cell.lines.length)), 'Missing guide cell or lines');
    }
  };
}

// An archive is made apart and moved in whole, because two agents can ask for the same one at once.
function adopt(revision, fill) {
  const dir = join(store(), revision);
  if (existsSync(join(dir, 'manifest.json'))) return;
  mkdirSync(store(), { recursive: true, mode: 0o700 });
  const made = mkdtempSync(join(store(), 'new-'));
  try {
    fill(made);
    renameSync(made, dir);
  } catch (e) {
    rmSync(made, { recursive: true });
    if (!existsSync(join(dir, 'manifest.json'))) throw e;
  }
}
// The same content always gets the same name. A clash gets a longer one, never the old archive.
function claim(manifest, files) {
  const digest = hash(manifest).toUpperCase();
  for (let size = 5; ; size++) {
    const revision = 'M' + digest.slice(0, size);
    adopt(revision, (dir) => {
      writeFileSync(join(dir, 'manifest.json'), manifest);
      for (const [name, from] of files) copyFileSync(from, join(dir, name), constants.COPYFILE_FICLONE);
    });
    if (readFileSync(join(store(), revision, 'manifest.json'), 'utf8') === manifest) return revision;
  }
}

function find(revision, last) {
  check(/^M[0-9A-F]{5,}$/.test(revision), 'Expected a revision such as M3B72E');
  const dir = join(store(), revision),
    manifest = join(dir, 'manifest.json');
  check(existsSync(manifest), 'No sheet ' + revision + ' in ' + store() + '. If it was made on another machine, resolve it there.');
  const raw = readFileSync(manifest, 'utf8');
  check(hash(raw).toUpperCase().startsWith(revision.slice(1)), 'Snapshot changed: ' + dir);
  // A revision is only a digest prefix. Reuse a parse only for the exact same contents.
  if (last?.raw === raw && last.dir === dir) return last.sheet;
  const sheet = { dir, ...JSON.parse(raw) };
  if (last) Object.assign(last, { dir, raw, sheet });
  return sheet;
}
// Older archives name each copy after its page.
const asset = (p, i) => p.asset ?? i + 1 + extname(p.file ?? '').toLowerCase();
function verified(file, sha256) {
  const bytes = readFileSync(file);
  check(hash(bytes) === sha256, 'Snapshot media changed: ' + file);
  return bytes;
}

// ---- What the viewer receives ----
const LIGHT = 400_000;
const dataUrl = (mime, bytes) => 'data:' + mime + ';base64,' + bytes.toString('base64');
// The archive keeps the original. The sheet can use a lighter copy, which phones open much faster.
// `share` is how many pages divide what T3 can show. A long song gets a lower rate, down to where it is heard.
// Verify synchronously so a bad snapshot stops audio before the waveform starts.
function displaySource(file, { mime, duration, sha256 }, share) {
  const bytes = verified(file, sha256);
  const size = bytes.length;
  const rate = Math.min(192, Math.floor(26e6 / duration / share));
  const sound = mime === 'audio/wav' && rate >= 96;
  if (size < LIGHT || !(sound || mime.startsWith('image/'))) return dataUrl(mime, bytes);
  const [light, type] = sound ? [file + '.view.m4a', 'audio/mp4'] : [file + '.view.webp', 'image/webp'];
  // A queued conversion must not hold on to the original. Verify it again if we need it later.
  if (existsSync(light)) return smallerCopy() ?? dataUrl(mime, bytes);
  return convert();

  function smallerCopy() {
    if (statSync(light).size < size) return dataUrl(type, readFileSync(light));
  }
  async function convert() {
    const made = light + randomUUID();
    if (sound) await run('ffmpeg', ['-v', 'error', '-nostdin', '-i', file, '-vn', '-c:a', 'aac', '-b:a', rate + 'k', '-f', 'mp4', made]);
    else await run('magick', [raster(file), '-resize', '2400x12000>', '-quality', 90, '-define', 'webp:method=2', 'webp:' + made]);
    renameSync(made, light);
    return smallerCopy() ?? dataUrl(mime, verified(file, sha256));
  }
}
// Optional display data only. The player and time fields work without it.
async function audioEnvelope(path, duration) {
  if (duration > 300000) return;
  try {
    const rate = 8000;
    const pcm = await run('ffmpeg', [
      '-v', 'error', '-nostdin', '-i', path, '-vn', '-ac', 1, '-ar', rate, '-f', 's16le', '-',
    ], { encoding: 'buffer', timeout: 10000 });
    const count = pcm.length / 2;
    if (!count) return;
    const peaks = Array(120).fill(0);
    for (let i = 0; i < count; i++) {
      const index = Math.floor((i * peaks.length) / count);
      peaks[index] = Math.max(peaks[index], Math.abs(pcm.readInt16LE(i * 2)));
    }
    const max = Math.max(1, ...peaks);
    return { peaks: peaks.map((n) => Math.round((n / max) * 94)), seconds: Math.min(count / rate, duration / 1000) };
  } catch {
    return undefined;
  }
}
// Small pictures spread over a clip, for the strip under it. Kept beside the archived file, because a
// long clip takes a moment. Without them the player and time fields still work.
async function filmStrip(path, duration) {
  const kept = path + '.film.json';
  if (existsSync(kept)) return JSON.parse(readFileSync(kept, 'utf8'));
  try {
    const found = await all(Array(10).fill(), (_, i, { length }) =>
      run('ffmpeg', [
        '-v', 'error', '-nostdin', '-ss', ((i + 0.5) * duration) / length / 1000, '-i', path, '-map', '0:V:0', '-frames:v', 1,
        '-vf', 'scale=144:108:force_original_aspect_ratio=increase,crop=144:108', '-q:v', 6, '-c:v', 'mjpeg', '-f', 'image2pipe', '-',
      ], { encoding: 'buffer', timeout: 10000 }),
    );
    // A picture can end before its sound does. The last one stays, as in the player.
    let last = found.find((bytes) => bytes.length);
    if (!last) return;
    const film = found.map((bytes) => dataUrl('image/jpeg', (last = bytes.length ? bytes : last)));
    const made = kept + randomUUID();
    writeFileSync(made, JSON.stringify(film));
    renameSync(made, kept);
    return film;
  } catch {
    return undefined;
  }
}
// Everything a sheet shows comes from its archive, so an old one can be shown again.
export async function open(revision) {
  const { dir, layout, pages } = find(revision);
  const sheets = await all(pages, async (page, i) => {
    const tools = {
      src: (p) => displaySource(join(dir, asset(p, i)), p, pages.length),
      wave: (p) => audioEnvelope(join(dir, asset(p, i)), p.duration),
      film: (p) => filmStrip(join(dir, asset(p, i)), p.duration),
    };
    const { origin, file, path, sha256, mime, asset: _, ...view } = await kinds[page.kind].view(page, tools);
    return view;
  });
  const compared = pages[0].role === 'original';
  return {
    revision,
    dir,
    sheets,
    links: layout === 'linked' ? linkedRows(pages) : null,
    comparisons: compared ? pages.slice(1).map((p) => compareCells(pages[0], p)) : null,
  };
}

// ---- The page itself ----
const parts = [
  { use: (p) => p.kind === 'notebook', css: ['notebook.css'] },
  { use: (p) => p.kind === 'diagram', code: [renderDiagram], css: ['diagram.css'], files: ['vendor/dagre.min.js'] },
  { use: (p) => p.kind === 'chart' && !p.items, code: [chartSeries, renderChart], css: ['chart.css'] },
  { use: (p) => p.kind === 'audio', code: [waveform] },
  { use: (p) => p.frameTimes, code: [videoFrames] },
  { use: (p) => p.strip, code: [timeline] },
  { use: (p) => p.kind === 'explorer' || p.kind === 'guide', code: [createEvaluator] },
  { use: (p) => p.kind === 'explorer', code: [simulate, renderExplorer], css: ['explorer.css'] },
  { use: (p) => p.kind === 'guide', code: [guideFrame, renderGuide], css: ['guide.css'] },
];
export const partsFor = (sheets) => parts.filter(({ use }) => sheets.some(use));
export const bundle = (sheets) => bundleParts(partsFor(sheets));
export function bundleParts(requested) {
  // Several sheets can share a viewer. Include each part once, in dependency order.
  const used = parts.filter((part) => requested.includes(part));
  const pick = (key) => used.flatMap((part) => part[key] ?? []);
  return {
    css: ['sheet.css', ...pick('css')].map((file) => read('../assets/' + file)).join('\n'),
    code: [
      ...pick('files').map((file) => read('../assets/' + file)),
      ...[codec, segment, ...pick('code')].map(String),
      read('../assets/sheet.js'),
    ].join('\n'),
  };
}
// Text that quotes HTML must not end the script, nor look to T3 like a style of the page.
export const embed = (value) => JSON.stringify(value).replaceAll('<', '\\u003c').replaceAll('=', '\\u003d');
export function page(css, code, shell = read('../assets/sheet.html')) {
  // A closing tag inside a library string would end the script early.
  const safe = code.replaceAll('</script', '<\\/script');
  return shell.replace('/*css*/', () => css).replace('/*code*/', () => safe);
}
function standalone({ dir, ...sheet }) {
  const { css, code } = bundle(sheet.sheets);
  return page(css, code + '\nwindow.sheet = viewer(document.querySelector("main"), ' + embed(sheet) + ', null);');
}
export async function build(input, base) {
  const loaded = load(input, base);
  const { revision } = await archive(loaded.spec, loaded.base);
  return publish(revision);
}
export async function publish(revision, opened = open(revision)) {
  const sheet = await opened;
  const file = join(sheet.dir, 'sheet.html');
  writeFileSync(file, standalone(sheet));
  return { ...sheet, file };
}

// ---- Marks ----
// Only share a parse among the marks from one browser evaluation. Skip external commands.
export function checkMarks(ids, tried) {
  const last = {}, problems = [];
  for (const id of ids) {
    if (tried.has(id)) continue;
    tried.add(id);
    try {
      resolveMark(id, () => '', last);
    } catch (e) {
      problems.push(id + ' does not resolve: ' + e.message);
    }
  }
  return problems;
}

export function inspect(id, run = runNow) {
  return resolveMark(id, run);
}

function resolveMark(id, run, last) {
  const m = /^(M[A-F0-9]{5,})-([1-9]\d*)([.-])([A-Z0-9]+(?:-[A-Z0-9]+)?)$/.exec(id.trim().toUpperCase());
  check(m, 'Expected a mark such as M3B72E-1.2');
  const [mark, revision, n, sep, code] = m,
    i = Number(n) - 1;
  const { dir, pages } = find(revision, last);
  const p = pages[i];
  check(p, 'Page not found');
  if (p.kind !== 'image') check(sep === '.', 'Expected a dot before the last part');
  const path = (q) => {
    const file = join(dir, asset(q, i));
    verified(file, q.sha256);
    return file;
  };
  const media = ['image', 'audio', 'video'].includes(p.kind);
  const snapshot = media ? path(p) : undefined;
  return {
    id: mark,
    kind: p.kind,
    title: p.title,
    question: p.question,
    origin: p.origin,
    evidence: p.evidence,
    role: p.role,
    parameter: p.parameter,
    source: p.file,
    changed: changed(p),
    snapshot,
    ...kinds[p.kind].inspect(p, { sep, code, id: mark, dir, pages, path, snapshot, run }),
  };
}
