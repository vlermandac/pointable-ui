# items · Findings, checks or files, each with its status and evidence

```json
{
  "kind": "items",
  "title": "Link check",
  "conclusion": "One link needs a decision. The other is fixed.",
  "items": [
    {
      "group": "Needs a decision",
      "label": "The pricing page moved",
      "ref": "docs/intro.md:14",
      "detail": "The old address answers 404.",
      "tag": "Broken",
      "tone": "bad",
      "command": "curl -sI https://example.com/pricing | head -1",
      "output": "HTTP/2 404"
    },
    {
      "group": "Done",
      "label": "Setup guide",
      "ref": "docs/setup.md:3",
      "tag": "Fixed",
      "tone": "good"
    }
  ]
}
```

- `label` is required. `ref` is the file and line, commit, event or key you will need to act on it. Default: the label.
- `detail`, `command`, `output`: the evidence. The output opens when the item is selected.
- `tag` with a `tone`: `good`, `warn`, `bad` or `info`.
- `group`: a heading over consecutive items.

A mark is an item. `inspect` returns all its fields.
