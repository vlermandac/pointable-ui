# flow · Steps in one fixed order

```json
{
  "kind": "flow",
  "title": "Export",
  "items": [
    { "label": "Read files", "ref": "read", "detail": "Check that each one opens." },
    { "label": "Render", "ref": "render", "via": "all files valid" },
    { "label": "Compress", "ref": "compress", "via": "every frame ready" }
  ]
}
```

- `items`: `label`, plus an optional `ref`, `detail`, `tag` with a `tone`, `command` and `output`.
- `via`: a label for the arrow that leads into a step.
- When paths split or join, use a `diagram`.

A mark is a step. `inspect` returns its `ref` and evidence.
