# image · One picture, render, slide or map

```json
{
  "kind": "image",
  "title": "Cover, second draft",
  "file": "data/cover-2.webp",
  "zones": [
    { "label": "Title", "ref": "title-layer", "rect": [0.08, 0.08, 0.92, 0.3] }
  ]
}
```

- `file`: PNG, JPEG or WebP, upright, with a single frame.
- `zones`: areas with a name. `rect` is left, top, right and bottom from 0 to 1. Measure them in the source or the image. A tap picks the smallest zone under it and a drag crops anything else.
- `selection: "elements"`: only the zones can be marked. Each needs a `label` and a `ref`.
- To pick between images use `choices`. For a web page use `web`, which finds the zones itself.

A mark is a zone or a crop. `inspect` returns the `ref` and a PNG of the area.
