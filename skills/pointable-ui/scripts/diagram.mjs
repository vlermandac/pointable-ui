import { text } from './tools.mjs';

// Nodes and arrows. A tree can name its parent on each node; anything else lists its edges.
export function prepareDiagram({ nodes, edges, direction = 'down' }) {
  if (!Array.isArray(nodes) || nodes.length < 2) throw Error('nodes needs at least two entries');
  if (nodes.length > 40) throw Error(nodes.length + ' nodes do not fit in one figure. Split it into pages.');
  if (!['down', 'right'].includes(direction)) throw Error('direction is down or right');
  const at = new Map();
  const arrows = [];
  const prepared = nodes.map((node, i) => {
    const { label, detail, from, via, command, output, tag, tone, group } = node;
    const ref = node.ref ?? node.id ?? label;
    if (!text(label)) throw Error('node ' + (i + 1) + ' needs a label');
    if (!text(ref) || at.has(ref)) throw Error('node ' + (i + 1) + ' repeats the ref “' + ref + '”');
    for (const [name, v] of Object.entries({ detail, command, output, tag, group }))
      if (v !== undefined && !text(v)) throw Error('node “' + ref + '”: ' + name + ' must be text');
    at.set(ref, i);
    if (from !== undefined) arrows.push({ from, to: ref, label: via });
    return { ref, label, detail, command, output, tag, tone, group };
  });
  if (edges !== undefined && !Array.isArray(edges)) throw Error('edges must be a list');
  arrows.push(...(edges ?? []));
  if (!arrows.length) throw Error('connect the nodes with edges');
  const lines = arrows.map(({ from, to, label, style = 'solid', detail, tone }, i) => {
    for (const end of [from, to])
      if (!at.has(end)) throw Error('edge ' + (i + 1) + ' names “' + end + '”, which is not a node ref');
    if (from === to) throw Error('edge ' + (i + 1) + ' joins “' + from + '” to itself');
    if (!['solid', 'dashed'].includes(style)) throw Error('edge style is solid or dashed');
    return { from: at.get(from), to: at.get(to), label: text(label) ? label : undefined, style, detail, tone };
  });
  // Where a path forks, the reader needs the condition that picks each side.
  lines.forEach((edge) => {
    if (!edge.label && lines.filter((e) => e.from === edge.from).length > 1)
      throw Error(
        'label the arrow from “' + prepared[edge.from].ref + '” to “' + prepared[edge.to].ref + '”: the path forks there',
      );
  });
  const linked = new Set(lines.flatMap((e) => [e.from, e.to]));
  prepared.forEach((n, i) => {
    if (!linked.has(i)) throw Error('node “' + n.ref + '” is not connected');
  });
  return { nodes: prepared, edges: lines, direction };
}

// Older sheets stored each arrow on its target node.
export function graph(page) {
  if (page.edges) return page;
  return {
    ...page,
    nodes: page.nodes.map(({ parent, via, ...node }) => node),
    edges: page.nodes.flatMap(({ parent, via }, i) => (parent == null ? [] : [{ from: parent, to: i, label: via, style: 'solid' }])),
    direction: 'down',
  };
}

export function inspectDiagram(page, code) {
  const { nodes, edges } = graph(page);
  const end = (i) => ({ ref: nodes[i].ref, label: nodes[i].label });
  const arrow = /^E([1-9]\d*)$/.exec(code);
  if (arrow) {
    const edge = edges[Number(arrow[1]) - 1];
    if (!edge) throw Error('Unknown arrow');
    return { edge: { ...edge, from: end(edge.from), to: end(edge.to) } };
  }
  const node = /^[1-9]\d*$/.test(code) && nodes[Number(code) - 1];
  if (!node) throw Error('Unknown node');
  const n = Number(code) - 1;
  return {
    node: {
      ...node,
      incoming: edges.filter((e) => e.to === n).map((e) => ({ ...end(e.from), via: e.label })),
      outgoing: edges.filter((e) => e.from === n).map((e) => ({ ...end(e.to), via: e.label })),
    },
  };
}
