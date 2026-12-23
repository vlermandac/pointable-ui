# Pointable UI

**Point at any part of your agent's answer and reply to it.** Made for [T3 Code](https://t3.codes), built on the open [MCP Apps](https://modelcontextprotocol.io/extensions/apps/overview) standard.

[![A poster in the agent's reply: a tap on its title, a short note, and the title changes](docs/pointable-ui.webp)](docs/pointable-ui.mp4)

[Watch the whole video](docs/pointable-ui.mp4) (1:50, with sound).

Your agent shows a chart, a page, a photo or a song inside its reply. You tap the part you mean, write "make this one blue" and send it. The agent gets the exact bar, button, paragraph, area or second you tapped, so nobody has to describe where it is. It works on a computer and on a phone.

It shows charts, tables, notebooks, documents, PDFs, web pages, diagrams, lists of findings, options to choose from, images, sound, video, step-by-step guides and small calculators.

Everything runs on your computer. There is no account, no server to host and no tracking.

## Set it up

### Ask your agent

Paste this in a thread in T3 Code, or in Claude Code or Codex:

```text
Set up Pointable UI for me from https://github.com/vlermandac/pointable-ui

1. Clone it into a folder where it can stay.
2. Before you run anything from it, read SECURITY.md and check what it says against the code in
   skills/pointable-ui: which programs it runs, what it reads and writes, and when it uses the
   network. If something is unsafe or does not match, stop and tell me.
3. Check that I have what the README lists under "What it needs". Tell me what is missing and ask
   me before you install anything.
4. Add its MCP server for my agents with the name "marks". The command is node, and the arguments
   are the absolute path of skills/pointable-ui/scripts/pointable.mjs and the word mcp.
   In T3 Code, add it to T3 itself, so that every agent gets it.
5. Link the folder skills/pointable-ui into the skills folder of my agents. Do not replace
   anything that is already there.
6. Run the demo, show it to me, and tell me what you changed and how to undo it.
```

### By hand

```bash
git clone https://github.com/vlermandac/pointable-ui
cd pointable-ui
node skills/pointable-ui/scripts/pointable.mjs demo   # prints a page to open in your browser
```

There is nothing to install or build: the program has no dependencies from npm.

**1. Connect the MCP server.** Use the name `marks` and the absolute path of the program.

- **T3 Code:** in Settings → Tools, add a server named `marks` with the command `node` and the arguments `/path/to/pointable-ui/skills/pointable-ui/scripts/pointable.mjs` and `mcp`. Every agent in T3 gets it.
- **Claude Code:** `claude mcp add --scope user marks -- node "$PWD/skills/pointable-ui/scripts/pointable.mjs" mcp`
- **Codex:** `codex mcp add marks -- node "$PWD/skills/pointable-ui/scripts/pointable.mjs" mcp`
- **Others:**

  ```json
  { "mcpServers": { "marks": { "command": "node", "args": ["/path/to/pointable-ui/skills/pointable-ui/scripts/pointable.mjs", "mcp"] } } }
  ```

**2. Add the skill.** The server tells the agent how to make a sheet. The skill tells it when one is worth making, and what to do with your marks.

```bash
mkdir -p ~/.claude/skills ~/.agents/skills
ln -s "$PWD/skills/pointable-ui" ~/.claude/skills/pointable-ui   # Claude Code
ln -s "$PWD/skills/pointable-ui" ~/.agents/skills/pointable-ui   # Codex and others
```

**3. Try it** in a new conversation: "Show me this CSV so I can point at it."

To update, run `git pull`. To remove it, delete the server, the two links, the folder and `~/.local/share/pointable-ui`, where your sheets are kept.

## What it needs

[Node](https://nodejs.org) 22 or later. The rest is only for what you use:

| To show | You need |
|---|---|
| Charts, tables, diagrams, lists, guides, calculators | nothing else |
| Images and options with images | ImageMagick 7 (the `magick` command) |
| Sound and video | FFmpeg, and ImageMagick 7 for video frames |
| PDFs | Poppler, and ImageMagick 7 |
| Web pages, and the agent's own check of a sheet | Chromium, Chrome, Brave or Edge. `CHROME_BIN` names one that is not found |
| Formatted notebooks and documents | Python 3 with Pygments, and Pandoc 3.1. Without them you see the plain source |

It is made and tested on Linux. It has not been tried on macOS or Windows.

## Where it works

| | How you see a sheet | How your marks reach the agent |
|---|---|---|
| T3 Code with Claude or Codex, on a computer or a phone | Inside the reply | With your message |
| Any other client | A file you open in the browser | You copy the ID of a mark and paste it in the chat |

The sheet itself follows the MCP Apps standard, but T3 Code is the only app where it has been tested inside the chat, so for now the server only shows it there.

T3 Code asks "Send this message from marks?" before it sends what you wrote in a sheet. That question is T3's own protection.

## Is it safe?

It uses no network, unless you ask it to show a web page. It opens no port and runs as you, on your files. [SECURITY.md](SECURITY.md) lists what it runs, reads and writes, and how to check it.

## Change it

- `skills/pointable-ui/scripts/` is the program, `assets/` is what runs in a sheet, `references/` is what `help` tells the agent and `SKILL.md` is the skill.
- `npm install && npm test` runs the tests. They need everything in the table above. `CHROME_BIN` must name a Chromium.
- `maintain/` draws the samples of the demo again.

## Thanks

The idea started with OpenAI's [How we built Intelligent UI](https://openai.com/index/how-we-built-intelligent-ui/), where an answer becomes something you can use. This adds the way back: any part of it is something you can reply to. This project has no connection with OpenAI or T3.

[dagre](https://github.com/dagrejs/dagre) lays out the diagrams. The content of the video was made for this project: the tour in it is invented and its night photo was made with AI. It is a staged demo, and the T3 Code interface in it belongs to its authors.

[MIT licence](LICENSE)
