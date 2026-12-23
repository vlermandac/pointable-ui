// Embedded only for guided reviews. Source references stay in the local manifest.
export function renderGuide({ page, data, add, set, svg, select, amount: number, go, sheets, saved, getMark }) {
  let { step = 1, state = page.initial } = saved ?? {};
  const settings = () => ({ step, state });
  const { steps, controls, bounds } = page;
  const bar = add(data, 'div.guideNav');
  const prev = add(bar, 'button', '←');
  prev.setAttribute('aria-label', 'Previous step');
  const count = add(bar, 'span');
  const reset = add(bar, 'button', 'Reset');
  reset.hidden = !controls.length;
  const next = add(bar, 'button', 'Next →');
  const heading = add(data, 'button.guideStep');
  const title = add(heading, 'strong'),
    detail = add(heading, 'span');
  const figure = add(data, 'div');
  const stage = add(figure, 'div');
  const arrows = add(figure, 'div.guideLegend');
  const pointNames = new Map(page.points.map((p) => [p.key, p.label]));
  const values = add(figure, 'div.guideValues');
  values.setAttribute('aria-live', 'polite');
  const links = add(data, 'div.guideLinks');
  const source = add(links, 'button.guideSource');
  const list = add(data, 'details');
  list.hidden = !bounds;
  add(list, 'summary', 'Items');
  const legend = add(list, 'div.guideLegend');
  let frame,
    gesture,
    targets = [],
    draw = () => {};
  function mark(suffix = '') {
    const target = targets.find((t) => t.suffix === suffix);
    const lines = [
      'Step ' + step + ' · ' + steps[step - 1].label,
      target?.description,
      frame.values.map((v) => v.label + ' ' + number(v.value)).join(' · '),
    ];
    select({
      code: '.D' + step + 'S' + state + suffix,
      summary: lines.filter(Boolean).join('\n'),
      view: settings(),
      suffix,
    });
  }
  heading.onclick = () => mark();
  function move(to) {
    if (gesture || !steps[to - 1]) return;
    step = to;
    list.open = false;
    refresh(true);
    select(null);
    data.scrollTop = 0;
    bar.scrollIntoView({ block: 'nearest' });
  }
  prev.onclick = () => move(step - 1);
  next.onclick = () => move(step + 1);
  reset.onclick = () => {
    if (gesture) return;
    state = page.initial;
    refresh();
    if (getMark()) mark(getMark().suffix);
  };
  function refresh(changed = false) {
    frame = guideFrame(page, state, step);
    const item = steps[step - 1],
      anchor = item.notebook;
    if (changed) {
      prev.disabled = step === 1;
      next.disabled = step === steps.length;
      count.textContent = 'Step ' + step + ' of ' + steps.length;
      title.textContent = item.label;
      detail.textContent = item.detail;
      values.replaceChildren();
      for (const v of frame.values) add(add(values, 'span', v.label + ' '), 'strong');
      values.hidden = !frame.values.length;
      source.hidden = !anchor;
      if (anchor) {
        const cell = sheets[anchor.page - 1].cells.find((c) => c.n === anchor.cell);
        const [first, last] = anchor.lines ?? [1, cell.lines.length];
        const code = 'C' + anchor.cell;
        const loc = anchor.lines ? 'L' + first + (first === last ? '' : '-' + code + 'L' + last) : '';
        const label =
          'Cell ' + anchor.cell + (anchor.lines ? ' · L' + first + (first === last ? '' : '–' + last) : '');
        source.textContent = label + ' ↗';
        source.onclick = () =>
          go(anchor.page - 1, {
            code: '.' + code + loc,
            summary: label,
            spans: [{ n: anchor.cell, first, last }],
          });
        if (!bounds) {
          stage.replaceChildren();
          add(stage, 'pre.guideSnippet', cell.lines.slice(first - 1, last).join('\n'));
        }
      }
    }
    reset.disabled = state === page.initial;
    frame.values.forEach((v, i) => (values.children[i].lastChild.textContent = number(v.value)));
    heading.dataset.code = 'D' + step + 'S' + state;
    draw(changed);
    for (const t of targets) {
      t.node.dataset.code = t.button.dataset.code = heading.dataset.code + t.suffix;
      t.button.textContent = t.description;
      t.node.setAttribute('aria-label', t.description + (t.item.drag ? ' · Drag or use arrow keys' : ''));
    }
  }
  if (bounds) {
    const [left, bottom, right, top] = bounds;
    const scale = Math.min(312 / (right - left), 192 / (top - bottom));
    const px = (x) => 180 + (x - left - (right - left) / 2) * scale;
    const py = (y) => 118 - (y - bottom - (top - bottom) / 2) * scale;
    const plot = svg(stage, 'svg', {
      viewBox: '0 0 360 236',
      class: 'guidePlot',
      role: 'group',
      'aria-label': page.title,
    });
    const grid = svg(plot, 'g', { 'aria-hidden': 'true' });
    function ticks(lo, hi, axis) {
      const stepSize = 10 ** Math.floor(Math.log10((hi - lo) / 4));
      const gap = stepSize * [1, 2, 5, 10].find((m) => (hi - lo) / (stepSize * m) <= 8);
      const first = Math.ceil(lo / gap);
      for (let i = 0; i <= 8; i++) {
        const n = (first + i) * gap;
        if (!Number.isFinite(n) || n > hi) break;
        const pos = axis
          ? { x1: px(n), x2: px(n), y1: py(bottom), y2: py(top) }
          : { x1: px(left), x2: px(right), y1: py(n), y2: py(n) };
        svg(grid, 'line', { ...pos, stroke: 'currentColor', opacity: n === 0 ? 0.38 : 0.11 });
        const label = axis
          ? { x: px(n), y: py(bottom) + 16, 'text-anchor': 'middle' }
          : { x: px(left) - 9, y: py(n) + 4, 'text-anchor': 'end' };
        svg(grid, 'text', label, number(n));
      }
    }
    ticks(left, right, true);
    ticks(bottom, top, false);
    const layers = svg(plot, 'g', {});
    function updatePosition(t, x, y, delta) {
      const nextStops = frame.stops.slice();
      for (const axis of t.item.drag) {
        const i = controls.findIndex((c) => c.key === t.item[axis]);
        const stops = controls[i].values;
        const val = axis === 'x' ? x : y;
        if (delta) nextStops[i] = Math.max(0, Math.min(stops.length - 1, nextStops[i] + val));
        else
          nextStops[i] = stops.reduce(
            (best, v, k) => (Math.abs(v - val) < Math.abs(stops[best] - val) ? k : best),
            0,
          );
      }
      const code = nextStops.reduceRight((n, v, i) => n * controls[i].values.length + v, 0);
      if (code === state) return;
      state = code;
      refresh();
      // A drag selects when it ends, so nothing covers the figure meanwhile.
      if (delta) mark(t.suffix);
    }
    function attach(t) {
      const { node, item, suffix } = t;
      t.button = add(t.arrow ? arrows : legend, 'button');
      t.button.onclick = () => mark(suffix);
      node.onkeydown = (e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          mark(suffix);
          return;
        }
        if (!item.drag) return;
        const dx = Number(e.key === 'ArrowRight') - Number(e.key === 'ArrowLeft');
        const dy = Number(e.key === 'ArrowUp') - Number(e.key === 'ArrowDown');
        if (dx || dy) {
          e.preventDefault();
          updatePosition(t, dx, dy, true);
        }
      };
      node.onclick = (e) => {
        if (!item.drag || e.detail === 0) mark(suffix);
      };
      if (!item.drag) return;
      // Some touch browsers ignore touch-action on SVG groups. Only the handle owns a drag.
      node.addEventListener(
        'touchstart',
        (e) => {
          if (e.cancelable) e.preventDefault();
        },
        { passive: false },
      );
      node.onpointerdown = (e) => {
        if (gesture || !e.isPrimary || e.button !== 0) return;
        node.setPointerCapture(e.pointerId);
        gesture = { id: e.pointerId, start: state, previous: getMark() };
        select(null);
      };
      node.onpointermove = (e) => {
        if (e.pointerId !== gesture?.id) return;
        const p = new DOMPoint(e.clientX, e.clientY).matrixTransform(plot.getScreenCTM().inverse());
        updatePosition(t, left + (p.x - px(left)) / scale, bottom + (py(bottom) - p.y) / scale, false);
      };
      node.onpointerup = (e) => {
        if (e.pointerId !== gesture?.id) return;
        gesture = null;
        mark(suffix);
      };
      node.onpointercancel = node.onlostpointercapture = (e) => {
        if (e.pointerId !== gesture?.id) return;
        if (!node.isConnected) return;
        state = gesture.start;
        const old = gesture.previous;
        gesture = null;
        refresh();
        select(old);
      };
    }
    function create(item, suffix) {
      const point = suffix[0] === 'P';
      const node = svg(layers, 'g', {
        role: 'button',
        tabindex: 0,
        class: point ? 'guidePoint' + (item.drag ? ' movable' : '') : 'guideEdge ' + item.style,
      });
      const t = { item, node, suffix };
      if (point) {
        svg(node, 'circle', { r: 17, fill: 'transparent' });
        svg(node, 'circle', { r: item.drag ? 12 : 9, class: 'halo' });
        svg(node, 'circle', { r: item.drag ? 6 : 4, class: 'dot' });
        t.caption = svg(node, 'text', { 'text-anchor': 'middle' }, item.label);
      } else {
        t.hit = svg(node, 'line', { stroke: 'transparent', 'stroke-width': 16 });
        t.line = svg(node, 'line', { stroke: 'currentColor', 'stroke-width': 2.6 });
        if (item.style === 'arrow')
          t.arrow = svg(node, 'path', { d: 'M0 0L-10 -5L-10 5Z', fill: 'currentColor' });
      }
      attach(t);
      targets.push(t);
    }
    draw = (changed) => {
      if (changed) {
        layers.replaceChildren();
        legend.replaceChildren();
        arrows.replaceChildren();
        targets = [];
        page.edges.forEach((edge, i) => {
          if (edge.since <= step) create(edge, 'E' + (i + 1));
        });
        // Keep handles reachable when a computed point coincides with its input.
        for (const movable of [false, true])
          page.points.forEach((point, i) => {
            if (point.since <= step && !!point.drag === movable) create(point, 'P' + (i + 1));
          });
      }
      const coords = new Map(frame.points.map((p) => [p.key, p]));
      const labels = [];
      for (const t of targets) {
        const { item, node } = t;
        if (t.line) {
          const a = coords.get(item.from),
            b = coords.get(item.to);
          const x = px(a.x),
            y = py(a.y),
            u = px(b.x),
            v = py(b.y);
          for (const l of [t.line, t.hit]) set(l, { x1: x, y1: y, x2: u, y2: v });
          if (t.arrow) {
            const turn = (Math.atan2(v - y, u - x) * 180) / Math.PI;
            set(t.arrow, { transform: `translate(${u} ${v}) rotate(${turn}) translate(-6 0)` });
            t.arrow.style.display = Math.hypot(u - x, v - y) < 17 ? 'none' : '';
          }
          t.description = t.arrow
            ? pointNames.get(item.from) + ' → ' + pointNames.get(item.to) + ' · ' + item.label
            : item.label;
        } else {
          const p = coords.get(item.key),
            x = px(p.x),
            y = py(p.y);
          node.setAttribute('transform', 'translate(' + x + ' ' + y + ')');
          // Leave the plot border and bottom tick labels clear, even at coincident points.
          const side = x > 300 ? -18 : 18;
          const offsets = [
            [side, -13],
            [side, 20],
            [-side, -13],
            [-side, 20],
            [0, -20],
          ];
          const [dx, dy] =
            offsets.find(
              ([dx, dy]) =>
                x + dx >= 10 &&
                x + dx <= 350 &&
                y + dy >= 15 &&
                y + dy <= 222 &&
                !labels.some(([u, v]) => Math.abs(x + dx - u) < 22 && Math.abs(y + dy - v) < 16),
            ) ?? offsets[0];
          labels.push([x + dx, y + dy]);
          set(t.caption, { x: dx, y: dy });
          t.description = item.label + ' (' + number(p.x) + '; ' + number(p.y) + ')';
        }
      }
    };
  }
  refresh(true);
  return {
    under: figure,
    state: settings,
    get hint() {
      const handles = page.points.filter((p) => p.drag && p.since <= step).map((p) => p.label);
      const first = handles.length ? 'Drag ' + handles.join(' or ') + '.' : bounds ? 'Tap a point or line.' : 'Open the cell to mark a line.';
      return first + ' Tap the title to mark this step.';
    },
  };
}
