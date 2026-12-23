# diagram · Steps, decisions and states joined by arrows

For a process the reader has to trace. Prefer one sentence when it is enough.

```json
{
  "kind": "diagram",
  "title": "Payment retries",
  "question": "What happens when a payment fails?",
  "evidence": "observed",
  "conclusion": "A failed payment is tried three times. Only then does the order stop.",
  "nodes": [
    { "ref": "charge", "label": "Charge the card", "detail": "charge() in payments.ts" },
    { "ref": "paid", "label": "Order confirmed", "tag": "Unchanged" },
    { "ref": "wait", "label": "Wait 10 minutes", "tag": "New", "tone": "info" },
    { "ref": "stop", "label": "Order stopped", "tag": "New", "tone": "info", "output": "status: payment_failed" }
  ],
  "edges": [
    { "from": "charge", "to": "paid", "label": "approved" },
    { "from": "charge", "to": "wait", "label": "declined, up to 3 times" },
    { "from": "charge", "to": "stop", "label": "declined again" },
    { "from": "wait", "to": "charge", "label": "try again", "style": "dashed" }
  ]
}
```

- Required: `question` or `context`, `conclusion` and `evidence`.
- `nodes`: 2 to 40, each with a `ref` and a `label`. Optional: `detail`, `tag` with a `tone` (`good`, `warn`, `bad`, `info`), `command` and `output` (shown when selected) and `group` (a frame around nodes with the same one).
- `edges`: `from`, `to` and `label`. Optional: `style: "dashed"`, `tone`, `detail`. Where a path forks, every arrow needs a label with its condition.
- In a tree, each node can name its parent instead: `"from": "charge", "via": "approved"`.
- `direction`: `down` or `right`. `right` returns to `down` when it does not fit.
- Never run a hypothetical case and label it `observed`. Use one page per scenario. Two or more pages show as tabs.

A mark is a node or an arrow. `inspect` returns its `ref`, its evidence and the arrows around it.
