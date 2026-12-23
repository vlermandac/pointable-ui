# Writing a sheet

One file or URL needs nothing else: its kind follows from the extension. Write pages to choose, combine or explain. Each page is one result.

```json
{
  "pages": [
    {
      "kind": "chart",
      "title": "Response time",
      "question": "Did the change make search faster?",
      "conclusion": "Search takes about half as long. Sign in got slightly slower.",
      "file": "data/latency.csv",
      "unit": "ms"
    }
  ]
}
```

- The user often reads on a phone, where T3 shows the first 420 px and opens the rest on request. One question per page, its answer first, short titles and labels. Long evidence goes in `detail` or `output`, which open with a tap.
- Match the page to what they will point at. A question about a value needs a `chart` or `table` of the data. A comment on how a figure looks needs that figure as an `image`.
- For a process to trace, use a `diagram`. For something to try out, use a `guide` or an `explorer`. Put the command and the output that prove a step in that step.
- Never fill in a number, an output or a capture you do not have. A saved notebook output can be older than its code.
- Give the main result in the reply too, so it can be followed without opening the sheet, and say in one sentence what is worth a tap.
- A sheet keeps copies of its files. Include only what the user may see.

## Kinds

Ask for some by name to see their fields and an example.

<!--kinds-->

## Fields every page accepts

- `title`: what this is. Default: the file name.
- `question`: what the page answers. It becomes the heading.
- `context`: one sentence the reader needs first, such as the scope or the conditions.
- `conclusion`: what to take from it. Shown under the result.
- `evidence`: `observed` for what you measured or ran, `simulated` for what you assume. Shown as a label. Keep the two in separate pages.
- `actions`: up to five short replies, such as `["Keep", "Drop"]`. Each is a button beside the selection and becomes the note of the mark. Good for going through a list on a phone.
- `origin`: the source and version, for the agent. Default: the file. Only `inspect` returns it.

Relative paths start at the spec file, or at the project in a call to `show`. Write the text in the reader's language. The controls are in English.

The same content always gets the same ID. Changing the source later never changes a sheet, so its marks keep their meaning.
