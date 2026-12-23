# explorer · Sliders that recalculate known formulas

For a question such as “what if the threshold were 0.6?” when the inputs and the formula are known. For results that need a kernel or outside data, save one page per setting and use a `parameter` instead (see `layouts`).

```json
{
  "kind": "explorer",
  "title": "Shipping cost",
  "question": "What does shipping cost at each rate?",
  "evidence": "simulated",
  "controls": [
    { "key": "rate", "label": "Rate", "unit": "$/kg", "values": [2, 3, 4, 5], "start": 3 }
  ],
  "metrics": [
    { "label": "Total", "unit": "$", "aggregate": "sum", "expected": 21, "expression": ["mul", "weight", "rate"] }
  ],
  "records": [
    { "label": "Books", "ref": "books", "group": "Home", "inputs": { "weight": 5 } },
    { "label": "Lamp", "ref": "lamp", "group": "Office", "inputs": { "weight": 2 } }
  ]
}
```

- `controls`: sliders with increasing `values` and a `start`.
- `records`: one per observation, with numeric `inputs`. `group` adds a filter.
- `metrics`: `expression` is a number, the key of a control or input, or `[operation, …]`. Operations: `add sub mul div min max pow gt gte abs log2`. Comparisons give 1 or 0. `aggregate` is `mean` or `sum`.
- `expected`: the known total at the starting settings. The build fails if the formula does not give exactly that.
- `notebook`: `{"page": 2, "cell": 3}` links the calculation to its code in another page.

A mark is a record or the total, at the settings of that moment. `inspect` returns the settings, the value and the starting value.
