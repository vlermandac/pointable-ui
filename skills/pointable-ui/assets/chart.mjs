// Bars, stacked bars, lines and points over one table. Each value keeps the ID of its table cell.
export function renderChart({ page, data, add, set, svg, select, getMark, amount, table, saved, place }) {
  let { measure = 0, rows = false } = saved ?? {};
  const state = () => ({ measure, rows });
  const { type, measures } = page;
  const bars = type === 'bar' || type === 'stacked';
  const name = (v) => String(v && typeof v === 'object' ? v.text : (v ?? '—'));
  const top = add(data, 'div.chartTop');
  const tabs = add(top, 'div.tabs');
  tabs.hidden = measures.length < 2;
  const buttons = measures.map((m, i) => {
    const b = add(tabs, 'button', m.label);
    b.onclick = () => {
      measure = i;
      select(null);
      render();
    };
    return b;
  });
  const legend = add(top, 'div.legend');
  const toggle = add(top, 'button.plain');
  toggle.onclick = () => {
    rows = !rows;
    render();
    select(getMark());
  };
  const body = add(data, 'div.chartBody');
  let xs, series, unit, geometry, tableExtra;

  // One series needs no color key. Several use a fixed order that stays apart for color-blind readers.
  const color = (i) => (series.length > 1 ? 'var(--series-' + (i + 1) + ')' : 'var(--primary)');
  const pointMark = (s, p) => ({
    code: '.' + p.code,
    summary: (series.length > 1 ? s.label + '\n' : '') + name(xs[p.x]) + ' · ' + amount(p.value, unit),
    x: p.x,
    view: state(),
  });
  function render() {
    unit = measures[measure].unit;
    ({ xs, series } = chartSeries(page, measure));
    buttons.forEach((b, i) => b.setAttribute('aria-pressed', i === measure));
    toggle.textContent = rows ? 'Show chart' : 'Show table';
    legend.replaceChildren();
    legend.hidden = series.length < 2 || rows;
    series.forEach((s, i) => {
      const b = add(legend, 'button');
      b.dataset.code = 'M' + (measure + 1) + 'S' + (i + 1);
      b.style.setProperty('--color', color(i));
      add(b, 'i.' + (bars ? 'box' : type));
      add(b, 'span', s.label);
      b.onclick = () => select({ code: '.' + b.dataset.code, summary: s.label, series: i, view: state() });
    });
    draw();
  }
  function draw() {
    body.replaceChildren();
    geometry = tableExtra = null;
    if (rows) tableExtra = table(body);
    else if (bars && !page.sorted && !fits()) lying();
    else standing();
  }

  const ruler = document.createElement('canvas').getContext('2d');
  const wide = (s) => {
    ruler.font = '12px ' + getComputedStyle(body).fontFamily;
    return ruler.measureText(s).width;
  };
  const fits = () => Math.max(...xs.map((x) => wide(name(x)))) + 10 < (body.clientWidth - 50) / xs.length;

  // Category names too long to stand side by side get a line each.
  function lying() {
    const totals = xs.map((_, x) => series.reduce((n, s) => n + (s.points.find((p) => p.x === x)?.value ?? 0), 0));
    const values = type === 'stacked' ? totals : series.flatMap((s) => s.points.map((p) => p.value));
    const lo = Math.min(0, ...values),
      span = Math.max(0, ...values) - lo || 1;
    xs.forEach((x, n) => {
      const group = add(body, 'div.lying');
      add(group, 'span.category', name(x));
      const track = type === 'stacked' && add(group, 'div.track');
      series.forEach((s, i) => {
        const p = s.points.find((q) => q.x === n);
        if (!p) return;
        const b = add(track || group, 'button');
        b.dataset.code = p.code;
        b.style.setProperty('--color', color(i));
        b.style.setProperty('--size', (Math.abs(p.value) / span) * 100 + '%');
        b.setAttribute('aria-label', name(x) + ' · ' + s.label + ' · ' + amount(p.value, unit));
        b.onclick = () => select(pointMark(s, p));
        if (track) return;
        b.style.setProperty('--from', ((Math.min(0, p.value) - lo) / span) * 100 + '%');
        add(add(b, 'span'), 'i');
        add(b, 'strong', amount(p.value, unit));
      });
      if (track) add(group, 'strong', amount(totals[n], unit));
    });
  }

  function ticks(lo, hi, count) {
    if (lo === hi) return [lo];
    const raw = (hi - lo) / count;
    if (!raw || !Number.isFinite(raw)) return [lo, hi];
    const unitStep = 10 ** Math.floor(Math.log10(raw));
    const step = unitStep * [1, 2, 2.5, 5, 10].find((m) => unitStep * m >= raw * 0.999);
    if (!step || !Number.isFinite(step)) return [lo, hi];
    // The absolute grid index can be too large for ++ to advance it. Count locally,
    // allowing one extra tick at each end, and keep the data bounds if rounding fails.
    const first = Math.floor(lo / step + 1e-9);
    const out = [];
    for (let i = 0; i < count + 3; i++) {
      const v = Number(((first + i) * step).toPrecision(12));
      if (!Number.isFinite(v) || (i && v <= out.at(-1))) return [lo, hi];
      out.push(v);
      if (v >= hi) break;
    }
    return out[0] <= lo && out.at(-1) >= hi ? out : [lo, hi];
  }
  function fraction(v, lo, hi) {
    const span = hi - lo;
    // Opposite finite extremes can have an infinite difference.
    return Number.isFinite(span) ? (v - lo) / span : (v / 2 - lo / 2) / (hi / 2 - lo / 2);
  }
  function standing() {
    const width = body.clientWidth,
      room = document.documentElement.dataset.mode === 'fullscreen' ? innerHeight - 330 - (parseFloat(document.documentElement.style.getPropertyValue('--bar')) || 0) : 0,
      height = Math.max(room, width < 480 ? 240 : 300);
    const stacks = type === 'stacked' && xs.map((_, x) => series.reduce((n, s) => n + (s.points.find((p) => p.x === x)?.value ?? 0), 0));
    const values = stacks || series.flatMap((s) => s.points.map((p) => p.value));
    let lo = Math.min(...values),
      hi = Math.max(...values);
    // Bars measure from zero. A line may start higher when zero would flatten it.
    if (bars || (lo > 0 && lo < hi * 0.5)) lo = Math.min(0, lo);
    if (bars || (hi < 0 && hi > lo * 0.5)) hi = Math.max(0, hi);
    if (lo === hi) {
      const pad = lo - 1 < lo && hi + 1 > hi ? 1 : Math.abs(lo) / 100;
      lo = Math.max(-Number.MAX_VALUE, lo - pad);
      hi = Math.min(Number.MAX_VALUE, hi + pad);
    }
    const marks = ticks(lo, hi, 4);
    [lo, hi] = [marks[0], marks.at(-1)];
    const short = new Intl.NumberFormat('en-US', Math.max(-lo, hi) >= 10000 ? { notation: 'compact' } : { maximumSignificantDigits: 6 });
    // Compact notation can hide small differences. Very large or tiny values can
    // also expand into hundreds of digits, where String uses an exponent.
    let labels = marks.map(short.format);
    let widest = Math.max(...labels.map(wide));
    if (new Set(labels).size < marks.length || widest > width / 3) {
      labels = marks.map(String);
      widest = Math.max(...labels.map(wide));
    }
    const left = Math.ceil(widest) + 10,
      right = width - 10,
      ceiling = unit ? 24 : 10,
      floor = height - 26;
    const y = (v) => floor - fraction(v, lo, hi) * (floor - ceiling);
    const plot = svg(body, 'svg', { width, height, viewBox: '0 0 ' + width + ' ' + height, tabindex: 0, role: 'group' });
    plot.setAttribute('aria-label', page.title + '. Use the arrow keys to move between values.');
    if (unit) svg(plot, 'text', { x: 0, y: 11 }, unit);
    for (const [i, v] of marks.entries()) {
      svg(plot, 'line', { x1: left, x2: right, y1: y(v), y2: y(v), class: v === 0 || v === lo ? 'base' : 'grid' });
      svg(plot, 'text', { x: left - 8, y: y(v) + 4, 'text-anchor': 'end' }, labels[i]);
    }
    // 20240115 is a day. As a plain number, the end of each month would leave a gap.
    const days = xs.map((v) => String(v).replace(/^((?:19|20)\d\d)(0[1-9]|1[0-2])(0[1-9]|[12]\d|3[01])$/, '$1-$2-$3'));
    const numbers = xs.every((v) => typeof v === 'number') && !days.every((d) => /^\d{4}-/.test(d));
    const band = (right - left) / xs.length;
    let x;
    if (bars) x = (i) => left + band * (i + 0.5);
    else {
      const at = numbers ? xs : page.sorted ? days.map((d) => Date.parse(d)) : xs.map((_, i) => i);
      const [a, b] = [Math.min(...at), Math.max(...at)];
      const scale = (v) => (a === b ? (left + right) / 2 : left + 8 + fraction(v, a, b) * (right - left - 16));
      x = (i) => scale(at[i]);
      if (numbers) {
        const label = (v, start = 0, end = width) => {
          const half = wide(String(v)) / 2;
          const c = Math.max(start + half, Math.min(end - half, scale(v)));
          return { v, c, half };
        };
        const grid = ticks(a, b, Math.max(2, Math.floor((right - left) / 90)));
        let axis = grid.filter((v) => v >= a && v <= b).map((v) => label(v));
        // If full-precision labels touch, give each endpoint half the bottom margin.
        if (axis.some(({ c, half }, i) => i && c - half < axis[i - 1].c + axis[i - 1].half + 8))
          axis = [label(a, 0, width / 2 - 4), label(b, width / 2 + 4)];
        for (const { v, c } of axis) svg(plot, 'text', { x: c, y: floor + 18, 'text-anchor': 'middle' }, v);
      }
    }
    if (bars || !numbers) {
      // Leave out labels before they touch. The first always shows.
      let end = -Infinity;
      xs.forEach((v, i) => {
        const w = wide(name(v)),
          c = Math.max(w / 2, Math.min(width - w / 2, x(i)));
        if (c - w / 2 < end + 8) return;
        svg(plot, 'text', { x: c, y: floor + 18, 'text-anchor': 'middle' }, name(v));
        end = c + w / 2;
      });
    }
    const layer = svg(plot, 'g', {});
    const hits = [];
    // Square at the baseline, rounded where the value ends.
    const column = (l, w, from, to) => {
      const r = Math.min(4, w / 2, Math.abs(to - from)),
        d = to < from ? 1 : -1;
      return `M${l} ${from}V${to + d * r}Q${l} ${to} ${l + r} ${to}H${l + w - r}Q${l + w} ${to} ${l + w} ${to + d * r}V${from}Z`;
    };
    if (bars) {
      const across = type === 'stacked' ? 1 : series.length;
      const w = Math.max(2, Math.min(24, (band * 0.8 - 2 * (across - 1)) / across));
      const base = xs.map(() => 0);
      series.forEach((s, i) => {
        for (const p of s.points) {
          const l = x(p.x) - (across * (w + 2) - 2) / 2 + (across > 1 ? i * (w + 2) : 0);
          const from = y(base[p.x]);
          if (stacks) base[p.x] += p.value;
          const to = y(stacks ? base[p.x] : p.value);
          const last = !stacks || !series.slice(i + 1).some((q) => q.points.some((r) => r.x === p.x && r.value));
          const gap = stacks && from < y(0) ? 2 : 0;
          const d = last ? column(l, w, from - gap, to) : `M${l} ${from - gap}V${to}H${l + w}V${from - gap}Z`;
          if (Math.abs(from - to) > gap) svg(layer, 'path', { d, fill: color(i), 'data-code': p.code, class: 'column', 'data-series': i });
          hits.push({ s, p, i, l: l - 1, r: l + w + 1, t: Math.min(from, to), b: Math.max(from, to), cx: l + w / 2, cy: to });
        }
      });
    } else {
      series.forEach((s, i) => {
        const at = s.points.map((p) => [x(p.x), y(p.value)]);
        if (type === 'line')
          svg(layer, 'path', { d: 'M' + at.map((c) => c.map((n) => n.toFixed(1)).join(' ')).join('L'), stroke: color(i), class: 'path', 'data-series': i });
        s.points.forEach((p, n) => {
          const [cx, cy] = at[n];
          hits.push({ s, p, i, cx, cy });
          if (type === 'point' || s.points.length <= 24)
            svg(layer, 'circle', { cx, cy, r: 4, fill: color(i), 'data-code': p.code, class: 'dot', 'data-series': i });
        });
      });
    }
    const band0 = svg(plot, 'rect', { y: ceiling - 4, height: floor - ceiling + 4, class: 'span', visibility: 'hidden' });
    const cross = svg(plot, 'line', { y1: ceiling - 4, y2: floor, class: 'cross', visibility: 'hidden' });
    const ring = svg(plot, 'circle', { r: 7, class: 'ring', visibility: 'hidden' });
    geometry = { plot, layer, x, band, hits, band0, cross, ring, left, right, ceiling, floor };
    pointer();
    show(getMark());
  }

  function nearest(px, py) {
    const { hits, band } = geometry;
    if (bars) {
      const inside = hits.filter((h) => px >= h.l && px <= h.r);
      // A tap above a short bar still means that bar.
      const direct = inside.find((h) => py >= h.t && py <= h.b) ?? inside.at(-1);
      if (direct) return direct;
      const near = hits.reduce((a, h) => (Math.abs(h.cx - px) < Math.abs(a.cx - px) ? h : a));
      return Math.abs(near.cx - px) < Math.max(14, band / 2) ? near : null;
    }
    return hits.reduce((a, h) => (Math.hypot(h.cx - px, h.cy - py) < Math.hypot(a.cx - px, a.cy - py) ? h : a), hits[0]);
  }
  const column = (px) => {
    const { x } = geometry;
    return xs.reduce((best, _, i) => (Math.abs(x(i) - px) < Math.abs(x(best) - px) ? i : best), 0);
  };
  const rangeMark = (a, b) => ({
    code: '.M' + (measure + 1) + 'X' + (a + 1) + '-X' + (b + 1),
    summary: name(xs[a]) + ' – ' + name(xs[b]) + (measures.length > 1 ? '\n' + measures[measure].label : ''),
    range: [a, b],
    view: state(),
  });
  let tip;
  function hover(i) {
    tip?.remove();
    tip = null;
    const { cross, x, plot } = geometry;
    set(cross, { visibility: i == null || bars ? 'hidden' : 'visible' });
    if (i == null) return;
    set(cross, { x1: x(i), x2: x(i) });
    tip = add(body, 'div.chartTip');
    add(tip, 'div', name(xs[i]));
    series.forEach((s, n) => {
      const p = s.points.find((q) => q.x === i);
      if (!p) return;
      const row = add(tip, 'div');
      row.style.setProperty('--color', color(n));
      add(row, 'i');
      add(row, 'strong', amount(p.value, unit));
      if (series.length > 1) add(row, 'span', s.label);
    });
    const half = tip.offsetWidth / 2;
    tip.style.left = Math.max(half, Math.min(plot.clientWidth - half, x(i))) + 'px';
  }
  function pointer() {
    const { plot, left, right } = geometry;
    let from;
    const local = (e) => {
      const r = plot.getBoundingClientRect();
      return [e.clientX - r.left, e.clientY - r.top];
    };
    plot.onpointerdown = (e) => {
      if (!e.isPrimary || e.button !== 0) return;
      const [px, py] = local(e);
      from = { px, py, id: e.pointerId, i: column(px) };
      plot.setPointerCapture(e.pointerId);
      hover(null);
    };
    plot.onpointermove = (e) => {
      const [px] = local(e);
      if (from?.id === e.pointerId) {
        if (Math.abs(px - from.px) < 8) return;
        const [a, b] = [from.i, column(px)].sort((m, n) => m - n);
        from.range = [a, b];
        return span(a, b);
      }
      if (e.pointerType === 'mouse') hover(px >= left && px <= right ? column(px) : null);
    };
    plot.onpointerleave = () => hover(null);
    plot.onpointerup = (e) => {
      if (from?.id !== e.pointerId) return;
      const { range, px, py } = from;
      from = null;
      // A swipe that had nowhere to scroll is not a tap.
      if (!range && Math.abs(local(e)[1] - py) > 10) return show(getMark());
      if (range && range[0] !== range[1]) return select(rangeMark(...range));
      const hit = nearest(px, py);
      if (hit) select(pointMark(hit.s, hit.p));
      else select(null);
    };
    plot.onpointercancel = () => {
      from = null;
      show(getMark());
    };
    plot.onkeydown = (e) => {
      const dx = (e.key === 'ArrowRight') - (e.key === 'ArrowLeft'),
        dy = (e.key === 'ArrowUp') - (e.key === 'ArrowDown');
      if (!dx && !dy) return;
      e.preventDefault();
      const code = getMark()?.code.slice(1);
      const now = geometry.hits.find((h) => h.p.code === code);
      if (!now) return select(pointMark(series[0], series[0].points[0]));
      const s = series[(now.i + dy + series.length) % series.length];
      const n = dy ? s.points.findIndex((p) => p.x === now.p.x) : now.s.points.indexOf(now.p) + dx;
      if (s.points[n]) select(pointMark(s, s.points[n]));
    };
  }
  function span(a, b) {
    const { band0, x, band, left, right } = geometry;
    const pad = bars ? band / 2 : 6;
    const l = Math.max(left, x(a) - pad);
    set(band0, { x: l, width: Math.min(right, x(b) + pad) - l, visibility: 'visible' });
  }
  // The bubble needs an element to sit beside, also for a range or a dense line without dots.
  function show(mark) {
    for (const el of body.querySelectorAll('[data-anchor]')) el.removeAttribute('data-anchor');
    const own = !mark?.view || mark.view.measure === measure;
    const dim = own && mark?.series != null ? mark.series : null;
    for (const el of body.querySelectorAll('[data-series]'))
      el.classList.toggle('dim', dim != null && Number(el.dataset.series) !== dim);
    if (!geometry) return;
    const { band0, ring, hits } = geometry;
    for (const el of [band0, ring]) set(el, { visibility: 'hidden' });
    if (!mark || !own) return;
    if (mark.range) {
      span(...mark.range);
      band0.setAttribute('data-anchor', '');
      return;
    }
    const hit = hits.find((h) => '.' + h.p.code === mark.code);
    if (!hit) return;
    if (bars) return body.querySelector('[data-code="' + hit.p.code + '"]')?.setAttribute('data-anchor', '');
    set(ring, { cx: hit.cx, cy: hit.cy, visibility: 'visible', 'data-anchor': '' });
  }
  let lastWidth = 0;
  const resized = new ResizeObserver(() => {
    if (!body.isConnected) return resized.disconnect();
    if (rows || body.clientWidth === lastWidth) return;
    lastWidth = body.clientWidth;
    draw();
    place();
  });
  render();
  lastWidth = body.clientWidth;
  resized.observe(body);
  return {
    state,
    get hint() {
      if (rows) return 'Tap a value.';
      if (!geometry) return 'Tap a bar.';
      return bars ? 'Tap a bar, or drag sideways across several.' : 'Tap a point, or drag sideways across a range.';
    },
    // Beside a row in a list of bars, but never over the plot.
    get under() {
      return geometry && body;
    },
    mark: show,
    extra: (mark) => tableExtra?.(mark),
    detail(mark) {
      if (rows || mark.x == null || series.length < 2) return [];
      const others = series.flatMap((s) => {
        const p = s.points.find((q) => q.x === mark.x && '.' + q.code !== mark.code);
        return p ? [s.label + ' ' + amount(p.value, unit)] : [];
      });
      return others.length ? [['', others.join(' · ')]] : [];
    },
  };
}
