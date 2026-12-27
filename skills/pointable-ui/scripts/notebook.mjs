import { readFileSync, realpathSync } from 'node:fs';
import { basename, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { check, hash, part, run } from './tools.mjs';

function text(value) {
  if (typeof value === 'string') return value;
  if (Array.isArray(value) && value.every((s) => typeof s === 'string')) return value.join('');
  throw Error('Expected a notebook string or string array');
}

// Plain fallback for unsupported rich outputs.
function output(o) {
  if (o.output_type === 'stream')
    return { type: o.name === 'stderr' ? 'stderr' : 'stdout', text: text(o.text) };
  if (o.output_type === 'error')
    return {
      type: 'error',
      text: (o.traceback?.join('\n') || [o.ename, o.evalue].join(': ')).replace(/\x1b\[[0-9;]*m/g, ''),
    };
  for (const mime of ['image/png', 'image/jpeg']) {
    if (o.data?.[mime]) {
      const image = text(o.data[mime]).replace(/\s/g, '');
      if (/^[a-z0-9+/]+=*$/i.test(image)) return { type: mime, image };
    }
  }
  if (o.data?.['text/plain'] != null) return { type: 'text', text: text(o.data['text/plain']) };
  return { type: 'omitted', text: 'No preview for this rich output' };
}

export async function readNotebook(input, range, outputs = true) {
  const path = realpathSync(input);
  const bytes = readFileSync(path);
  const nb = JSON.parse(bytes.toString('utf8'));
  if (nb.nbformat !== 4 || !Array.isArray(nb.cells) || !nb.cells.length)
    throw Error('Expected a nonempty nbformat 4 notebook');
  const [first, last] = part('cells', range ?? [1, nb.cells.length], nb.cells.length);
  check(typeof outputs === 'boolean', 'outputs must be true or false');
  const cells = nb.cells.slice(first - 1, last).map((c, i) => {
    if (!['code', 'markdown', 'raw'].includes(c.cell_type)) throw Error('Invalid notebook cell type');
    const lines = text(c.source).replace(/\r\n?/g, '\n').split('\n');
    if (lines.length > 1 && lines.at(-1) === '') lines.pop();
    return {
      n: first + i,
      id: typeof c.id === 'string' ? c.id : undefined,
      type: c.cell_type,
      execution: Number.isSafeInteger(c.execution_count) ? c.execution_count : null,
      lines,
      outputs: outputs && c.cell_type === 'code' ? (c.outputs ?? []).map(output) : [],
    };
  });
  const language = nb.metadata?.language_info?.name || nb.metadata?.kernelspec?.language || 'python';
  await present(cells, {
    root: dirname(path),
    language,
    sources: cells.map((c) => {
      const source = nb.cells[c.n - 1];
      return {
        attachments: source.attachments ?? {},
        bundles: c.outputs.map((o, i) => {
          const data = source.outputs[i].data ?? {};
          return o.image ? {} : { 'text/html': data['text/html'], 'image/svg+xml': data['image/svg+xml'] };
        }),
      };
    }),
  });
  return { path, sha256: hash(bytes), cells };
}

// Formatted Markdown, colored code and static tables. Without the tools, the source is shown.
async function present(cells, { root, language, file, sources }) {
  const helper = fileURLToPath(new URL('./notebook_view.py', import.meta.url));
  const input = { root, language, file, cells: cells.map((c, i) => ({ type: c.type, lines: c.lines, ...sources[i] })) };
  try {
    const extra = JSON.parse(await run('python3', ['-I', helper], { input: JSON.stringify(input) }));
    for (const [i, { views, ...presentation }] of extra.entries()) {
      const c = cells[i];
      Object.assign(c, presentation);
      if (views) c.outputs = c.outputs.map((o, j) => views[j] ?? o);
    }
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
    console.error('Python 3 unavailable. Using plain notebook source and saved outputs.');
  }
}

const LINES = 1500;
// A Markdown, LaTeX or code file reads as one cell whose lines keep their numbers in the file.
export async function readDocument(input, range) {
  const path = realpathSync(input);
  const bytes = readFileSync(path);
  if (bytes.includes(0)) throw Error('expected a text file');
  const all = bytes.toString('utf8').replace(/\r\n?/g, '\n').split('\n');
  if (all.length > 1 && all.at(-1) === '') all.pop();
  const [first, last] = part('lines', range ?? [1, all.length], all.length);
  check(last - first < LINES, last - first + 1 + ' lines are too many to read. Set lines to a part of the file.');
  const markdown = /\.(md|markdown|qmd|rmd)$/i.test(path);
  const cells = [
    { n: 1, type: markdown ? 'markdown' : 'code', execution: null, lines: all.slice(first - 1, last), outputs: [] },
  ];
  await present(cells, { root: dirname(path), language: '', file: basename(path), sources: [{ attachments: {}, bundles: [] }] });
  return { path, sha256: hash(bytes), first, cells };
}

// Give each list entry its own target, then drop the position of every single word.
export function readingBlocks(blocks) {
  const lines = (node) =>
    typeof node === 'string' || node.figure ? [] : [node.first, node.last, ...node.children.flatMap(lines)].filter(Boolean);
  const plain = (node) => {
    if (typeof node === 'string' || node.figure) return [node];
    const children = [];
    for (const child of node.children.flatMap(plain))
      if (typeof child === 'string' && typeof children.at(-1) === 'string') children[children.length - 1] += child;
      else children.push(child);
    return node.tag === 'span' && !node.attrs ? children : [{ tag: node.tag, attrs: node.attrs, children }];
  };
  const block = (node, extra) => {
    const at = lines(node);
    return { first: node.first ?? Math.min(...at), last: node.last ?? Math.max(...at), ...extra };
  };
  return blocks?.flatMap((node) => {
    if (typeof node === 'string') return node.trim() ? [node] : [];
    // Pandoc 3.7 puts the list's source position on a surrounding div.
    const inner = node.tag === 'div' ? node.children.filter((c) => typeof c !== 'string' || c.trim()) : [];
    const list = inner.length === 1 ? inner[0] : node;
    const entries = ['ul', 'ol'].includes(list.tag) ? list.children.filter((c) => c.tag === 'li') : [];
    if (!entries.length || entries.some((li) => !lines(li).length))
      return node.figure ? [node] : plain(node).map((n) => (n.tag ? { ...n, ...block(node) } : n));
    return entries.map((li, i) => ({
      tag: list.tag,
      attrs: list.tag === 'ol' ? { start: String(i + 1) } : undefined,
      children: plain(li),
      ...block(li),
    }));
  });
}

// This function also runs in the sheet. Coordinates refer to notebook order, never In[n].
export function segment(cells, code) {
  const lookup = (n) => {
    const c = cells[Number(n) - cells[0].n];
    if (!c) throw Error('Cell outside reviewed segment');
    return c;
  };
  const figure = /^C([1-9]\d*)I([1-9]\d*)$/.exec(code);
  if (figure) {
    const c = lookup(figure[1]),
      figureNumber = Number(figure[2]);
    if (!c.images?.[figureNumber - 1]) throw Error('Unknown Markdown image');
    return [{ n: c.n, figure: figureNumber }];
  }
  const result = /^C([1-9]\d*)O([1-9]\d*)(?:R([1-9]\d*)(?:V([1-9]\d*))?)?$/.exec(code);
  if (result) {
    const c = lookup(result[1]),
      output = Number(result[2]);
    const target = c.outputs[output - 1];
    if (!target) throw Error('Unknown cell output');
    if (result[3]) {
      const row = Number(result[3]),
        column = result[4] ? Number(result[4]) : undefined;
      const values = target.rows?.[row - 1];
      if (!values || column > values.length) throw Error('Unknown table row or value');
      return [{ n: c.n, output, row, column }];
    }
    return [{ n: c.n, output }];
  }
  const endpoints = code.split('-').map((token) => {
    const m = /^C([1-9]\d*)(?:L([1-9]\d*))?$/.exec(token);
    if (!m) throw Error('Invalid notebook mark');
    const c = lookup(m[1]),
      line = Number(m[2] ?? 0);
    if (line > c.lines.length) throw Error('Invalid line');
    return { n: c.n, line };
  });
  const [a, b = a] = endpoints;
  const spans = [];
  for (let n = a.n; n <= b.n; n++) {
    const c = lookup(n),
      first = n === a.n && a.line ? a.line : 1,
      last = n === b.n && b.line ? b.line : c.lines.length;
    if (first > last) throw Error('Reversed line range');
    spans.push({ n, first, last });
  }
  if (!spans.length) throw Error('Reversed cell range');
  return spans;
}
