// A graph read from top to bottom. dagre places it, using the size each box really has on this screen.
export function renderDiagram({ page, data, add, svg, select, chip, evidence, place }) {
  const { nodes, edges } = page;
  const board = add(data, 'div.graph');
  // Names of files and settings break at their own joints, as in storage.objectUser or data_bucket.
  function words(el, text) {
    text
      .replace(/([._\/:@-])(?=[^\s._\/:@-])|([a-z])(?=[A-Z])/g, '$1$2\0')
      .split('\0')
      .forEach((part, i) => {
        if (i) add(el, 'wbr');
        el.append(part);
      });
    return el;
  }
  // Frames lie under the arrows and their names over them.
  const names = [...new Set(nodes.map((n) => n.group).filter(Boolean))];
  const frames = names.map(() => add(board, 'div.cluster'));
  const canvas = svg(board, 'svg', { 'aria-hidden': 'true' });
  const groups = names.map((text, k) => {
    const name = words(add(board, 'span.clusterName'), text);
    return { frame: frames[k], name, members: nodes.flatMap((n, i) => (n.group === text ? [i] : [])) };
  });
  const boxes = nodes.map((node, i) => {
    const b = add(board, 'button.node');
    b.dataset.code = String(i + 1);
    if (node.group) words(add(b, 'small.within'), node.group);
    const head = add(b, 'span.line');
    words(add(head, 'strong'), node.label);
    chip(head, node);
    if (node.detail) words(add(b, 'small'), node.detail);
    const extra = [node.command && 'Command', node.output && 'Output'].filter(Boolean).join(' · ');
    if (extra) add(b, 'small.more', extra + ' ›');
    b.onclick = () => select({ code: '.' + (i + 1), summary: node.label });
    return b;
  });
  const arrows = edges.map((edge, i) => {
    const code = 'E' + (i + 1);
    const pick = () =>
      select({
        code: '.' + code,
        summary: nodes[edge.from].label + ' → ' + nodes[edge.to].label + (edge.label ? '\n' + edge.label : ''),
      });
    const line = svg(canvas, 'g', { class: 'arrow ' + edge.style });
    if (edge.tone) line.dataset.tone = edge.tone;
    const hit = svg(line, 'path', { class: 'hit' }),
      path = svg(line, 'path', { class: 'path' }),
      head = svg(line, 'path', { class: 'head', d: 'M0 0L-9 -4.5L-9 4.5Z' });
    hit.onclick = pick;
    const label = words(add(board, 'button.arrowLabel'), edge.label ?? '');
    label.dataset.code = code;
    label.setAttribute('aria-label', nodes[edge.from].label + ' → ' + nodes[edge.to].label + (edge.label ? ' · ' + edge.label : ''));
    if (!edge.label) label.classList.add('blank');
    label.onclick = pick;
    return { line, hit, path, head, label };
  });

  function arrange(width, across, framed = true, more = 0) {
    // Three branches side by side still fit on a phone when each box is narrow.
    const tight = width < 138;
    board.style.setProperty('--node', width + 'px');
    board.classList.toggle('tight', tight);
    board.classList.toggle('unframed', !framed);
    const g = new dagre.graphlib.Graph({ multigraph: true, compound: true });
    const nodesep = (tight ? 8 : 18) + (across ? more : 0);
    g.setGraph({ rankdir: across ? 'LR' : 'TB', nodesep, edgesep: tight ? 6 : 14, ranksep: across ? 36 : 34, marginx: 1, marginy: 1 });
    boxes.forEach((b, i) => g.setNode('n' + i, { width: b.offsetWidth, height: b.offsetHeight }));
    if (framed)
      groups.forEach(({ members }, i) => {
        g.setNode('g' + i, {});
        for (const m of members) g.setParent('n' + m, 'g' + i);
      });
    // An arrow into a group with a long name leaves room for it.
    const spare = edges.map((e) => (!across && nodes[e.to].group && nodes[e.to].group !== nodes[e.from].group ? more : 0));
    edges.forEach((e, i) => {
      const { offsetWidth, offsetHeight } = arrows[i].label;
      const size = e.label ? { width: offsetWidth + 4, height: offsetHeight + 2 + 2 * spare[i], labelpos: 'c' } : { width: 0, height: 2 * spare[i] };
      g.setEdge('n' + e.from, 'n' + e.to, size, 'e' + i);
    });
    dagre.layout(g);
    // Siblings read in the order they were written. dagre may return the mirror image of that.
    const side = across ? 'y' : 'x';
    let agree = 0;
    boxes.forEach((_, i) => {
      for (let k = i + 1; k < boxes.length; k++) {
        const [a, b] = [g.node('n' + i), g.node('n' + k)];
        if (Math.abs(a[across ? 'x' : 'y'] - b[across ? 'x' : 'y']) < 24) agree += Math.sign(b[side] - a[side]);
      }
    });
    if (agree < 0) {
      const all = [...boxes.map((_, i) => g.node('n' + i))];
      edges.forEach((e, i) => {
        const q = g.edge('n' + e.from, 'n' + e.to, 'e' + i);
        all.push(...q.points);
        if (q[side] != null) all.push(q);
      });
      for (const p of new Set(all)) p[side] = -p[side];
    }
    // Room for each group's border and name. dagre only keeps the groups apart.
    const at = boxes.map((_, i) => g.node('n' + i));
    const areas = (framed ? groups : []).map(({ members, name }) => {
      const m = members.map((i) => at[i]);
      const x = Math.min(...m.map((n) => n.x - n.width / 2)) - 8,
        u = Math.max(...m.map((n) => n.x + n.width / 2)) + 8;
      name.style.maxWidth = u - x - 10 + 'px';
      // The name sits on the top border.
      const y = Math.min(...m.map((n) => n.y - n.height / 2)) - 10 - name.offsetHeight / 2;
      return [x, y, u, Math.max(...m.map((n) => n.y + n.height / 2)) + 8];
    });
    const lines = Math.max(0, ...groups.map(({ name }) => name.offsetHeight)) - 20;
    if (lines > more) return arrange(width, across, framed, lines);
    // Arrows run straight through a row of boxes and turn between rows, so none passes behind a box.
    const [main, long, wide] = across ? ['x', 'width', 'height'] : ['y', 'height', 'width'];
    const row = (v) => Math.max(0, ...at.filter((n) => Math.abs(n[main] - v) < 2).map((n) => n[long] / 2 + 2));
    const routes = edges.map((e, i) => {
      const { points, x, y } = g.edge('n' + e.from, 'n' + e.to, 'e' + i);
      const way = Math.sign(at[e.to][main] - at[e.from][main]);
      const between = points.slice(1, -1).flatMap((p) => {
        const half = way * row(p[main]);
        return half ? [-half, half].map((by) => ({ ...p, [main]: p[main] + by })) : [p];
      });
      // It leaves and enters by the side that faces the other box.
      const end = (n, next, way) => {
        const reach = n[wide] / 2 - 8;
        const p = { [main]: n[main] + (way * n[long]) / 2, [side]: Math.max(n[side] - reach, Math.min(n[side] + reach, next[side])) };
        return [p, { ...p, [main]: n[main] + way * Math.max(row(n[main]), n[long] / 2 + 10) }];
      };
      return { points: [...end(at[e.from], between[0], way), ...between, ...end(at[e.to], between.at(-1), -way).reverse()], x, y };
    });
    const extent = [
      ...at.map((n) => [n.x - n.width / 2, n.y - n.height / 2, n.x + n.width / 2, n.y + n.height / 2]),
      ...areas.map(([x, y, u, v], i) => [x, y - groups[i].name.offsetHeight / 2, u, v]),
    ];
    routes.forEach(({ points, x, y }, i) => {
      for (const p of points) extent.push([p.x, p.y, p.x, p.y]);
      const { offsetWidth: w, offsetHeight: h } = arrows[i].label;
      if (edges[i].label) extent.push([x - w / 2, y - h / 2, x + w / 2, y + h / 2]);
    });
    const left = Math.min(...extent.map((r) => r[0])),
      top = Math.min(...extent.map((r) => r[1]));
    return { at, areas, routes, left, top, width: Math.max(...extent.map((r) => r[2])) - left, height: Math.max(...extent.map((r) => r[3])) - top };
  }
  function layout() {
    const room = data.clientWidth;
    let found;
    const widths = [230, 200, 175, 155, 138, 120, 106];
    if (page.direction === 'right' && room >= 600)
      found = widths.slice(2, 5).map((w) => [w, true]).find((option) => arrange(...option).width <= room);
    const down = (framed) => widths.filter((w) => w <= room).map((w) => [w, false, framed]).find((option) => arrange(...option).width <= room);
    found ??= down(true);
    // Frames side by side can be too wide for a phone. There each box names its group.
    if (!found && groups.length && arrange(106, false).width * 0.84 > room) found = down(false) ?? [106, false, false];
    const { at, areas, routes, left, top, width, height } = arrange(...(found ?? [106, false]));
    // Slightly too wide is better a little smaller than cut off. Beyond that it scrolls.
    const scale = room / width < 1 && room / width > 0.84 ? room / width : 1;
    const trim = (size) => (scale < 1 ? size * (scale - 1) + 'px' : '');
    Object.assign(board.style, {
      width: width + 'px',
      height: height + 'px',
      transform: scale < 1 ? 'scale(' + scale + ')' : '',
      marginRight: trim(width),
      marginBottom: trim(height),
    });
    canvas.setAttribute('viewBox', [left, top, width, height].join(' '));
    const move = (el, x, y) => (el.style.transform = 'translate(' + (x - left) + 'px,' + (y - top) + 'px)');
    boxes.forEach((b, i) => move(b, at[i].x - at[i].width / 2, at[i].y - at[i].height / 2));
    areas.forEach(([x, y, u, v], i) => {
      const { frame, name } = groups[i];
      move(frame, x, y);
      Object.assign(frame.style, { width: u - x + 'px', height: v - y + 'px' });
      move(name, x + 5, y - name.offsetHeight / 2);
    });
    routes.forEach(({ points, x, y }, i) => {
      const { hit, path, head, label } = arrows[i];
      const end = points.at(-1),
        before = points.at(-2);
      const angle = Math.atan2(end.y - before.y, end.x - before.x);
      const stop = { x: end.x - 8 * Math.cos(angle), y: end.y - 8 * Math.sin(angle) };
      const line = [...points.slice(0, -1), stop];
      let d = 'M' + line[0].x + ' ' + line[0].y;
      for (let k = 1; k < line.length - 1; k++)
        d += 'Q' + line[k].x + ' ' + line[k].y + ' ' + (line[k].x + line[k + 1].x) / 2 + ' ' + (line[k].y + line[k + 1].y) / 2;
      d += 'L' + stop.x + ' ' + stop.y;
      hit.setAttribute('d', d);
      path.setAttribute('d', d);
      head.setAttribute('transform', 'translate(' + end.x + ' ' + end.y + ') rotate(' + (angle * 180) / Math.PI + ')');
      const middle = edges[i].label ? { x, y } : path.getPointAtLength(path.getTotalLength() / 2);
      move(label, middle.x - label.offsetWidth / 2, middle.y - label.offsetHeight / 2);
    });
  }
  layout();
  let last = data.clientWidth;
  const resized = new ResizeObserver(() => {
    if (!board.isConnected) return resized.disconnect();
    if (data.clientWidth === last) return;
    last = data.clientWidth;
    layout();
    place();
  });
  resized.observe(data);
  document.fonts?.ready.then(() => board.isConnected && (layout(), place()));
  return {
    under: board,
    // Selecting a step also shows how it is reached and where it leads.
    mark(mark) {
      const code = mark?.code.slice(1);
      arrows.forEach(({ line }, i) =>
        line.classList.toggle('on', code === 'E' + (i + 1) || [edges[i].from, edges[i].to].some((n) => String(n + 1) === code)),
      );
    },
    detail(mark) {
      const code = mark.code.slice(1);
      if (code[0] === 'E') return edges[Number(code.slice(1)) - 1].detail ? [['', edges[Number(code.slice(1)) - 1].detail]] : [];
      const { command, output } = nodes[Number(code) - 1];
      return evidence({ command, output });
    },
  };
}
