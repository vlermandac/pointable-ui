# chart · Numbers to compare, in one or more series

For measured values the reader may question one by one. When the look of an existing figure is the subject, show that figure as an `image`.

```json
{
  "kind": "chart",
  "title": "Response time",
  "file": "data/latency.csv",
  "x": "Endpoint",
  "y": ["Before", "After"],
  "unit": "ms"
}
```

- Data: `file` (CSV, TSV or JSON) with an optional `range` such as `"A1:C40"`, or `columns` and `rows` in the page.
- `x`: the column along the axis. Default: the first.
- `y`: one column, or a list with one series each. Default: every numeric column.
- `series`: the column whose values split the rows into series.
- `measures`: up to six `{label, y, unit}`, shown as tabs. Different units always go in different measures.
- `type`: `bar`, `stacked`, `line` or `point`. Default: `line` for more than 12 dates or numbers in order, otherwise `bar`.
- Fits 8 series, or 3 with `point`, and 60 groups of bars.

One row per combination, with two measures:

```json
{
  "kind": "chart",
  "title": "Three methods on three datasets",
  "file": "data/methods.csv",
  "x": "Dataset",
  "series": "Method",
  "measures": [
    { "label": "Accuracy", "y": "Accuracy" },
    { "label": "Time", "y": "Seconds", "unit": "s" }
  ]
}
```

A few numbers without a file. `ref` is how you will find each one later:

```json
{
  "kind": "chart",
  "title": "Export time",
  "unit": "s",
  "items": [
    { "label": "Reading", "value": 4, "ref": "read" },
    { "label": "Rendering", "value": 28, "ref": "render", "detail": "Slowest stage" }
  ]
}
```

A mark is one value, a stretch of the axis with every series in it, or a whole series. `inspect` returns the numbers, their columns and the file.
