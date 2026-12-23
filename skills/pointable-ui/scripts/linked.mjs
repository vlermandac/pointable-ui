// Compile private source keys to row numbers. Only the numbers enter the viewer.
export function linkedRows(pages) {
  const [chart, ...views] = pages;
  if (!chart.items || chart.kind !== 'chart' || !views.length)
    throw Error('The linked layout needs a chart with items first and at least one related page');
  return views.map((view, i) => {
    const keys = view.keys ?? view.items?.map((item) => item.ref);
    if (!keys) throw Error('Page ' + (i + 2) + ': expected a keyed table, chart, flow or items');
    const positions = new Map(keys.map((k, n) => [k, n]));
    if (positions.size !== chart.items.length || chart.items.some((item) => !positions.has(item.ref)))
      throw Error('Page ' + (i + 2) + ': keys must match the chart exactly');
    return chart.items.map((item) => positions.get(item.ref));
  });
}
