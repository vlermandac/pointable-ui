# pdf · Pages of a paper, report or slide deck

```json
{
  "kind": "pdf",
  "title": "Paper",
  "file": "data/note.pdf",
  "pages": [1, 1]
}
```

- `pages`: `[first, last]`, up to 40 pages. Default: all. Each becomes a page of the sheet.
- Every paragraph, heading and caption can be tapped. Dragging selects any other area.
- Compile with `-synctex=1` and keep the `.synctex.gz` beside the PDF. A mark then leads back to the lines of the `.tex` file.
- For Word or PowerPoint files, convert them first: `soffice --headless --convert-to pdf file.pptx`.

`inspect` returns the page, the text, an image of the area and, with SyncTeX, `tex.file`, `tex.lines` and the source text. `tex.changed` means the file was edited after the PDF was compiled: the lines have probably moved, so find the text instead.
