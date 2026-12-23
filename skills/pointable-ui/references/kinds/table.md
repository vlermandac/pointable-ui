# table · Exact values, records and computed cells

```json
{
  "kind": "table",
  "title": "Methods",
  "file": "data/methods.csv",
  "range": "A2:D7"
}
```

- Data: `file` (CSV, TSV or JSON) with an optional `range`, or `columns` and `rows` in the page.
- Cells keep the address they have in the file. C7 in a mark is C7 in the spreadsheet. With `rows`, set `start` to the address of the first data cell, without the header.
- Numbers show as the file has them, with long decimals shortened. A tap shows the whole value, and `inspect` returns it.
- `key`: the column that names each row, or `keys`: a list with one name per row. `inspect` returns them, so a row can be found after the file is sorted.
- Up to 6,000 cells. A longer file says which rows it shows.
- For a workbook, export the sheet to CSV and name the sheet in `origin`.

A cell can carry a status. Tones: `good`, `warn`, `bad`, `info`.

```json
{
  "kind": "table",
  "title": "Checks",
  "columns": ["Check", "Result", "Seconds"],
  "keys": ["links", "build"],
  "rows": [
    ["Links", { "text": "Passed", "tone": "good" }, 2.1],
    ["Build", { "text": "Failed", "tone": "bad" }, 14.8]
  ]
}
```

A mark is a cell or a rectangle of cells. `inspect` returns the address, columns, keys and values.
