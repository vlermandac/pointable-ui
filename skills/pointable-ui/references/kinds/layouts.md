# layouts · Several pages, data linked to a chart, versions and settings

**Pages.** The default. A few pages show as tabs, more as a menu.

**Linked.** Tapping a bar shows its rows and steps in the other pages. The first page is a `chart` with `items`. Every other page has the same set of keys: `keys` in a table, `ref` in the rest.

```json
{
  "layout": "linked",
  "pages": [
    {
      "kind": "chart",
      "title": "Export time",
      "unit": "s",
      "items": [
        { "label": "Reading", "value": 4, "ref": "read" },
        { "label": "Rendering", "value": 28, "ref": "render" }
      ]
    },
    {
      "kind": "table",
      "title": "Runs",
      "columns": ["Stage", "Run 1", "Run 2"],
      "keys": ["read", "render"],
      "rows": [["Reading", 3, 5], ["Rendering", 26, 30]]
    }
  ]
}
```

**Compare.** Two versions of a notebook, the original first. Cells are matched by their Jupyter ID.

```json
{
  "layout": "compare",
  "pages": [
    { "kind": "notebook", "title": "Original", "file": "threshold/original.ipynb" },
    { "kind": "notebook", "title": "Revised", "file": "threshold/threshold-5.ipynb" }
  ]
}
```

**Parameter.** The same result saved at several settings. Every page has the same kind and an increasing numeric `value`. Up to three settings show as tabs, more as a slider. In `compare`, the original has no `value`. Never fill in a setting you did not run.

```json
{
  "parameter": { "label": "Threshold" },
  "pages": [
    { "title": "Rule at 0.5", "file": "threshold/threshold-5.ipynb", "value": 0.5 },
    { "title": "Rule at 0.6", "file": "threshold/threshold-6.ipynb", "value": 0.6 }
  ]
}
```
