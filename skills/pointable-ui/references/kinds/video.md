# video · A clip, marked by frame, area or time

```json
{
  "kind": "video",
  "title": "Transit",
  "file": "../demo/samples/transit.mp4"
}
```

- `file`: MP4 or WebM. The clip travels inside the sheet: export only the part that matters and write its offset in `origin`.
- The reader drags over a strip of thumbnails, with the shape of the sound, to mark a range, and corrects each edge by one frame.
- A drag on the picture marks an area, of that frame or of the whole range in hand. “Frame” marks the whole frame.

A mark is a range of time, a frame or part of a frame. `inspect` returns `startMs` and `endMs`, or the frame number, its time and a PNG. An area of a range returns both: the frame is the one it was drawn on.
