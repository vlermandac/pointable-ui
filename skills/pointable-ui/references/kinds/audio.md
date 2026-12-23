# audio · A sound, marked by time

```json
{
  "kind": "audio",
  "title": "Chimes",
  "file": "../demo/samples/chimes.mp3"
}
```

- `file`: MP3, WAV, OGG or M4A. The clip travels inside the sheet: export only the part that matters and write its offset in `origin`.
- Clips of up to five minutes show their waveform.

A mark is a range of time. `inspect` returns `startMs` and `endMs`, counted from the start of the clip.
