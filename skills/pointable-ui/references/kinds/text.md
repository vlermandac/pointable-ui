# text · Markdown, LaTeX, code and any other text file

```json
{
  "kind": "text",
  "title": "Release notes",
  "file": "data/field-notes.md"
}
```

- Markdown is shown formatted, with math. Anything else is shown with line numbers and colored syntax.
- `lines`: `[first, last]` for a part of the file. Up to 1,500 lines.
- For the compiled result of a LaTeX file, show its `pdf`.

A mark is a line, a paragraph, a list entry or a passage. `inspect` returns the file, the line numbers in that file and the exact text. Compare it with the file before editing: the lines may have moved.
