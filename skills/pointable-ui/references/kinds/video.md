# video · A clip, marked by frame, area or time

```json
{
  "kind": "video",
  "title": "Transit",
  "file": "../demo/samples/transit.mp4"
}
```

- `file`: MP4 or WebM. The clip travels inside the sheet: export only the part that matters and write its offset in `origin`.
- A strip of thumbnails, with the shape of the sound, lets the reader drag over a range and move each edge by one frame.
- “Mark frame” stops on a frame. The reader can then step through frames or drag over an area.

A mark is a range of time, a frame or part of a frame. `inspect` returns `startMs` and `endMs`, or the frame number, its time and a PNG.
