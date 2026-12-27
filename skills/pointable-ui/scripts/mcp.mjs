import { randomBytes } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';
import { createInterface } from 'node:readline';
import { setTimeout as sleep } from 'node:timers/promises';
import { archive, bundleParts, embed, inspect, load, open, page, partsFor, publish, store } from './core.mjs';
import { check } from './check.mjs';
import { help } from './help.mjs';
import { forAgent, kinds } from './kinds.mjs';
import { all } from './tools.mjs';

// The same actions as the command line, plus one thing it cannot do: a sheet shown this way tells
// the agent what the user tapped, with no ID to copy.
const APP = 'ui://marks/sheet';
const MIME = 'text/html;profile=mcp-app';
const LIMIT = 4.8 * 1024 * 1024; // T3 keeps app pages up to 5 MiB.
const asset = (name) => readFileSync(new URL('../assets/' + name, import.meta.url), 'utf8');

const word = { type: 'string' };
const input = {
  type: 'object',
  properties: {
    file: { ...word, description: 'One file or URL to show as it is: .ipynb, .csv, .md, .pdf, source code, image, audio, video, .html or http(s)://. Absolute, or relative to the project.' },
    pages: {
      type: 'array',
      description: 'To choose, combine or explain: one object per page, with the fields of its kind. Call help with a kind for those fields and an example.',
      items: {
        type: 'object',
        additionalProperties: true,
        properties: {
          kind: { ...word, enum: [...Object.keys(kinds), 'web', 'pdf'] },
          title: word,
          file: word,
          question: { ...word, description: 'What the page answers. Becomes its heading.' },
          context: { ...word, description: 'One sentence the reader needs first.' },
          conclusion: { ...word, description: 'What to take from it.' },
          evidence: { ...word, enum: ['observed', 'simulated'], description: 'Observed was measured or run. Simulated is assumed.' },
          actions: { type: 'array', items: word, description: 'Up to five one-tap replies, such as ["Keep", "Drop"].' },
        },
      },
    },
    layout: { ...word, enum: ['pages', 'linked', 'compare'], description: 'See help layouts, also for parameter.' },
    parameter: { type: 'object' },
    revision: { ...word, description: 'An earlier sheet, such as M1BC40.' },
  },
};
const same = { type: 'object', properties: { file: word, pages: { type: 'array', items: { type: 'object' } }, layout: word, parameter: { type: 'object' }, revision: word } };
const local = { readOnlyHint: true, openWorldHint: false };
const writes = { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: true };
const tools = [
  {
    name: 'show',
    title: 'Show a sheet',
    description:
      'Show a result in the conversation so the user can point at any part of it: a bar, cell, line, paragraph, web component, step, image area, sound or video frame. What they tap, with their notes, arrives with their next message. Pass file for one thing as it is, or pages.',
    inputSchema: input,
    annotations: writes,
    _meta: { ui: { resourceUri: APP } },
  },
  {
    name: 'check',
    title: 'Check a sheet',
    description:
      'Look at a sheet before showing it. Takes the input of show, displays nothing to the user, and returns its problems and how it looks on a phone.',
    inputSchema: same,
    annotations: writes,
  },
  {
    name: 'inspect',
    title: 'Resolve marks',
    description:
      'Find what mark IDs such as M1BC40-1.2 mean: the source file, the value, lines or component, and an image of the area when there is one. `changed` means the file was edited since, so the place may have moved.',
    inputSchema: { type: 'object', properties: { ids: { type: 'array', items: word, minItems: 1 } }, required: ['ids'] },
    annotations: local,
  },
  {
    name: 'help',
    title: 'How to write a page',
    description: 'The fields and an example of one or more kinds of page. Without a kind: how to write a good sheet, and the list of kinds.',
    inputSchema: { type: 'object', properties: { kind: { ...word, description: 'Such as "chart", or "chart, layouts" for both.' } } },
    annotations: local,
  },
  {
    name: 'sheet_state',
    description: 'Used by the sheet itself. Keeps its open page and marks.',
    inputSchema: { type: 'object', properties: { view: word, state: { type: 'object' } }, required: ['view'] },
    annotations: local,
    _meta: { ui: { visibility: ['app'] } },
  },
];
// Some clients read only the first 512 characters.
const instructions = `Use show when the user will want to comment on a result: a chart, table, notebook, document, PDF, web page, diagram, set of options, image, sound or video. They tap a part and write their request. The IDs of what they tapped come with their message: call inspect on them before changing anything. Call help before writing pages, and check before showing them. The user often reads on a phone, so put the main point first and keep pages short. Keep plain answers in the chat.`;

export function serve() {
  let client = '';
  // T3 reads one fixed address after each show, and two reads can come in any order. So a page carries
  // every sheet that may be waiting for it. T3 stops waiting after 20 seconds.
  const recent = ({ at }) => Date.now() - at < 20000;
  let unread = [], // Oldest first
    read = []; // Newest first
  const text = (value) => ({ type: 'text', text: typeof value === 'string' ? value : JSON.stringify(value) });
  const image = (data) => ({ type: 'image', data: data.toString('base64'), mimeType: 'image/jpeg' });
  const inApp = () => !!process.env.T3CODE_THREAD_ID && /claude|codex/i.test(client);

  function given({ file, pages, revision: _, ...rest }) {
    const list = typeof pages === 'string' ? JSON.parse(pages) : pages;
    if (!list && !file) throw Error('Give a file, or pages.');
    return list ? { ...rest, pages: list } : file;
  }
  // Keep one empty viewer for the usual show → read sequence. No sheet data is cached here.
  let viewer;
  function app(parts) {
    if (viewer && parts.length === viewer.parts.length && parts.every((part, i) => part === viewer.parts[i])) return viewer;
    const { css, code } = bundleParts(parts);
    const html = page(css + '\n' + asset('app.css'), code + '\n' + asset('app.js') + '\nconnect([/*sheets*/]);');
    const [before, after] = html.split('/*sheets*/');
    viewer = { parts, before, after, size: Buffer.byteLength(before) + Buffer.byteLength(after) };
    return viewer;
  }
  const calls = {
    async show(args) {
      let revision = args.revision?.toUpperCase();
      if (!revision) {
        const { spec, base } = load(given(args));
        ({ revision } = await archive(spec, base));
      }
      const opened = await open(revision),
        { dir, ...sheet } = opened;
      const names = sheet.sheets.map((p) => p.title).join(', ');
      // Keep the escaped sheet we measure. A read can then combine it with others
      // without serializing their contents again or retaining the original objects.
      const parts = partsFor(sheet.sheets), data = embed(sheet);
      const size = app(parts).size + Buffer.byteLength(data);
      if (!inApp() || size > LIMIT) {
        const why = size > LIMIT ? 'It is too large to show from here.' : 'This client does not show it by itself.';
        const { file } = await publish(revision, opened);
        return { content: [text(`Built ${revision} (${names}). ${why} It is in ${file}: show that file with html_render in T3, or give the user the path to open in a browser. There they copy the ID of a mark and paste it in the chat.`)] };
      }
      // Two large sheets do not fit in one page. The first is about to be read, so the second waits for that.
      // T3 never reads what a subagent shows. After five seconds such a sheet gives way.
      const waiting = () => (unread = unread.filter(recent)).reduce((n, s) => n + s.size, 0);
      for (let i = 0; waiting() + size > LIMIT; i++) {
        if (i < 50) await sleep(100);
        else unread = [];
      }
      unread.push({ revision, parts, data, size, at: Date.now() });
      return {
        content: [text(`Shown to the user as ${revision} (${names}). Their marks arrive with their next message, as IDs like ${revision}-1.2 for inspect.`)],
        // Each showing keeps its own marks, also when it repeats an earlier sheet.
        structuredContent: { revision, view: revision + '-' + randomBytes(4).toString('hex') },
      };
    },
    async check(args) {
      const loaded = args.revision ? null : load(given(args));
      const { revision, file, problems, notes, images } = await check(loaded ? loaded.spec : { revision: args.revision }, loaded?.base);
      // The desktop pictures stay on disk, unless something is wrong there.
      const shown = images.filter((i) => i.name === 'phone' || i.failed).slice(0, 6),
        rest = images.filter((i) => !shown.includes(i));
      const summary = [
        problems.length ? 'Problems:\n' + problems.map((p) => '- ' + p).join('\n') : 'No problems found.',
        ...notes,
        `Below, on a phone: ${shown.map((i) => i.title + (i.name === 'phone' ? '' : ' (desktop)')).join(', ')}.` +
          (rest.length ? ` Also in ${dirname(file)}/check: ${rest.map((i) => basename(i.file)).join(', ')}.` : ''),
        `The user has not seen it. To show it, call show with revision ${revision}.`,
      ];
      return { content: [text(summary.join('\n')), ...shown.map((i) => image(readFileSync(i.file)))] };
    },
    async inspect({ ids, id = ids }) {
      if (!id?.length) throw Error('Give ids, such as ["M1BC40-1.2"].');
      // `changed` already says what an agent would use the hash for.
      const found = [id].flat().flatMap((s) => s.trim().split(/\s+/)).map((s) => {
        const { origin, sha256, ...mark } = inspect(s);
        return origin === mark.source ? mark : { ...mark, origin };
      });
      // An option was seen before, so a small picture tells which one it is.
      const pictures = found.flatMap((m) => [
        [m.crop ?? m.frame?.file, 1568],
        [m.choice?.snapshot, 800],
        ...(m.cells ?? []).map((c) => [c.result?.crop ?? c.result?.file, 1568]),
      ]);
      // The text names each file, so a picture that cannot be read is no reason to answer nothing.
      const seen = await all(pictures.filter(([file]) => file).slice(0, 6), ([file, size]) => forAgent(file, size).then(image, () => null));
      return { content: [text(found.length === 1 ? found[0] : found), ...seen.filter(Boolean)] };
    },
    help: ({ kind }) => ({ content: [text(help(kind))] }),
    // On disk, because T3 stops this server two minutes after the agent's last answer.
    sheet_state({ view, state }) {
      const [, revision, name] = /^(M[0-9A-F]{5,})-([0-9a-f]{8})$/.exec(view) ?? [];
      if (!name) throw Error('Unknown sheet');
      const file = join(store(), revision, 'view-' + name + '.json');
      if (state) writeFileSync(file, JSON.stringify(state));
      return { content: [text('ok')], structuredContent: { state: existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : null } };
    },
  };
  function nextPage() {
    // The last one is repeated when nothing new is waiting.
    read = read.filter((s, i) => recent(s) || (!i && !unread.length));
    const sheets = new Map();
    let size = 0;
    for (const item of [...unread, ...read]) {
      if (size && size + item.size > LIMIT) continue;
      size += item.size;
      sheets.set(item.revision, item);
    }
    if (unread.length) read.unshift(unread.shift());
    const selected = [...sheets.values()];
    const { before, after } = app(selected.flatMap((s) => s.parts));
    return before + selected.map((s) => s.data).join(',') + after;
  }
  const methods = {
    initialize({ protocolVersion, clientInfo }) {
      client = clientInfo?.name ?? '';
      return {
        protocolVersion: protocolVersion ?? '2025-11-25',
        capabilities: { tools: {}, resources: {} },
        serverInfo: { name: 'pointable-ui', title: 'Pointable UI', version: '1.0.0' },
        instructions,
      };
    },
    ping: () => ({}),
    'tools/list': () => ({ tools }),
    async 'tools/call'({ name, arguments: args = {} }) {
      if (!Object.hasOwn(calls, name)) throw Object.assign(Error('Unknown tool: ' + name), { code: -32602 });
      try {
        return await calls[name](args);
      } catch (e) {
        return { isError: true, content: [text(e.message)] };
      }
    },
    'resources/list': () => ({ resources: [{ uri: APP, name: 'sheet', mimeType: MIME }] }),
    'resources/templates/list': () => ({ resourceTemplates: [] }),
    'resources/read'({ uri }) {
      if (uri !== APP) throw Object.assign(Error('Unknown resource: ' + uri), { code: -32002 });
      return { contents: [{ uri, mimeType: MIME, text: nextPage(), _meta: { ui: { permissions: { clipboardWrite: {} }, prefersBorder: false } } }] };
    },
  };
  const send = (message) => process.stdout.write(JSON.stringify({ jsonrpc: '2.0', ...message }) + '\n');
  createInterface({ input: process.stdin }).on('line', async (line) => {
    let m;
    try {
      m = JSON.parse(line);
    } catch {
      return send({ id: null, error: { code: -32700, message: 'Parse error' } });
    }
    if (m.id === undefined || !m.method) return;
    const method = Object.hasOwn(methods, m.method) && methods[m.method];
    if (!method) return send({ id: m.id, error: { code: -32601, message: 'Method not found' } });
    try {
      send({ id: m.id, result: await method(m.params ?? {}) });
    } catch (e) {
      send({ id: m.id, error: { code: e.code ?? -32603, message: e.message } });
    }
  });
}
