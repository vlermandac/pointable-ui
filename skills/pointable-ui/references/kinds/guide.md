# guide · A walkthrough, with a figure the reader can move

One observation per step, tied to a figure, to notebook cells or to both.

```json
{
  "kind": "guide",
  "title": "Average of two numbers",
  "diagram": {
    "bounds": [0, 0, 10, 4],
    "controls": [{ "key": "x", "label": "x", "values": [2, 4, 6, 8], "start": 8 }],
    "derived": [{ "key": "mid", "expression": ["div", ["add", "x", 2], 2] }],
    "points": [
      { "key": "a", "label": "A", "ref": "a", "x": 2, "y": 2 },
      { "key": "b", "label": "B", "ref": "b", "x": "x", "y": 2, "drag": "x" },
      { "key": "m", "label": "M", "ref": "mid", "x": "mid", "y": 2, "since": 2 }
    ],
    "edges": [{ "key": "ab", "label": "Distance", "ref": "ab", "from": "a", "to": "b" }]
  },
  "steps": [
    { "label": "Move B", "detail": "Drag B along the line.", "ref": "move", "values": [{ "label": "x", "expression": "x" }] },
    { "label": "Find the middle", "detail": "M is always halfway.", "ref": "middle", "values": [{ "label": "M", "expression": "mid" }] }
  ]
}
```

- `steps`: `label`, `detail` and `ref`. Optional: `values` to show, and `notebook: {"page": 2, "cell": 2, "lines": [1, 4]}` to point at code in a notebook page. Without a `diagram`, every step needs one.
- `diagram.bounds`: left, bottom, right and top, with the same scale on both axes.
- `diagram.controls` and expressions work as in `explorer`. Each control needs a point with `drag`.
- `derived`: named values that later expressions can use.
- `points` and `edges`: `since` is the first step that shows them. Edge `style`: `line`, `arrow` or `dashed`.

A mark is a step, a point or an edge, at the position of that moment. `inspect` returns the coordinates, values and linked code.
