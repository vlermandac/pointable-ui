import { check, text } from './tools.mjs';

const list = (v) => Array.isArray(v) && v.length > 0;
export function prepareControls(controls) {
  const names = new Set();
  let initial = 0,
    combinations = 1;
  controls = controls.map(({ key, label, values, start = values?.[0], unit = '' }) => {
    check(
      text(key) && text(label) && !names.has(key) && typeof unit === 'string',
      'invalid or duplicate control',
    );
    check(
      list(values) &&
        values.length > 1 &&
        values.every((v, i) => Number.isFinite(v) && (!i || v > values[i - 1])) &&
        values.includes(start),
      'expected increasing values including start',
    );
    names.add(key);
    initial += values.indexOf(start) * combinations;
    combinations *= values.length;
    check(Number.isSafeInteger(combinations), 'too many control combinations');
    return { key, label, values, unit };
  });
  return { controls, initial, names, combinations };
}

export function createEvaluator(controls, state) {
  if (!Number.isSafeInteger(state) || state < 0) throw Error('Invalid control state');
  let index = state;
  const stops = controls.map(({ values }) => {
    const stop = index % values.length;
    index = Math.floor(index / values.length);
    return stop;
  });
  if (index) throw Error('Unknown slider position');
  const settings = Object.fromEntries(controls.map((c, i) => [c.key, c.values[stops[i]]]));
  const ops = {
    add: (a, b) => a + b,
    sub: (a, b) => a - b,
    mul: (a, b) => a * b,
    div: (a, b) => a / b,
    min: (a, b) => Math.min(a, b),
    max: (a, b) => Math.max(a, b),
    pow: (a, b) => a ** b,
    gt: (a, b) => Number(a > b),
    gte: (a, b) => Number(a >= b),
    log2: (a) => Math.log2(a),
    abs: (a) => Math.abs(a),
  };
  function calculate(expr, inputs, depth = 0) {
    if (depth > 24) throw Error('Expression too deep');
    if (Number.isFinite(expr)) return expr;
    if (typeof expr === 'string') {
      if (Object.hasOwn(settings, expr)) return settings[expr];
      if (Object.hasOwn(inputs, expr)) return inputs[expr];
    }
    if (
      !Array.isArray(expr) ||
      typeof expr[0] !== 'string' ||
      !Object.hasOwn(ops, expr[0]) ||
      expr.length !== ops[expr[0]].length + 1
    )
      throw Error('Invalid expression, operation or input');
    const args = expr.slice(1).map((x) => calculate(x, inputs, depth + 1));
    if (args.includes(null)) return null;
    const value = ops[expr[0]](...args);
    return Number.isFinite(value) ? value : null;
  }
  return { settings, stops, calculate };
}

// The viewer and inspect use exactly the same arithmetic and stable record numbers.
// Expressions are data. No notebook cell, callback or user-supplied JS runs here.
export function simulate(page, state, group, metric) {
  const { controls, records, metrics, groups } = page;
  const active = metrics[metric];
  if (!active || !Number.isSafeInteger(state) || state < 0 || group < 0 || group > groups.length)
    throw Error('Invalid simulation state');
  const { settings, stops, calculate } = createEvaluator(controls, state);
  const rows = [];
  for (const [i, record] of records.entries()) {
    if (group && record.group !== groups[group - 1]) continue;
    rows.push({ n: i + 1, value: calculate(active.expression, record.inputs), label: record.label });
  }
  const values = rows.map((r) => r.value);
  let aggregate = null;
  if (values.length && !values.includes(null)) {
    const sum = values.reduce((a, b) => a + b, 0);
    const result = active.aggregate === 'sum' ? sum : sum / values.length;
    if (Number.isFinite(result)) aggregate = result;
  }
  return { settings, stops, rows, aggregate };
}

export function prepareExplorer({ controls, records, metrics, notebook }) {
  check(list(controls) && list(records) && list(metrics), 'expected controls, records and metrics');
  const prepared = prepareControls(controls);
  controls = prepared.controls;
  const { initial, names } = prepared;
  const refs = new Set(),
    groups = new Set();
  records = records.map(({ label, ref, inputs, group }) => {
    check(text(label) && text(ref) && !refs.has(ref), 'invalid or duplicate record');
    refs.add(ref);
    check(
      inputs &&
        typeof inputs === 'object' &&
        !Array.isArray(inputs) &&
        Object.entries(inputs).every(([key, v]) => text(key) && !names.has(key) && Number.isFinite(v)),
      'invalid numeric inputs',
    );
    if (group !== undefined) {
      check(text(group), 'invalid group');
      groups.add(group);
    }
    return { label, ref, inputs, group };
  });
  const declared = metrics;
  metrics = metrics.map(({ label, expression, aggregate = 'mean', unit = '' }) => {
    check(text(label) && typeof unit === 'string' && ['sum', 'mean'].includes(aggregate), 'invalid metric');
    return { label, expression, unit, aggregate };
  });
  const result = { controls, metrics, records, groups: [...groups], initial };
  if (notebook !== undefined) {
    check(
      Number.isSafeInteger(notebook?.page) && Number.isSafeInteger(notebook.cell),
      'invalid notebook anchor',
    );
    result.notebook = { page: notebook.page, cell: notebook.cell };
  }
  // An optional build-time check against an independently known aggregate.
  declared.forEach(({ expected }, i) => {
    const { aggregate } = simulate(result, initial, 0, i);
    if (expected !== undefined)
      check(
        Number.isFinite(expected) && expected === aggregate,
        'initial aggregate for ' + metrics[i].label + ' does not match expected value',
      );
  });
  return result;
}

export function inspectSimulation(page, code, pages) {
  const match = /^S(0|[1-9]\d*)G(0|[1-9]\d*)R(0|[1-9]\d*)M([1-9]\d*)$/.exec(code);
  if (!match) throw Error('Invalid simulation mark');
  const [state, group, n, metric] = match.slice(1).map(Number);
  const { settings, rows, aggregate } = simulate(page, state, group, metric - 1);
  const row = rows.find((r) => r.n === n);
  const value = n ? row?.value : aggregate;
  if (!Number.isFinite(value)) throw Error('Unknown or undefined result');
  const initial = simulate(page, page.initial, group, metric - 1);
  const baseline = n ? initial.rows.find((r) => r.n === n).value : initial.aggregate;
  const context = {
    settings,
    baseline: { settings: initial.settings, value: baseline },
    group: page.groups[group - 1] ?? null,
    metric: page.metrics[metric - 1],
    value,
  };
  if (n) context.record = page.records[n - 1];
  else context.refs = rows.map((r) => page.records[r.n - 1].ref);
  if (page.notebook) {
    const anchor = pages[page.notebook.page - 1];
    const c = anchor.cells.find((c) => c.n === page.notebook.cell);
    context.notebook = { source: anchor.path, sha256: anchor.sha256, cell: c.n, id: c.id };
  }
  return context;
}
