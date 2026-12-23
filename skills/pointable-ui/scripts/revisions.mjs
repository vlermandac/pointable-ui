// Compare archived cell content. Emit coordinates only, keeping private IDs out of HTML.
function indexCells(page) {
  const byId = new Map();
  for (const [i, c] of page.cells.entries()) {
    if (!c.id?.trim() || byId.has(c.id))
      throw Error('Comparison requires distinct, nonempty notebook cell IDs');
    byId.set(c.id, i);
  }
  return byId;
}

// Trim common edges, then use a bounded longest common subsequence. For a very
// large replacement, show both complete spans instead of allocating a huge grid.
function edits(a, b) {
  let start = 0,
    endA = a.length,
    endB = b.length;
  while (start < endA && start < endB && a[start] === b[start]) start++;
  while (endA > start && endB > start && a[endA - 1] === b[endB - 1]) {
    endA--;
    endB--;
  }
  const m = endA - start,
    n = endB - start;
  const changed = [];
  if (m && n && m * n <= 2_000_000) {
    const w = n + 1;
    const lcs = new Uint32Array((m + 1) * w);
    for (let i = m - 1; i >= 0; i--) {
      for (let j = n - 1; j >= 0; j--) {
        const k = i * w + j;
        lcs[k] = a[start + i] === b[start + j] ? 1 + lcs[k + w + 1] : Math.max(lcs[k + w], lcs[k + 1]);
      }
    }
    let i = 0,
      j = 0;
    while (i < m || j < n) {
      const k = i * w + j;
      if (i < m && j < n && a[start + i] === b[start + j]) {
        i++;
        j++;
      } else if (j === n || (i < m && lcs[k + w] >= lcs[k + 1])) changed.push([0, start + i++]);
      else changed.push([1, start + j++]);
    }
  } else {
    for (let i = start; i < endA; i++) changed.push([0, i]);
    for (let j = start; j < endB; j++) changed.push([1, j]);
  }
  return changed;
}

export function compareCells(before, after) {
  const old = indexCells(before),
    next = indexCells(after);
  const original = [...old.keys()].filter((id) => next.has(id));
  const revised = [...next.keys()].filter((id) => old.has(id));
  const ranks = new Map(original.map((id, i) => [id, i]));
  const changes = [];
  for (const id of new Set([...next.keys(), ...old.keys()])) {
    const a = old.get(id),
      b = next.get(id);
    const left = before.cells[a],
      right = after.cells[b];
    const moved = left && right && id !== revised[ranks.get(id)];
    const type = left && right && left.type !== right.type;
    const lines = edits(left?.lines ?? [], right?.lines ?? []);
    const results = [];
    for (const [field, tag] of [
      ['outputs', 'O'],
      ['images', 'I'],
    ]) {
      const x = left?.[field] ?? [],
        y = right?.[field] ?? [];
      for (let i = 0; i < Math.max(x.length, y.length); i++) {
        if (JSON.stringify(x[i]) === JSON.stringify(y[i])) {
          // Retain the result while stepping through parameter values, even at a tie.
          if (after.parameter && tag === 'O' && lines.length) results.push([1, tag, i, true]);
          continue;
        }
        if (x[i]) results.push([0, tag, i]);
        if (y[i]) results.push([1, tag, i]);
      }
    }
    if (!left || !right || moved || type || lines.length || results.length)
      changes.push({ a, b, moved, type, lines, results });
  }
  return changes;
}

export function prepareViews(spec, pages) {
  const compare = spec.layout === 'compare';
  const offset = Number(compare);
  if (compare) {
    if (
      pages.length < 2 ||
      pages.some((p) => p.kind !== 'notebook') ||
      (!spec.parameter && pages.length !== 2)
    )
      throw Error('Compare needs one original and one revised notebook, or revised parameter snapshots');
    if (spec.pages.some((p) => (p.outputs ?? true) !== (spec.pages[0].outputs ?? true)))
      throw Error('Use the same outputs setting across revisions');
    pages.forEach((page, i) => (page.role = i ? 'revised' : 'original'));
  }
  if (spec.parameter !== undefined) {
    const { label, unit = '' } = spec.parameter ?? {};
    if (
      spec.layout === 'linked' ||
      pages.length - offset < 2 ||
      pages.some((p) => p.kind !== pages[0].kind) ||
      typeof label !== 'string' ||
      !label.trim() ||
      typeof unit !== 'string' ||
      (compare && spec.pages[0].value !== undefined)
    )
      throw Error('Parameter requires a label and at least two snapshots of the same kind');
    let last = -Infinity;
    for (let i = offset; i < pages.length; i++) {
      const { value } = spec.pages[i];
      if (!Number.isFinite(value) || value <= last)
        throw Error('Parameter values must be finite and strictly increasing');
      last = value;
      pages[i].parameter = { label, unit, value };
    }
  }
  return compare ? pages.slice(1).map((p) => compareCells(pages[0], p)) : null;
}
