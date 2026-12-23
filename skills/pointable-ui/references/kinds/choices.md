# choices · Two to twelve images side by side, to pick from

For generated images, layouts, colors, typefaces or renders. When the options are words, ask with the question tool of your client instead.

```json
{
  "kind": "choices",
  "title": "Cover",
  "question": "Which cover should we develop?",
  "options": [
    { "label": "Night", "file": "data/cover-1.webp" },
    { "label": "Dawn", "file": "data/cover-2.webp", "detail": "Closest to the brief" },
    { "label": "Noon", "file": "data/cover-3.webp" }
  ]
}
```

- `options`: `file` (PNG, JPEG or WebP), plus an optional `label`, `detail`, `ref` and `tag` with a `tone`.
- `actions`: the replies offered for an option. Default: “I choose this one”.
- The reader can enlarge each one. To let them point inside an image, add it as an `image` page too.

A mark is one option. `inspect` returns its `ref`, its file and the archived copy.
