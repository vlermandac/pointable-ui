import { readFileSync } from 'node:fs';
import { extname } from 'node:path';
import { codec } from './marks.mjs';
import { hash } from './tools.mjs';

const { cell, col } = codec();
const CELLS = 6000; // Enough for a table someone reads. A longer one names the rows it left out.

// RFC 4180, with the separator taken from the header line.
function parse(text, separator) {
  const rows = [[]];
  let field = '',
    quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c !== '"') field += c;
      else if (text[i + 1] === '"') field += text[++i];
      else quoted = false;
    } else if (c === '"' && !field) quoted = true;
    else if (c === separator || c === '\n') {
      rows.at(-1).push(field);
      field = '';
      if (c === '\n') rows.push([]);
    } else if (c !== '\r') field += c;
  }
  rows.at(-1).push(field);
  while (rows.length && blank(rows.at(-1))) rows.pop();
  return rows;
}
const blank = (row) => row.length === 1 && !row[0];
const numeric = /^[+-]?(\d+\.?\d*|\.\d+)(e[+-]?\d+)?$/i;
// Codes such as 007 and 3E8, and IDs with more digits than a number can hold, stay text.
// Converting them would show a value the file does not hold.
const code = /^[+-]?0\d|^\d+e\d+$/i;
const whole = /^[+-]?\d+$/;
const altered = (v) => code.test(v) || (whole.test(v) && !Number.isSafeInteger(Number(v)));
function typed(rows, width) {
  for (let j = 0; j < width; j++) {
    const values = rows.map((r) => r[j]).filter((v) => v !== null);
    if (values.length && values.every((v) => numeric.test(v) && !altered(v)))
      for (const r of rows) if (r[j] !== null) r[j] = Number(r[j]);
  }
}
export function parseJson(text) {
  // An unsafe integer needs at least 16 digits at the start of a JSON value.
  // A match inside a string just means the reviver takes a closer look.
  if (!/(?:^|[\s\[,:])-?\d{16}/.test(text)) return JSON.parse(text);
  return JSON.parse(text, (_, v, { source } = {}) => (typeof v === 'number' && whole.test(source) && altered(source) ? source : v));
}

export function readTable(file, range) {
  return parseTable(file, range, readFileSync(file, 'utf8'));
}

export function readTableSource(file, range, { preview } = {}) {
  const bytes = readFileSync(file);
  const table = parseTable(file, range, bytes.toString('utf8'), preview);
  return { table, source: { file, sha256: hash(bytes) } };
}

const jsonValue = (v) => (v === undefined || v === null ? null : typeof v === 'object' ? JSON.stringify(v) : v);
const expand = (records, keys) => records.map((r) => keys.map((k) => jsonValue(r[k])));

// Coordinates are those of the file, so B7 is the cell a spreadsheet would show as B7.
function parseTable(file, range, raw, preview = false) {
  const text = raw.replace(/^\uFEFF/, '');
  const type = extname(file).toLowerCase();
  let header, body, first;
  let deferExpansion = false;
  if (type === '.json') {
    const data = parseJson(text);
    const list = Array.isArray(data?.[0]);
    if (!Array.isArray(data) || !data.length || !data.every((r) => r && typeof r === 'object' && Array.isArray(r) === list))
      throw Error('expected a JSON array of objects or rows');
    if (list) {
      header = data[0].map(String);
      body = data.slice(1).map((r) => r.map(jsonValue));
    } else {
      const keys = new Set();
      deferExpansion = preview;
      for (const row of data)
        for (const key of Object.keys(row)) {
          keys.add(key);
          // Even a hidden nested value can fail to stringify before the range is checked.
          if (deferExpansion && typeof row[key] === 'object' && row[key] !== null) deferExpansion = false;
        }
      header = [...keys];
      body = deferExpansion ? data : expand(data, header);
    }
    first = list ? 2 : 1;
  } else {
    const line = text.slice(0, text.indexOf('\n') >>> 0).replace(/"[^"]*"/g, '');
    const separator =
      type === '.tsv' ? '\t' : [',', ';', '\t', '|'].reduce((a, b) => (line.split(b).length > line.split(a).length ? b : a));
    [header = [], ...body] = parse(text, separator);
    body = body.map((r) => (blank(r) ? header.map(() => null) : r.map((v) => (v === '' ? null : v))));
    typed(body, header.length);
    first = 2;
  }
  if (!body.length) throw Error('the file has no data rows');
  const uneven = deferExpansion ? -1 : body.findIndex((r) => r.length !== header.length);
  if (uneven >= 0)
    throw Error('row ' + (uneven + first) + ' has ' + body[uneven].length + ' fields, the header has ' + header.length);
  let [top, left, bottom, right] = [first, 1, first + body.length - 1, header.length];
  if (range !== undefined) {
    const corners = String(range).toUpperCase().split(/[:-]/);
    if (corners.length !== 2) throw Error('range takes two corners, for example "A2:D40"');
    const [[a, b], [c, d]] = corners.map(cell);
    // Including the header in the range is how a spreadsheet user would write it.
    top = Math.max(a, first);
    if (b < 1 || c < top || d < b || c > bottom || d > right)
      throw Error('range ' + range + ' is outside A' + first + ':' + col(right) + bottom);
    [left, bottom, right] = [b, c, d];
  }
  const keys = header.slice(left - 1, right);
  const rows = body.slice(top - first, bottom - first + 1);
  const table = {
    columns: keys.map((name, i) => name || col(left + i)),
    rows: deferExpansion ? rows : rows.map((r) => r.slice(left - 1, right)),
    start: col(left) + top,
    total: body.length,
  };
  const result = preview ? shorten(table) : table;
  if (deferExpansion) result.rows = expand(result.rows, keys);
  return result;
}

export function shorten(table) {
  const limit = Math.max(20, Math.floor(CELLS / table.columns.length));
  if (table.rows.length <= limit) return table;
  const [first] = cell(table.start);
  const shown = 'Rows ' + first + '–' + (first + limit - 1) + ' of ' + (first + table.rows.length - 1) + '.';
  return { ...table, rows: table.rows.slice(0, limit), cut: shown };
}

const scalar = (v) => v === null || ['string', 'number', 'boolean'].includes(typeof v);
export function checkTable({ columns, rows, start = 'A1', keys }) {
  if (!Array.isArray(columns) || !columns.length || !columns.every((c) => typeof c === 'string' && c.trim()))
    throw Error('columns must list the header labels');
  if (!Array.isArray(rows) || !rows.length) throw Error('rows must hold at least one row');
  cell(start);
  rows.forEach((row, i) => {
    if (!Array.isArray(row) || row.length !== columns.length)
      throw Error('row ' + (i + 1) + ' needs ' + columns.length + ' values, one per column');
    row.forEach((v, j) => {
      if (scalar(v)) return;
      if (typeof v?.text !== 'string' || !v.text.trim())
        throw Error('row ' + (i + 1) + ', “' + columns[j] + '” takes a plain value or {"text", "tone"}');
    });
  });
  if (keys && (keys.length !== rows.length || new Set(keys).size !== rows.length))
    throw Error('keys must hold one distinct key per row');
}

// ---- Charts ----
// Series point into the table, so a bar and its table cell share one ID. The viewer and
// inspect both read the chart through this function.
export function chartSeries(page, measure = 0) {
  const { columns, rows, start, x, split, sorted } = page;
  const { y } = page.measures[measure];
  const { cell, col } = codec();
  const [top, left] = cell(start);
  const text = (v) => String(v && typeof v === 'object' ? v.text : (v ?? '—'));
  const xs = [...new Map(rows.map((r) => [text(r[x]), r[x]])).values()];
  if (sorted) xs.sort((a, b) => (typeof a === 'number' ? a - b : String(a) < String(b) ? -1 : 1));
  const at = new Map(xs.map((v, i) => [text(v), i]));
  const series = [];
  const groups = split == null ? null : new Map();
  // A group's first row sets its order even if its numeric values come later.
  if (groups)
    rows.forEach((r, i) => {
      const group = text(r[split]);
      if (!groups.has(group)) groups.set(group, []);
      groups.get(group).push(i);
    });
  for (const column of y)
    for (const [group, indices] of groups ?? [[null, null]]) {
      const points = [];
      const add = (r, i) => {
        if (typeof r[column] !== 'number') return;
        points.push({ x: at.get(text(r[x])), value: r[column], code: col(left + column) + (top + i), row: i });
      };
      if (indices) indices.forEach((i) => add(rows[i], i));
      else rows.forEach(add);
      if (!points.length) continue;
      const name = group === null ? columns[column] : y.length > 1 ? group + ' · ' + columns[column] : group;
      points.sort((a, b) => a.x - b.x);
      series.push({ label: name, points });
    }
  return { xs, series };
}

export function prepareChart(p, table) {
  const { columns, rows, start } = table;
  const find = (name, field) => {
    const i = columns.indexOf(name);
    if (i < 0) throw Error(field + ' names “' + name + '”. Columns: ' + columns.join(', '));
    return i;
  };
  const many = (v) => (Array.isArray(v) ? v : [v]);
  const x = p.x === undefined ? 0 : find(p.x, 'x');
  const split = p.series === undefined ? undefined : find(p.series, 'series');
  const numbers = columns.flatMap((_, j) => (j !== x && j !== split && rows.some((r) => typeof r[j] === 'number') ? [j] : []));
  const measures = (p.measures ?? [{ label: p.title, y: p.y, unit: p.unit }]).map(({ label, y, unit = p.unit }) => {
    const chosen = y === undefined ? numbers : many(y).map((name) => find(name, 'y'));
    if (!chosen.length) throw Error('y needs at least one numeric column');
    for (const j of chosen)
      if (!rows.some((r) => typeof r[j] === 'number')) throw Error('“' + columns[j] + '” holds no numbers');
    return { label: label ?? columns[chosen[0]], y: chosen, unit };
  });
  if (measures.length > 6) throw Error('use at most 6 measures');
  const ordered = rows.every((r) => typeof r[x] === 'number') || rows.every((r) => /^\d{4}-\d\d(-\d\d|$)/.test(r[x]));
  const type = p.type ?? (ordered && rows.length > 12 ? 'line' : 'bar');
  if (!['bar', 'stacked', 'line', 'point'].includes(type)) throw Error('type is bar, stacked, line or point');
  const chart = { columns, rows, start, x, split, sorted: ordered, type, measures };
  for (const i of measures.keys()) {
    const { xs, series } = chartSeries(chart, i);
    // Neighboring colors stay distinct up to eight. Scattered points mix freely, so only three do.
    const most = type === 'point' ? 3 : 8;
    if (series.length > most) throw Error(series.length + ' series are too many to tell apart. Show ' + most + ' or fewer.');
    if (type !== 'point')
      for (const s of series)
        if (new Set(s.points.map((q) => q.x)).size < s.points.length)
          throw Error('“' + s.label + '” has several values for one ' + columns[x] + '. Aggregate them or set series.');
    if ((type === 'bar' || type === 'stacked') && xs.length > 60)
      throw Error(xs.length + ' groups of bars do not fit. Use type line or fewer rows.');
    if (type === 'stacked' && series.some((s) => s.points.some((q) => q.value < 0)))
      throw Error('stacked bars need values of zero or more');
  }
  return chart;
}

// M1X3-X9 is a stretch of the x axis and M1S2 a whole series. Anything else is a table cell.
export function inspectChart(page, code) {
  const [, m, from, to, one] = /^M([1-9]\d*)(?:X([1-9]\d*)-X([1-9]\d*)|S([1-9]\d*))$/.exec(code) ?? [];
  if (!m) {
    if (code.includes('-')) return {};
    const column = cell(code)[1] - cell(page.start)[1];
    const measure = page.measures.find(({ y }) => y.includes(column));
    return measure ? { measure: measure.label, unit: measure.unit } : {};
  }
  const measure = page.measures[m - 1];
  if (!measure) throw Error('Unknown measure');
  const { xs, series } = chartSeries(page, m - 1);
  const [a, b] = one ? [0, xs.length - 1] : [from - 1, to - 1];
  const chosen = one ? series.slice(one - 1, one) : series;
  if (!chosen.length || b < a || b >= xs.length) throw Error('Unknown part of the chart');
  return {
    measure: measure.label,
    unit: measure.unit,
    x: page.columns[page.x],
    from: xs[a],
    to: xs[b],
    series: chosen.map(({ label, points }) => ({
      label,
      values: points.filter((p) => p.x >= a && p.x <= b).map((p) => [xs[p.x], p.value]),
    })),
  };
}
