import { prepareControls, createEvaluator } from './explorer.mjs';
import { check, text } from './tools.mjs';

// The same evaluator produces the visible geometry and the coordinates returned to the agent.
export function guideFrame(page, state, step) {
  const stage = page.steps[step - 1];
  if (!stage) throw Error('Unknown step');
  const { settings, stops, calculate } = createEvaluator(page.controls, state);
  const inputs = Object.create(null);
  const read = (expr) => {
    const v = calculate(expr, inputs);
    if (!Number.isFinite(v)) throw Error('Undefined diagram value');
    return v;
  };
  for (const { key, expression } of page.derived) inputs[key] = read(expression);
  const values = stage.values.map(({ label, expression }) => ({ label, value: read(expression) }));
  const points = page.points
    .filter((p) => p.since <= step)
    .map(({ key, x, y }) => ({ key, x: read(x), y: read(y) }));
  return { settings, stops, points, values };
}

export function prepareGuide(spec) {
  const { steps, diagram } = spec;
  check(Array.isArray(steps) && steps.length, 'expected steps');
  const { controls: raw = [], derived = [], points = [], edges = [], bounds } = diagram ?? {};
  check([raw, derived, points, edges].every(Array.isArray), 'expected arrays');
  const { controls, names, initial, combinations } = prepareControls(raw);
  const result = { controls, initial };
  const keys = new Set();
  const element = (item) => {
    const { key, label, ref, since = 1 } = item;
    check(
      text(key) && !keys.has(key) && text(label) && text(ref),
      'expected unique key, label and source ref',
    );
    check(Number.isInteger(since) && since > 0 && since <= steps.length, 'unknown first step');
    keys.add(key);
    return { key, label, ref, since };
  };
  result.steps = steps.map(({ label, detail, ref, values = [], notebook }) => {
    check(text(label) && text(detail) && text(ref) && Array.isArray(values), 'invalid step');
    const step = {
      label,
      detail,
      ref,
      values: values.map(({ label, expression }) => {
        check(text(label), 'missing value label');
        return { label, expression };
      }),
    };
    if (notebook !== undefined) {
      const { page, cell, lines } = notebook;
      check(
        [page, cell].every((v) => Number.isSafeInteger(v) && v > 0),
        'invalid notebook anchor',
      );
      if (lines !== undefined)
        check(
          Array.isArray(lines) &&
            lines.length === 2 &&
            lines.every((v) => Number.isSafeInteger(v) && v > 0) &&
            lines[0] <= lines[1],
          'invalid lines',
        );
      step.notebook = { page, cell, lines };
    }
    check(diagram || step.notebook, 'a step needs a diagram or a notebook anchor');
    return step;
  });
  if (diagram) {
    check(
      points.length && Array.isArray(bounds) && bounds.length === 4 && bounds.every(Number.isFinite),
      'missing points or bounds',
    );
    const [x, y, u, v] = bounds;
    check(u > x && v > y && Number.isFinite(u - x + v - y), 'invalid bounds');
    result.bounds = bounds;
  }
  result.derived = derived.map(({ key, expression }) => {
    check(text(key) && !names.has(key), 'duplicate variable');
    names.add(key);
    return { key, expression };
  });
  const movable = new Set();
  result.points = points.map((p) => {
    const node = element(p);
    const { x, y, drag = '' } = p;
    check(['', 'x', 'y', 'xy'].includes(drag), 'invalid drag axes');
    for (const axis of drag) {
      check(
        controls.some((c) => c.key === p[axis]),
        'drag axis must name a control',
      );
      movable.add(p[axis]);
    }
    check(drag !== 'xy' || x !== y, 'two axes need distinct controls');
    return { ...node, x, y, drag };
  });
  check(
    controls.every((c) => movable.has(c.key)),
    'unreachable control',
  );
  if (diagram)
    check(
      result.points.some((p) => p.since === 1),
      'empty first step',
    );
  result.edges = edges.map((p) => {
    const edge = element(p);
    const { from, to, style = 'line' } = p;
    check(
      from !== to && [from, to].every((k) => result.points.some((n) => n.key === k && n.since <= edge.since)),
      'missing endpoint',
    );
    check(['line', 'arrow', 'dashed'].includes(style), 'invalid edge style');
    return { ...edge, from, to, style };
  });
  // Every reachable drag position must resolve to a finite, visible figure.
  check(combinations * steps.length <= 16384, 'too many positions, use fewer stops');
  for (let state = 0; state < combinations; state++) {
    for (let step = 1; step <= steps.length; step++) {
      const frame = guideFrame(result, state, step);
      for (const { x, y } of frame.points)
        check(x >= bounds[0] && x <= bounds[2] && y >= bounds[1] && y <= bounds[3], 'point outside bounds');
    }
  }
  return result;
}

export function inspectGuide(page, code, pages) {
  const match = /^D([1-9]\d*)S(0|[1-9]\d*)(?:([PE])([1-9]\d*))?$/.exec(code);
  if (!match) throw Error('Invalid guide mark');
  const [, d, s, kind, index] = match;
  const step = Number(d),
    state = Number(s);
  const frame = guideFrame(page, state, step);
  const { label, detail, ref, notebook } = page.steps[step - 1];
  const out = {
    step,
    label,
    detail,
    ref,
    settings: frame.settings,
    values: frame.values,
    points: frame.points,
  };
  if (kind) {
    const item = (kind === 'P' ? page.points : page.edges)[Number(index) - 1];
    if (!item || item.since > step) throw Error('Unknown or hidden diagram element');
    out.target = { kind: kind === 'P' ? 'point' : 'edge', key: item.key, label: item.label, ref: item.ref };
    if (kind === 'E') Object.assign(out.target, { from: item.from, to: item.to });
  }
  if (notebook) {
    const source = pages[notebook.page - 1],
      cell = source.cells.find((c) => c.n === notebook.cell);
    const [first, last] = notebook.lines ?? [1, cell.lines.length];
    out.notebook = {
      ...notebook,
      source: source.path,
      sha256: source.sha256,
      id: cell.id,
      text: cell.lines.slice(first - 1, last).join('\n'),
    };
  }
  return out;
}
