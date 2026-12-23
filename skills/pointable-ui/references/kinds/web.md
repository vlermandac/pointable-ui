# web · A web page or app, with its components ready to tap

```json
{
  "kind": "web",
  "title": "Booking",
  "file": "data/booking.html",
  "widths": [1280, 390]
}
```

- `url` (`http://localhost:3000/booking`, or any address) or `file` for local HTML.
- `widths`: up to four. Default: `[1280, 390]`, a computer and a phone. Each becomes a page.
- `selector`: capture only that part.
- `wait`: a CSS selector to wait for, or milliseconds.
- `theme: "dark"`: ask the page for its dark theme.
- `full: true`: capture up to 12,000 px of height instead of 3,000.

The page opens in a clean browser with no session. For a state behind a sign-in or several clicks, take the capture yourself in your own browser: [elements.mjs](../../scripts/elements.mjs) turns a Playwright locator into a page with the same kind of targets.

Buttons, fields, headings, images, cards and text are found by themselves. A mark names one. `inspect` returns a CSS selector in `ref`, its text, tag and classes, the React component in development builds, and an image of it. The capture is a picture: tapping never triggers the app.
