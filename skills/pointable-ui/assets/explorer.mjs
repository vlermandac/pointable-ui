// Bundled only in sheets containing an explorer. The resolver shares simulate().
export function renderExplorer({ page, data, add, select, amount, getMark, go, saved }) {
  let { state = page.initial, group = 0, metric = 0, table = false } = saved || {};
  const controls = add(data, 'div');
  controls.className = page.controls.length <= 2 ? 'expControls compact' : 'expControls';
  const labels = [];
  function format(n, unit) {
    return n === null ? 'Undefined' : amount(n, unit);
  }
  const sliders = page.controls.map((control, i) => {
    const wrap = add(controls, 'div'),
      label = add(wrap, 'label', control.label);
    const value = add(label, 'output');
    const input = add(wrap, 'input');
    input.type = 'range';
    input.id = 'control' + i;
    label.htmlFor = input.id;
    input.min = 0;
    input.max = control.values.length - 1;
    input.step = 1;
    labels.push(value);
    input.oninput = () => {
      state = sliders.reduceRight(
        (n, slider, k) => n * page.controls[k].values.length + slider.valueAsNumber,
        0,
      );
      redraw('slider');
    };
    return input;
  });
  const filters = add(controls, 'div.expFilters');
  function menu(reason, title, options, initial, change) {
    const field = add(filters, 'select');
    field.setAttribute('aria-label', title);
    options.forEach((label, i) => (add(field, 'option', label).value = i));
    field.value = initial;
    field.onchange = () => {
      change(Number(field.value));
      redraw(reason);
    };
  }
  if (page.groups.length) menu('group', 'Group', ['All', ...page.groups], group, (i) => (group = i));
  if (page.metrics.length > 1)
    menu(
      'metric',
      'Metric',
      page.metrics.map((m) => m.label),
      metric,
      (i) => (metric = i),
    );
  const toggle = add(filters, 'button');
  function layout() {
    toggle.textContent = table ? 'Show bars' : 'Show table';
    for (const row of results.querySelectorAll('.expRow')) row.classList.toggle('expBar', !table);
  }
  toggle.onclick = () => {
    table = !table;
    layout();
  };
  const results = add(data, 'div.expResults');
  if (page.notebook) {
    const { page: source, cell } = page.notebook;
    const b = add(data, 'button.expSource', 'View cell ' + cell + ' in notebook →');
    b.onclick = () =>
      go(source - 1, {
        code: '.C' + cell,
        summary: 'Cell ' + cell,
        spans: [{ n: cell, first: 1, last: Infinity }],
      });
  }
  const settings = () => ({ state, group, metric, table });
  const reset = add(controls, 'button.expReset', 'Reset');
  reset.setAttribute('aria-label', 'Reset settings');
  reset.onclick = () => {
    state = page.initial;
    redraw('slider');
  };
  const total = add(results, 'button.expTotal');
  total.setAttribute('aria-live', 'polite');
  const heading = add(total, 'span');
  const title = add(heading, 'span');
  const comparison = add(heading, 'small');
  const sum = add(total, 'strong');
  const slots = add(results, 'div.expRows');
  let views = [],
    baseline;
  function difference(value, start, unit) {
    const delta = value - start;
    if (value === null || start === null || !Number.isFinite(delta)) return '';
    return 'Start ' + format(start, unit) + ' · ' + (delta > 0 ? '+' : '') + format(delta, unit);
  }
  function redraw(reason) {
    reset.disabled = state === page.initial;
    const marked = getMark();
    const prior = marked?.view ? marked.row : undefined;
    const metricInfo = page.metrics[metric];
    if (reason !== 'slider') baseline = simulate(page, page.initial, group, metric);
    const { settings: inputs, rows, stops, aggregate } =
      state === page.initial ? baseline : simulate(page, state, group, metric);
    const context = page.controls.map((c, i) => {
      const text = format(inputs[c.key], c.unit);
      labels[i].textContent = text;
      sliders[i].value = stops[i];
      sliders[i].setAttribute('aria-valuetext', text);
      return c.label + ' ' + text;
    });
    if (group) context.push(page.groups[group - 1]);
    const { unit } = metricInfo;
    let tracked;
    function bind(button, n, label, value, initial) {
      button.dataset.code = 'S' + state + 'G' + group + 'R' + n + 'M' + (metric + 1);
      if (button.disabled !== (value === null)) button.disabled = value === null;
      const mark = () => ({
        code: '.' + button.dataset.code,
        summary: [
          label + ' · ' + format(value, unit),
          metricInfo.label + ' · ' + context.join(' · '),
          state === page.initial ? '' : difference(value, initial, unit),
        ]
          .filter(Boolean)
          .join('\n'),
        view: settings(),
        row: n,
      });
      button.onclick = () => select(mark());
      if (prior === n && !button.disabled) tracked = mark();
    }
    const op = metricInfo.aggregate === 'sum' ? 'Sum' : 'Mean';
    title.textContent = metricInfo.label + ' · ' + op.toLowerCase() + ' (' + rows.length + ')';
    comparison.textContent =
      state === page.initial ? 'Baseline' : difference(aggregate, baseline.aggregate, unit);
    if (!comparison.textContent) comparison.textContent = 'No comparison';
    sum.textContent = format(aggregate, unit);
    bind(total, 0, op, aggregate, baseline.aggregate);
    // Only a group change affects row membership. Preserve buttons on slider input.
    if (reason === 'group' || !views.length) {
      slots.replaceChildren();
      views = rows.map((r) => {
        const b = add(slots, 'button.expRow');
        add(b, 'span', r.label);
        const track = add(b, 'span.bar');
        return { b, fill: add(track, 'i'), strong: add(b, 'strong') };
      });
      layout();
    }
    const lo = rows.reduce((v, r, i) => Math.min(v, r.value ?? 0, baseline.rows[i].value ?? 0), 0);
    const hi = rows.reduce((v, r, i) => Math.max(v, r.value ?? 0, baseline.rows[i].value ?? 0), 0);
    const extent = hi - lo || 1;
    rows.forEach((r, i) => {
      const { b, fill, strong } = views[i];
      const initial = baseline.rows[i].value;
      const reference = state !== page.initial && initial !== null;
      fill.parentElement.classList.toggle('reference', reference);
      if (reference) fill.parentElement.style.setProperty('--initial', ((initial - lo) / extent) * 100 + '%');
      fill.style.width = (Math.abs(r.value) / extent) * 100 + '%';
      fill.style.marginLeft = ((Math.min(0, r.value) - lo) / extent) * 100 + '%';
      fill.classList.toggle('negative', r.value < 0);
      const text = format(r.value, unit);
      if (strong.textContent !== text) strong.textContent = text;
      bind(b, r.n, r.label, r.value, baseline.rows[i].value);
    });
    if (reason && prior !== undefined) select(tracked ?? null);
  }
  redraw();
  return { state: settings };
}
