# notebook · Jupyter cells with their saved outputs

```json
{
  "kind": "notebook",
  "title": "Latency",
  "file": "latency.ipynb",
  "cells": [1, 2]
}
```

- `cells`: `[first, last]`, counting every cell from 1. Use one page per separate section.
- `outputs: false`: leave out the saved results.
- Nothing is executed. An output can be older than its code, so rerun the notebook when that matters.
- Markdown shows formatted, with math and images. A saved plot can be cropped, and a pandas table marked by row or value.
- “Hide code and outputs” lets the reader try before looking. It hides, it does not protect: omit answers that must stay private.
- “Pin” on two cells compares their outputs.

To show two versions of a notebook, see `layouts`. For a walkthrough of its steps, see `guide`.

A mark is a cell, a range of lines, an output, a table value or part of a plot. `inspect` returns the file, the cell ID and the text or image.
